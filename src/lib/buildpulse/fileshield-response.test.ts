import {describe,expect,it} from "vitest";
import {readFileshieldResult} from "./fileshield-response";
import {readFileSync} from "node:fs";
const valid=JSON.stringify({schema:"tvk.fileshield.api.v1",verdict:"ALLOW"});
const response=(body:string,length=Buffer.byteLength(body),type="application/json",status=200)=>new Response(body,{status,headers:{"content-type":type,"content-length":String(length)}});
describe("FileShield bounded response",()=>{
 it("accepts bounded object",async()=>expect(await readFileshieldResult(response(valid))).toMatchObject({verdict:"ALLOW"}));
 it.each([["null",4],["[]",2],["{",1],[valid,1],[valid,4097],["x".repeat(4097),10]] as const)("rejects invalid object or length %#",async(body,len)=>expect(readFileshieldResult(response(body,len))).rejects.toThrow());
 it("rejects content-type, status, redirects",async()=>{
  await expect(readFileshieldResult(response(valid,Buffer.byteLength(valid),"text/html"))).rejects.toThrow();
  await expect(readFileshieldResult(response(valid,Buffer.byteLength(valid),"application/json",503))).rejects.toThrow();
  const redirected=response(valid);Object.defineProperty(redirected,"redirected",{value:true});await expect(readFileshieldResult(redirected)).rejects.toThrow();
 });
 it("retains digest and ALLOW checks and refuses redirects",()=>{
  const source=readFileSync("src/app/api/buildpulse/advertiser/creative/route.ts","utf8");
  expect(source).toContain('redirect:"error"');expect(source).toContain("scanResult=await readFileshieldResult(scanResponse)");
  expect(source).toContain("scanResult.sha256!==sha256");expect(source).toContain("scanResult.size_bytes!==bytes.length");expect(source).toContain('scanResult.verdict!=="ALLOW"');
 });
});
