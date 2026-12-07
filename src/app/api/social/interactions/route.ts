import {NextRequest,NextResponse} from "next/server";import {cookies} from "next/headers";import {createClientSafe} from "@/utils/supabase/server";import {createAdminClient} from "@/lib/supabase/admin";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function overLimit(db:any,table:string,userColumn:string,userId:string,seconds:number,max:number){const since=new Date(Date.now()-seconds*1000).toISOString();const {count,error}=await db.from(table).select("*",{head:true,count:"exact"}).eq(userColumn,userId).gte("created_at",since);if(error)throw error;return (count??0)>=max}
export async function POST(req:NextRequest){const userDb=createClientSafe(await cookies());if(!userDb)return NextResponse.json({ok:false},{status:503});const {data:{user}}=await userDb.auth.getUser();if(!user)return NextResponse.json({ok:false,error:"auth_required"},{status:401});const db=createAdminClient();if(!db)return NextResponse.json({ok:false},{status:503});const b=await req.json().catch(()=>null),action=String(b?.action||"");
 if(action==="follow"||action==="unfollow"){const target=String(b?.targetUserId||"");if(!uuid.test(target)||target===user.id)return NextResponse.json({ok:false,error:"invalid_target"},{status:400});const {data:p}=await db.from("buildpulse_social_profiles").select("user_id").eq("user_id",target).maybeSingle();if(!p)return NextResponse.json({ok:false,error:"profile_not_found"},{status:404});if(action==="follow"){if(await overLimit(db,"buildpulse_social_follows","follower_id",user.id,60,20))return NextResponse.json({ok:false,error:"rate_limited"},{status:429});const {error}=await db.from("buildpulse_social_follows").upsert({follower_id:user.id,following_id:target},{onConflict:"follower_id,following_id"});if(error)throw error}else await db.from("buildpulse_social_follows").delete().eq("follower_id",user.id).eq("following_id",target);return NextResponse.json({ok:true,following:action==="follow"})}
 if(action==="react"||action==="unreact"){const postId=String(b?.postId||""),reaction=String(b?.reaction||"");if(!uuid.test(postId)||!["like","insightful","support"].includes(reaction))return NextResponse.json({ok:false,error:"invalid_reaction"},{status:400});const {data:post}=await db.from("buildpulse_social_posts").select("id,status,visibility,author_id").eq("id",postId).maybeSingle();if(!post||post.status!=="published"||post.visibility!=="public")return NextResponse.json({ok:false,error:"post_unavailable"},{status:404});if(action==="react"){if(await overLimit(db,"buildpulse_social_reactions","user_id",user.id,60,60))return NextResponse.json({ok:false,error:"rate_limited"},{status:429});const {error}=await db.from("buildpulse_social_reactions").upsert({post_id:postId,user_id:user.id,reaction},{onConflict:"post_id,user_id,reaction"});if(error)throw error}else await db.from("buildpulse_social_reactions").delete().eq("post_id",postId).eq("user_id",user.id).eq("reaction",reaction);return NextResponse.json({ok:true,active:action==="react"})}
 if(action==="comment"){if(await overLimit(db,"buildpulse_social_comments","author_id",user.id,60,10))return NextResponse.json({ok:false,error:"rate_limited"},{status:429});const postId=String(b?.postId||""),parent=String(b?.parentId||""),body=String(b?.body||"").trim();if(!uuid.test(postId)||body.length<1||body.length>2000||(parent&&!uuid.test(parent)))return NextResponse.json({ok:false,error:"invalid_comment"},{status:400});const {data:post}=await db.from("buildpulse_social_posts").select("id,status,visibility,comments_enabled").eq("id",postId).maybeSingle();if(!post||post.status!=="published"||post.visibility!=="public"||!post.comments_enabled)return NextResponse.json({ok:false,error:"comments_unavailable"},{status:409});if(parent){const {data:pc}=await db.from("buildpulse_social_comments").select("id").eq("id",parent).eq("post_id",postId).eq("status","published").maybeSingle();if(!pc)return NextResponse.json({ok:false,error:"parent_not_found"},{status:404})}const {data,error}=await db.from("buildpulse_social_comments").insert({post_id:postId,author_id:user.id,parent_id:parent||null,body}).select("id,body,created_at,parent_id").single();if(error)throw error;return NextResponse.json({ok:true,comment:data})}
 return NextResponse.json({ok:false,error:"unsupported_action"},{status:400});
}
export async function GET(req: NextRequest) {
  const db = createAdminClient();
  if (!db) return NextResponse.json({ok: false}, {status: 503});
  const postId = new URL(req.url).searchParams.get("postId") || "";
  if (!uuid.test(postId)) return NextResponse.json({ok: false, error: "invalid_post"}, {status: 400});

  const unavailable = () => NextResponse.json({ok: false, error: "interactions_unavailable"}, {status: 503});
  const {data: post, error: postError} = await db.from("buildpulse_social_posts")
    .select("id").eq("id", postId).eq("status", "published").eq("visibility", "public").maybeSingle();
  if (postError) return unavailable();
  if (!post) return NextResponse.json({ok: false, error: "post_unavailable"}, {status: 404});

  // The service client bypasses RLS. Keep parent visibility inside each child
  // query as well, so a visibility change after the initial lookup is respected.
  const [commentResult, reactionResult] = await Promise.all([
    db.from("buildpulse_social_comments")
      .select("id,author_id,parent_id,body,created_at,post:buildpulse_social_posts!inner(status,visibility)")
      .eq("post_id", postId).eq("status", "published")
      .eq("post.status", "published").eq("post.visibility", "public")
      .order("created_at", {ascending: true}).limit(200),
    db.from("buildpulse_social_reactions")
      .select("reaction,post:buildpulse_social_posts!inner(status,visibility)")
      .eq("post_id", postId).eq("post.status", "published").eq("post.visibility", "public")
  ]);
  if (commentResult.error || reactionResult.error) return unavailable();
  const comments = commentResult.data ?? [];
  const reactions = reactionResult.data ?? [];
  const ids = [...new Set(comments.map((comment: any) => comment.author_id))];
  const profileResult = ids.length
    ? await db.from("buildpulse_social_profiles")
      .select("user_id,handle,display_name,account_type,automation_disclosed")
      .in("user_id", ids).eq("discoverable", true)
    : {data: [], error: null};
  if (profileResult.error) return unavailable();
  const profiles = new Map((profileResult.data ?? []).map((profile: any) => [profile.user_id, profile]));
  const counts: Record<string, number> = {like: 0, insightful: 0, support: 0};
  for (const reaction of reactions) {
    if (Object.hasOwn(counts, reaction.reaction)) counts[reaction.reaction]++;
  }
  return NextResponse.json({
    ok: true,
    reactions: counts,
    comments: comments.map((comment: any) => ({
      id: comment.id, author_id: comment.author_id, parent_id: comment.parent_id,
      body: comment.body, created_at: comment.created_at,
      author: profiles.get(comment.author_id) ?? null
    }))
  });
}
