import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRoute,scriptedDb,request,operation,hasFilter,USER_ID,OTHER_ID,POST_ID,REQUEST_ID} from './route-harness.mjs';
const interactions='src/app/api/social/interactions/route.ts';
const messages='src/app/api/social/messages/route.ts';
const deletion='src/app/api/account/deletion/route.ts';
const detail={code:'08006',message:'fixture backend details'};
const follow={action:'follow',targetUserId:OTHER_ID};
const unfollow={...follow,action:'unfollow'};
const reaction={action:'react',postId:POST_ID,reaction:'like'};
const unreact={...reaction,action:'unreact'};
const comment={action:'comment',postId:POST_ID,body:'Hello'};
const profile=(data={user_id:OTHER_ID},error=null)=>({table:'buildpulse_social_profiles',result:{data,error}});
const post=(data={id:POST_ID,status:'published',visibility:'public',comments_enabled:true},error=null)=>({table:'buildpulse_social_posts',result:{data,error}});
const rate=(table,count,error=null)=>({table,result:{count,error}});
const write=(table,data=null,error=null,check)=>({table,result:{data,error},check});
async function social(body,steps=[],auth={}){
 const db=scriptedDb([],auth),admin=scriptedDb(steps),route=await loadRoute(interactions,{db,admin});
 const res=await route.POST(request('/api/social/interactions',body));
 db.assertComplete();admin.assertComplete();return {status:res.status,body:await res.json(),headers:res.headers};
}
function unavailable(r){assert.equal(r.status,503);assert.deepEqual(r.body,{ok:false,error:'interactions_unavailable'});}
test('social auth error cannot be ignored even if a user object is returned',async()=>assert.equal((await social(follow,[],{authError:detail})).status,401));
test('follow profile lookup error returns sanitized unavailable',async()=>unavailable(await social(follow,[profile(null,detail)])));
test('follow rejects unavailable or malformed counts',async()=>{for(const count of [null,undefined,-1,1.5,'0',Infinity])unavailable(await social(follow,[profile(),rate('buildpulse_social_follows',count)]));});
test('follow rate query error is sanitized',async()=>unavailable(await social(follow,[profile(),rate('buildpulse_social_follows',null,detail)])));
test('follow exhaustion includes bounded retry guidance',async()=>{const r=await social(follow,[profile(),rate('buildpulse_social_follows',20)]);assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'60');});
test('follow upsert error does not escape or imply success',async()=>unavailable(await social(follow,[profile(),rate('buildpulse_social_follows',0),write('buildpulse_social_follows',null,detail)])));
test('follow writes only authenticated ownership',async()=>{const r=await social({...follow,follower_id:OTHER_ID},[profile(),rate('buildpulse_social_follows',0),write('buildpulse_social_follows',null,null,c=>assert.deepEqual(JSON.parse(JSON.stringify(operation(c,'upsert')[0])),{follower_id:USER_ID,following_id:OTHER_ID}))]);assert.deepEqual(r.body,{ok:true,following:true});});
test('unfollow deletion error cannot report success',async()=>unavailable(await social(unfollow,[profile(),write('buildpulse_social_follows',null,detail)])));
test('unfollow remains idempotent and owner-scoped on acknowledged delete',async()=>{const r=await social(unfollow,[profile(),write('buildpulse_social_follows',null,null,c=>{assert.ok(operation(c,'delete'));assert.ok(hasFilter(c,'follower_id',USER_ID));assert.ok(hasFilter(c,'following_id',OTHER_ID));})]);assert.deepEqual(r.body,{ok:true,following:false});});
test('reaction lookup errors return unavailable',async()=>unavailable(await social(reaction,[post(null,detail)])));
test('reaction refuses malformed count',async()=>unavailable(await social(reaction,[post(),rate('buildpulse_social_reactions',null)])));
test('reaction upsert error is not successful',async()=>unavailable(await social(reaction,[post(),rate('buildpulse_social_reactions',0),write('buildpulse_social_reactions',null,detail)])));
test('unreact deletion error cannot report success',async()=>unavailable(await social(unreact,[post(),write('buildpulse_social_reactions',null,detail)])));
test('unreact preserves authenticated ownership',async()=>{const r=await social(unreact,[post(),write('buildpulse_social_reactions',null,null,c=>{assert.ok(hasFilter(c,'post_id',POST_ID));assert.ok(hasFilter(c,'user_id',USER_ID));assert.ok(hasFilter(c,'reaction','like'));})]);assert.deepEqual(r.body,{ok:true,active:false});});
test('comment rejects nonstring content and malformed inputs before rate lookup',async()=>{for(const b of [{...comment,body:{text:'x'}},{...comment,body:42},{...comment,body:' '},{...comment,postId:'bad'},{...comment,parentId:{}},{...comment,body:'x'.repeat(2001)}])assert.equal((await social(b)).status,400);});
test('comment rate lookup must produce a valid count',async()=>unavailable(await social(comment,[rate('buildpulse_social_comments',null)])));
test('comment lookup failure differs from unavailable post',async()=>unavailable(await social(comment,[rate('buildpulse_social_comments',0),post(null,detail)])));
test('comment parent lookup errors cannot be classified as missing',async()=>unavailable(await social({...comment,parentId:REQUEST_ID},[rate('buildpulse_social_comments',0),post(),{table:'buildpulse_social_comments',result:{data:null,error:detail}}])));
test('comment insertion error is sanitized',async()=>unavailable(await social(comment,[rate('buildpulse_social_comments',0),post(),write('buildpulse_social_comments',null,detail)])));
test('comment without an inserted row is not success',async()=>unavailable(await social(comment,[rate('buildpulse_social_comments',0),post(),write('buildpulse_social_comments')])));
test('comment creation preserves author and trimmed body',async()=>{const r=await social({...comment,body:' Hello ',author_id:OTHER_ID},[rate('buildpulse_social_comments',0),post(),write('buildpulse_social_comments',{id:'fixture-comment',body:'Hello',parent_id:null},null,c=>assert.deepEqual(JSON.parse(JSON.stringify(operation(c,'insert')[0])),{post_id:POST_ID,author_id:USER_ID,parent_id:null,body:'Hello'}))]);assert.equal(r.status,200);assert.equal(r.body.comment.body,'Hello');});
const payload={conversationId:POST_ID,ciphertext:'encrypted-data',nonce:'nonce-value',clientMessageId:'client-message-1',keyVersion:1};
async function send(steps){const db=scriptedDb(steps),route=await loadRoute(messages,{db});const r=await route.POST(request('/api/social/messages',payload));db.assertComplete();return {status:r.status,body:await r.json()};}
test('message rejects unavailable or malformed rate counts before insertion',async()=>{for(const count of [null,undefined,-1,1.5,'0',Infinity]){const r=await send([rate('buildpulse_social_messages',count)]);assert.deepEqual(r,{status:503,body:{ok:false,error:'rate_check_failed'}});}});
test('message requires a valid insertion receipt rather than any truthy object',async()=>{for(const data of [{},{id:'x'},{id:'',created_at:'2026-12-07T10:00:00Z'},{id:'x',created_at:'invalid'}]){const r=await send([rate('buildpulse_social_messages',0),write('buildpulse_social_messages',data)]);assert.deepEqual(r,{status:503,body:{ok:false,error:'message_send_failed'}});}});
test('pending deletion with an invalid stored deadline is not acknowledged',async()=>{for(const eligible_at of [null,'bad','']){const db=scriptedDb([{table:'buildpulse_account_deletion_requests',result:{data:{id:REQUEST_ID,status:'pending',eligible_at},error:null}}]);const route=await loadRoute(deletion,{db});const r=await route.POST(request('/api/account/deletion',{confirm:'DELETE MY BUILDPULSE ACCOUNT'}));assert.equal(r.status,500);assert.deepEqual(await r.json(),{ok:false,error:'deletion_status_failed'});db.assertComplete();}});
