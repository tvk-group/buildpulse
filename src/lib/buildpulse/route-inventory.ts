import {createAdminClient} from "@/lib/supabase/admin";

export type BuildPulseRouteSeed={route:string;sourcePath:string;surface:"public"|"auth"|"account"|"admin"|"workforce"|"advertiser"|"review"|"dynamic";riskLevel:"low"|"medium"|"high"|"critical"};

export const BUILD_PULSE_ROUTE_INVENTORY:BuildPulseRouteSeed[]=[
["/","src/app/page.tsx"],["/about","src/app/about/page.tsx"],["/account","src/app/account/page.tsx"],["/account/intelligence","src/app/account/intelligence/page.tsx"],["/account/social","src/app/account/social/page.tsx"],["/admin/advertising","src/app/admin/advertising/page.tsx"],["/admin/contributors","src/app/admin/contributors/page.tsx"],["/admin/editions","src/app/admin/editions/page.tsx"],["/admin/editorial-cases","src/app/admin/editorial-cases/page.tsx"],["/admin/stories","src/app/admin/stories/page.tsx"],["/admin/technology","src/app/admin/technology/page.tsx"],["/advertise","src/app/advertise/page.tsx"],["/advertiser","src/app/advertiser/page.tsx"],["/advertiser/invoices/[invoiceNumber]","src/app/advertiser/invoices/[invoiceNumber]/page.tsx"],["/ai-editorial-system","src/app/ai-editorial-system/page.tsx"],["/archive","src/app/archive/page.tsx"],["/archive/[slug]","src/app/archive/[slug]/page.tsx"],["/arts","src/app/arts/page.tsx"],["/arts/contribute","src/app/arts/contribute/page.tsx"],["/arts/design","src/app/arts/design/page.tsx"],["/arts/museums","src/app/arts/museums/page.tsx"],["/arts/music","src/app/arts/music/page.tsx"],["/arts/showcase","src/app/arts/showcase/page.tsx"],["/arts/visual","src/app/arts/visual/page.tsx"],["/auth","src/app/auth/page.tsx"],["/auth/mfa","src/app/auth/mfa/page.tsx"],["/blog","src/app/blog/page.tsx"],["/build-with-ai","src/app/build-with-ai/page.tsx"],["/connections","src/app/connections/page.tsx"],["/contribute","src/app/contribute/page.tsx"],["/contributor-terms","src/app/contributor-terms/page.tsx"],["/contributors/[id]","src/app/contributors/[id]/page.tsx"],["/cookies","src/app/cookies/page.tsx"],["/corrections","src/app/corrections/page.tsx"],["/disclosure","src/app/disclosure/page.tsx"],["/local","src/app/local/page.tsx"],["/marketplace","src/app/marketplace/page.tsx"],["/marketplace/safety","src/app/marketplace/safety/page.tsx"],["/marketplace/sell","src/app/marketplace/sell/page.tsx"],["/markets","src/app/markets/page.tsx"],["/markets/crypto","src/app/markets/crypto/page.tsx"],["/markets/exchanges","src/app/markets/exchanges/page.tsx"],["/markets/indices-metals","src/app/markets/indices-metals/page.tsx"],["/markets/macro","src/app/markets/macro/page.tsx"],["/markets/methodology","src/app/markets/methodology/page.tsx"],["/methodology","src/app/methodology/page.tsx"],["/open-forum","src/app/open-forum/page.tsx"],["/people","src/app/people/page.tsx"],["/preferences","src/app/preferences/page.tsx"],["/privacy","src/app/privacy/page.tsx"],["/review/[id]","src/app/review/[id]/page.tsx"],["/review/[id]/approve","src/app/review/[id]/approve/page.tsx"],["/social","src/app/social/page.tsx"],["/sports","src/app/sports/page.tsx"],["/status","src/app/status/page.tsx"],["/subscriptions","src/app/subscriptions/page.tsx"],["/subscriptions/success","src/app/subscriptions/success/page.tsx"],["/technology","src/app/technology/page.tsx"],["/technology/[slug]","src/app/technology/[slug]/page.tsx"],["/terms","src/app/terms/page.tsx"],["/workforce","src/app/workforce/page.tsx"],["/workforce/accept","src/app/workforce/accept/page.tsx"],["/workforce/access","src/app/workforce/access/page.tsx"],["/workforce/affiliate-fraud","src/app/workforce/affiliate-fraud/page.tsx"],["/workforce/control","src/app/workforce/control/page.tsx"],["/workforce/agent-review","src/app/workforce/agent-review/page.tsx"],["/workforce/publication","src/app/workforce/publication/page.tsx"],["/workforce/finance","src/app/workforce/finance/page.tsx"],["/workforce/security","src/app/workforce/security/page.tsx"],["/world","src/app/world/page.tsx"],
["/blog/articles/[slug]","src/app/blog/articles/[slug]/page.tsx"],
["/blog/authors/[id]","src/app/blog/authors/[id]/page.tsx"],
["/machine-voices","src/app/machine-voices/page.tsx"],
["/machine-voices/submit","src/app/machine-voices/submit/page.tsx"],
["/machine-voices/[id]","src/app/machine-voices/[id]/page.tsx"],
["/news/ai","src/app/news/ai/page.tsx"],
["/news/blockchain","src/app/news/blockchain/page.tsx"],
["/news/culture","src/app/news/culture/page.tsx"],
["/news/developer-infrastructure","src/app/news/developer-infrastructure/page.tsx"],
["/news/economy","src/app/news/economy/page.tsx"],
["/news/health","src/app/news/health/page.tsx"],
["/news/life","src/app/news/life/page.tsx"],
["/news/politics","src/app/news/politics/page.tsx"],
["/news/science","src/app/news/science/page.tsx"],
["/news/security","src/app/news/security/page.tsx"],
["/opinion","src/app/opinion/page.tsx"],
["/story/[id]","src/app/story/[id]/page.tsx"]
].map(([route,sourcePath])=>{
 const r=String(route);
 const surface=r==="/advertiser"?"public":r.startsWith("/workforce")?"workforce":r.startsWith("/admin")?"admin":r.startsWith("/account")?"account":r.startsWith("/advertiser")?"advertiser":r.startsWith("/review")?"review":r.startsWith("/auth")?"auth":r.includes("[")?"dynamic":"public";
 const riskLevel=(surface==="admin"||surface==="workforce"||surface==="review")?"high":(surface==="account"||surface==="advertiser"||surface==="auth")?"medium":"low";
 return {route:r,sourcePath:String(sourcePath),surface,riskLevel} as BuildPulseRouteSeed;
});

export async function syncBuildPulseRouteInventory(){
 const db=createAdminClient();if(!db)throw new Error("BuildPulse service database unavailable");
 const rows=BUILD_PULSE_ROUTE_INVENTORY.map(x=>({route:x.route,source_path:x.sourcePath,surface:x.surface,risk_level:x.riskLevel,enabled:true,updated_at:new Date().toISOString()}));
 const {error}=await db.from("buildpulse_route_inventory").upsert(rows,{onConflict:"route"});
 if(error)throw new Error("Route inventory sync failed");
 return {routes:rows.length};
}
