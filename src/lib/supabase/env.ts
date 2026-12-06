import {resolvePublicBackend,type PublicBackendConfig} from "@/lib/supabase/backend-config-policy";
export type SupabasePublicConfig=PublicBackendConfig;
export function getSupabasePublicConfig():SupabasePublicConfig{
 return resolvePublicBackend({
  publicProvider:process.env.NEXT_PUBLIC_BUILDPULSE_BACKEND_PROVIDER,
  serverProvider:typeof window==="undefined"?process.env.BUILDPULSE_BACKEND_PROVIDER:undefined,
  publicUrl:process.env.NEXT_PUBLIC_SUPABASE_URL,
  publishableKey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  anonKey:process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
 });
}
export function requireSupabasePublicConfig():SupabasePublicConfig{
 const config=getSupabasePublicConfig();
 if(!config.configured)throw new Error("BuildPulse public backend is not configured");
 return config;
}
