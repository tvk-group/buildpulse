import {describe,expect,it} from "vitest";
import {NextRequest} from "next/server";
import {GET} from "../../app/api/buildpulse/context/route";
async function request(headers:Record<string,string>){const res=await GET(new NextRequest("https://example.invalid/api/buildpulse/context",{headers}));expect(res.headers.get("cache-control")).toBe("private, no-store");return res.json()}
describe("coarse edge locale context",()=>{
 it("supports Cloudflare while withholding city/timezone",async()=>expect(await request({"cf-ipcountry":"DE","cf-region-code":"BE","cf-city":"Berlin","cf-timezone":"Europe/Berlin"})).toMatchObject({country:"DE",region:"BE",city:"",timezone:"",localeHint:"de",ipStored:false}));
 it("supports CloudFront fallback",async()=>expect(await request({"cf-ipcountry":"XX","cloudfront-viewer-country":"TR"})).toMatchObject({country:"TR",localeHint:"tr"}));
 it("rejects malformed edge values",async()=>expect(await request({"cf-ipcountry":"USA","cf-region-code":"NY","accept-language":"fr-FR"})).toMatchObject({country:"",region:"",city:"",timezone:"",localeHint:"fr",source:"browser-fallback"}));
});
