import {test} from "node:test";
import assert from "node:assert/strict";
import {validateContainerBuildEnv} from "./check-container-build-env.mjs";
const valid={NEXT_PUBLIC_SUPABASE_URL:"https://example.com",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_fixture"};
test("explicit HTTPS and public key pass",()=>assert.deepEqual(validateContainerBuildEnv(valid),[]));
test("no implicit defaults",()=>assert.equal(validateContainerBuildEnv({}).length,2));
test("insecure origin rejected",()=>assert.equal(validateContainerBuildEnv({...valid,NEXT_PUBLIC_SUPABASE_URL:"http://example.com"}).length,1));
test("credential-bearing origin rejected",()=>assert.equal(validateContainerBuildEnv({...valid,NEXT_PUBLIC_SUPABASE_URL:"https://a:b@example.com"}).length,1));
test("origin path rejected",()=>assert.equal(validateContainerBuildEnv({...valid,NEXT_PUBLIC_SUPABASE_URL:"https://example.com/rest/v1"}).length,1));
test("origin query rejected",()=>assert.equal(validateContainerBuildEnv({...valid,NEXT_PUBLIC_SUPABASE_URL:"https://example.com?q=x"}).length,1));
test("nonpublishable key rejected",()=>assert.equal(validateContainerBuildEnv({...valid,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"not_a_public_key"}).length,1));
test("runtime credential rejected without printing value",()=>{const r=validateContainerBuildEnv({...valid,CRON_SECRET:"fixture-value"});assert.equal(r.length,1);assert.ok(!r[0].includes("fixture-value"));});
test("public secret configuration rejected",()=>assert.equal(validateContainerBuildEnv({...valid,NEXT_PUBLIC_PRIVATE_KEY:"fixture"}).length,1));
test("matching transitional providers accepted",()=>assert.deepEqual(validateContainerBuildEnv({...valid,BUILDPULSE_BACKEND_PROVIDER:"supabase",NEXT_PUBLIC_BUILDPULSE_BACKEND_PROVIDER:"supabase"}),[]));
test("unqualified target provider cannot build a transitional image",()=>assert.equal(validateContainerBuildEnv({...valid,NEXT_PUBLIC_BUILDPULSE_BACKEND_PROVIDER:"enteledata"}).length,1));
test("server provider mismatch rejected",()=>assert.equal(validateContainerBuildEnv({...valid,BUILDPULSE_BACKEND_PROVIDER:"enteledata",NEXT_PUBLIC_BUILDPULSE_BACKEND_PROVIDER:"supabase"}).length,1));
test("explicit empty provider is not a default",()=>assert.equal(validateContainerBuildEnv({...valid,NEXT_PUBLIC_BUILDPULSE_BACKEND_PROVIDER:""}).length,1));

// Explicitly reject documented runtime credentials, without echoing synthetic values.
const runtimeOnlyCredentials=[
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
];
for(const name of runtimeOnlyCredentials){
 test(`runtime-only credential ${name} rejected without value disclosure`,()=>{
  const sentinel="fixture-secret-not-for-logs";
  assert.deepEqual(validateContainerBuildEnv({...valid,[name]:sentinel}),["Privileged runtime credential present at build: "+name]);
  assert.deepEqual(validateContainerBuildEnv({...valid,[name]:""}),[]);
 });
}
test("documented public build configuration remains allowed",()=>assert.deepEqual(validateContainerBuildEnv({...valid,NEXT_PUBLIC_BUILDPULSE_ORIGIN:"https://example.com",NEXT_PUBLIC_BUILDPULSE_VAPID_PUBLIC_KEY:"fixture-public"}),[]));
