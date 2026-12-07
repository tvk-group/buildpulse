alter table public.buildpulse_social_conversations enable row level security;
alter table public.buildpulse_social_members enable row level security;
alter table public.buildpulse_social_messages enable row level security;
grant select on public.buildpulse_social_conversations,public.buildpulse_social_members,public.buildpulse_social_messages to authenticated;
grant insert on public.buildpulse_social_messages to authenticated;
-- Model Phase 8/9 RPC-only table grants, without unrelated schemas.
revoke insert,update,delete on public.buildpulse_social_conversations,public.buildpulse_social_members from authenticated,anon;
insert into public.buildpulse_social_profiles(user_id,handle,allow_messages)
values
 ('00000000-0000-0000-0000-000000000001','owner_a','everyone'),
 ('00000000-0000-0000-0000-000000000002','mod_b','everyone'),
 ('00000000-0000-0000-0000-000000000003','member_c','everyone'),
 ('00000000-0000-0000-0000-000000000004','outsider_d','everyone'),
 ('00000000-0000-0000-0000-000000000005','target_e','everyone'),
 ('00000000-0000-0000-0000-000000000006','target_f','everyone'),
 ('00000000-0000-0000-0000-000000000007','quiet_g','nobody'),
 ('00000000-0000-0000-0000-000000000008','follow_h','followers');
insert into public.buildpulse_social_conversations(id,kind,title,created_by) values
 ('10000000-0000-0000-0000-000000000001','group','Fixture group A','00000000-0000-0000-0000-000000000001'),
 ('10000000-0000-0000-0000-000000000002','direct',null,'00000000-0000-0000-0000-000000000001'),
 ('10000000-0000-0000-0000-000000000003','group','Fixture group D','00000000-0000-0000-0000-000000000004');
insert into public.buildpulse_social_members(conversation_id,user_id,role) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','owner'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','moderator'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','member'),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','owner'),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003','member'),
 ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004','owner'),
 ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000005','member');
insert into public.buildpulse_social_messages(conversation_id,sender_id,ciphertext,nonce,client_message_id) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','fixture_ciphertext_a','fixture_nonce_a','fixture_message_a'),
 ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004','fixture_ciphertext_d','fixture_nonce_d','fixture_message_d');
insert into auth.sessions(id,user_id,created_at,updated_at,refreshed_at,user_agent,ip,aal)
values
 ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',now(),now(),now(),'fixture_a','127.0.0.1','aal1'),
 ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002',now(),now(),now(),'fixture_b','127.0.0.2','aal1');
