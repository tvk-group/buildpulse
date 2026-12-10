import {NextRequest, NextResponse} from "next/server";
import {cookies} from "next/headers";
import {createClientSafe} from "@/utils/supabase/server";

async function auth() {
  const db = createClientSafe(await cookies());
  if (!db) return {db: null, user: null};
  const {data: {user}} = await db.auth.getUser();
  return {db, user};
}

export async function GET() {
  const {db, user} = await auth();
  if (!db) return NextResponse.json({ok: false}, {status: 503});
  if (!user) return NextResponse.json({ok: false, error: "auth_required"}, {status: 401});
  const {data, error} = await db.from("buildpulse_account_deletion_requests")
    .select("status,requested_at,eligible_at,cancelled_at,completed_at")
    .eq("user_id", user.id).maybeSingle();
  return error
    ? NextResponse.json({ok: false, error: "deletion_status_failed"}, {status: 500})
    : NextResponse.json({ok: true, request: data ?? null});
}

export async function POST(req: NextRequest) {
  const {db, user} = await auth();
  if (!db) return NextResponse.json({ok: false}, {status: 503});
  if (!user) return NextResponse.json({ok: false, error: "auth_required"}, {status: 401});
  const body = await req.json().catch(() => null);
  if (body?.confirm !== "DELETE MY BUILDPULSE ACCOUNT") {
    return NextResponse.json({ok: false, error: "confirmation_required"}, {status: 400});
  }

  const {data: existing, error: lookupError} = await db.from("buildpulse_account_deletion_requests")
    .select("id,status,eligible_at").eq("user_id", user.id).maybeSingle();
  if (lookupError) return NextResponse.json({ok: false, error: "deletion_status_failed"}, {status: 500});
  if (existing?.status === "pending") {
    if (typeof existing.eligible_at !== "string" || !Number.isFinite(Date.parse(existing.eligible_at))) {
      return NextResponse.json({ok: false, error: "deletion_status_failed"}, {status: 500});
    }
    return NextResponse.json({ok: true, idempotent: true, eligibleAt: existing.eligible_at});
  }
  if (existing && ["processing", "completed"].includes(existing.status)) {
    return NextResponse.json({ok: false, error: "deletion_already_processing"}, {status: 409});
  }
  if (existing && !["cancelled", "failed"].includes(existing.status)) {
    return NextResponse.json({ok: false, error: "deletion_request_conflict"}, {status: 409});
  }

  // The database guard stamps the cooling-off window. Compare the state read
  // above so a concurrent cancellation/worker transition cannot be overwritten.
  const mutation = existing
    ? db.from("buildpulse_account_deletion_requests").update({status: "pending"})
      .eq("id", existing.id).eq("user_id", user.id).eq("status", existing.status)
    : db.from("buildpulse_account_deletion_requests").insert({user_id: user.id, status: "pending"});
  const {data, error} = await mutation.select("status,eligible_at").maybeSingle();
  if (error) {
    return error.code === "23505"
      ? NextResponse.json({ok: false, error: "deletion_request_conflict"}, {status: 409})
      : NextResponse.json({ok: false, error: "deletion_request_failed"}, {status: 500});
  }
  if (!data) return NextResponse.json({ok: false, error: "deletion_request_conflict"}, {status: 409});
  if (data.status !== "pending" || typeof data.eligible_at !== "string" || !Number.isFinite(Date.parse(data.eligible_at))) {
    return NextResponse.json({ok: false, error: "deletion_request_failed"}, {status: 500});
  }
  return NextResponse.json({ok: true, eligibleAt: data.eligible_at}, {status: 201});
}

export async function DELETE() {
  const {db, user} = await auth();
  if (!db) return NextResponse.json({ok: false}, {status: 503});
  if (!user) return NextResponse.json({ok: false, error: "auth_required"}, {status: 401});
  const {data, error} = await db.from("buildpulse_account_deletion_requests")
    .update({status: "cancelled"}).eq("user_id", user.id).eq("status", "pending")
    .select("status").maybeSingle();
  if (error) return NextResponse.json({ok: false, error: "deletion_cancel_failed"}, {status: 500});
  if (!data) return NextResponse.json({ok: false, error: "deletion_not_pending"}, {status: 409});
  if (data.status !== "cancelled") return NextResponse.json({ok: false, error: "deletion_cancel_failed"}, {status: 500});
  return NextResponse.json({ok: true});
}

