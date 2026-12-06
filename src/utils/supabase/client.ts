import {createBrowserClient} from "@supabase/ssr";
import {requireSupabasePublicConfig} from "@/lib/supabase/env";

export const createClient=()=>{
 const {url,key}=requireSupabasePublicConfig();
 return createBrowserClient(url,key);
};
