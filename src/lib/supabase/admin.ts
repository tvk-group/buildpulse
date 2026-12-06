import {createClient} from "@supabase/supabase-js";
import {resolvePrivilegedBackend} from "@/lib/supabase/backend-config-policy";

export function createAdminClient(){
 if(typeof window!=="undefined")return null;
 const config=resolvePrivilegedBackend({
  publicProvider:process.env.NEXT_PUBLIC_BUILDPULSE_BACKEND_PROVIDER,
  serverProvider:process.env.BUILDPULSE_BACKEND_PROVIDER,
  publicUrl:process.env.NEXT_PUBLIC_SUPABASE_URL,
  serverUrl:process.env.SUPABASE_URL,
  secretKey:process.env.SUPABASE_SECRET_KEY,
  serviceRoleKey:process.env.SUPABASE_SERVICE_ROLE_KEY
 });
 if(!config)return null;
 return createClient(config.url,config.key,{auth:{autoRefreshToken:false,persistSession:false}});
}
