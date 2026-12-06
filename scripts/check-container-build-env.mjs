import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

export function validateContainerBuildEnv(env){
 const errors=[];
 for(const name of ["BUILDPULSE_BACKEND_PROVIDER","NEXT_PUBLIC_BUILDPULSE_BACKEND_PROVIDER"]){
  if(env[name]!==undefined&&env[name].trim().toLowerCase()!=="supabase")errors.push("Unsupported transitional build provider: "+name);
 }
 const raw=(env.NEXT_PUBLIC_SUPABASE_URL??"").trim();
 const key=(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY??"").trim();
 try{
  const url=new URL(raw);
  if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||url.pathname!=="/")errors.push("NEXT_PUBLIC_SUPABASE_URL must be an HTTPS origin");
 }catch{errors.push("NEXT_PUBLIC_SUPABASE_URL is required as an HTTPS origin")}
 if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))errors.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be an explicit publishable key");
 for(const name of Object.keys(env)){
  if(/^(SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY|CRON_SECRET|AWS_SECRET_ACCESS_KEY|AWS_SESSION_TOKEN)$/.test(name)&&env[name])errors.push("Privileged runtime credential present at build: "+name);
  if(/^NEXT_PUBLIC_/.test(name)&&/(SECRET|SERVICE_ROLE|PRIVATE_KEY|PASSWORD|ACCESS_TOKEN)/i.test(name)&&env[name])errors.push("Prohibited public environment variable: "+name);
 }
 return errors;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const errors=validateContainerBuildEnv(process.env);
 if(errors.length){for(const error of errors)console.error(error);process.exitCode=1}
 else console.log("Transitional container build configuration validated (not runtime connectivity)");
}
