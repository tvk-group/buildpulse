import {NextRequest, NextResponse} from "next/server";
import {cookies} from "next/headers";
import {createClientSafe} from "@/utils/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const rateLimited = () => NextResponse.json(
  {ok: false, error: "rate_limited"}, {status: 429, headers: {"Retry-After": "60"}}
);

export async function GET(req: NextRequest) {
  const db = createClientSafe(await cookies());
  if (!db) return NextResponse.json({ok: false}, {status: 503});
  const {data: {user}} = await db.auth.getUser();
  if (!user) return NextResponse.json({ok: false, error: "auth_required"}, {status: 401});
  const id = new URL(req.url).searchParams.get("conversationId") || "";
  if (!uuid.test(id)) return NextResponse.json({ok: false, error: "invalid_conversation"}, {status: 400});
  const {data, error} = await db.from("buildpulse_social_messages")
    .select("id,conversation_id,sender_id,ciphertext,nonce,key_version,client_message_id,created_at,expires_at")
    .eq("conversation_id", id).order("created_at", {ascending: false}).limit(100);
  return error
    ? NextResponse.json({ok: false, error: "messages_failed"}, {status: 403})
    : NextResponse.json({ok: true, messages: (data ?? []).reverse()});
}

export async function POST(req: NextRequest) {
  const db = createClientSafe(await cookies());
  if (!db) return NextResponse.json({ok: false}, {status: 503});
  const {data: {user}} = await db.auth.getUser();
  if (!user) return NextResponse.json({ok: false, error: "auth_required"}, {status: 401});
  const body = await req.json().catch(() => null);
  const conversationId = body?.conversationId;
  const ciphertext = body?.ciphertext;
  const nonce = body?.nonce;
  const clientMessageId = body?.clientMessageId;
  const keyVersion = body?.keyVersion === undefined ? 1 : body.keyVersion;
  if (
    typeof conversationId !== "string" || !uuid.test(conversationId) ||
    typeof ciphertext !== "string" || ciphertext.length < 8 || ciphertext.length > 100000 ||
    typeof nonce !== "string" || nonce.length < 8 || nonce.length > 1000 ||
    typeof clientMessageId !== "string" || clientMessageId.length < 8 || clientMessageId.length > 200 ||
    typeof keyVersion !== "number" || !Number.isSafeInteger(keyVersion) || keyVersion < 1 || keyVersion > 100000
  ) return NextResponse.json({ok: false, error: "invalid_ciphertext_message"}, {status: 400});

  const since = new Date(Date.now() - 60000).toISOString();
  const {count, error: rateError} = await db.from("buildpulse_social_messages")
    .select("id", {head: true, count: "exact"}).eq("sender_id", user.id).gte("created_at", since);
  if (rateError || typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return NextResponse.json({ok: false, error: "rate_check_failed"}, {status: 503});
  if (count >= 30) return rateLimited();

  const {data, error} = await db.from("buildpulse_social_messages").insert({
    conversation_id: conversationId, sender_id: user.id, ciphertext, nonce,
    key_version: keyVersion, client_message_id: clientMessageId
  }).select("id,created_at").single();
  if (error) {
    // The database is authoritative when another request wins after preflight.
    if (error.code === "P0001" && error.message === "message_rate_limited") return rateLimited();
    if (error.code === "22023" && error.message === "invalid_ciphertext_message") {
      return NextResponse.json({ok: false, error: "invalid_ciphertext_message"}, {status: 400});
    }
    if (["40001", "40P01", "55P03"].includes(error.code)) {
      return NextResponse.json({ok: false, error: "message_retry_required"}, {status: 503});
    }
    return NextResponse.json({ok: false, error: "message_send_failed"}, {status: 403});
  }
  if (!data || typeof data.id !== "string" || !data.id || typeof data.created_at !== "string" || !Number.isFinite(Date.parse(data.created_at))) return NextResponse.json({ok: false, error: "message_send_failed"}, {status: 503});
  return NextResponse.json({ok: true, message: data});
}

