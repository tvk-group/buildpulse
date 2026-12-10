import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

// Runtime-only credentials from the documented application environment and AWS credential chain.
// Explicit names preserve legitimate public build configuration; this is not a substitute for isolated build identity.
const runtimeCredentialNames=new Set([
 "SUPABASE_SECRET_KEY",
 "SUPABASE_SERVICE_ROLE_KEY",
 "CRON_SECRET",
 "AWS_SECRET_ACCESS_KEY",
 "AWS_SESSION_TOKEN",
 "BUILDPULSE_REVIEW_SECRET",
 "BUILDPULSE_PREFERENCES_SECRET",
 "PROTON_SMTP_TOKEN",
 "RESEND_API_KEY",
 "BREVO_API_KEY",
 "BREVO_WEBHOOK_SECRET",
 "MARKETING_UNSUBSCRIBE_SECRET",
 "BUILDPULSE_LOCAL_AI_API_KEY",
 "NVIDIA_NIM_API_KEY",
 "OPENAI_API_KEY",
 "TWELVE_DATA_API_KEY",
 "FINNHUB_API_KEY",
 "FRED_API_KEY",
 "NASDAQ_DATA_LINK_API_KEY",
 "SOVRA_LEARNING_INGEST_SECRET",
 "SOVRA_LEARNING_VISITOR_SALT",
 "AWS_ACCESS_KEY_ID",
 "AWS_SECURITY_TOKEN",
]);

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
  if(runtimeCredentialNames.has(name)&&env[name])errors.push("Privileged runtime credential present at build: "+name);
  if(/^NEXT_PUBLIC_/.test(name)&&/(SECRET|SERVICE_ROLE|PRIVATE_KEY|PASSWORD|ACCESS_TOKEN)/i.test(name)&&env[name])errors.push("Prohibited public environment variable: "+name);
 }
 return errors;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const errors=validateContainerBuildEnv(process.env);
 if(errors.length){for(const error of errors)console.error(error);process.exitCode=1}
 else console.log("Transitional container build configuration validated (not runtime connectivity)");
}
