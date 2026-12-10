import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const PIN='525c98e547ad51b2488a58c4d21fd8f728f623b4';
export function build(page,pin=PIN){
 if(!Buffer.isBuffer(page)||!page.length||page.length>4096||!Buffer.from(page.toString('utf8'),'utf8').equals(page))throw Error('invalid page');
 const blob=createHash('sha1').update('blob '+page.length+'\0').update(page).digest('hex');
 if(blob!==pin)throw Error('page identity mismatch');
 const code='var PAGE='+JSON.stringify(page.toString('utf8'))+';\n'+handler.toString()+'\n';
 if(Buffer.byteLength(code)>10000)throw Error('function too large');
 return code;
}
function handler(event){
 var req=event.request,host=req.headers.host;
 var h={'cache-control':{value:'no-store'},'content-security-policy':{value:"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"},'x-content-type-options':{value:'nosniff'},'referrer-policy':{value:'no-referrer'},'x-robots-tag':{value:'noindex,nofollow,noarchive'}};
 if(!host||host.multiValue||(host.value!=='buildpulse.news'&&host.value!=='www.buildpulse.news'))return {statusCode:421,headers:h};
 var safe=req.method==='GET'||req.method==='HEAD';
 if(host.value==='www.buildpulse.news'&&safe&&typeof req.uri==='string'&&/^\/[A-Za-z0-9._~/-]*$/.test(req.uri)&&!/[\r\n]/.test(req.uri)&&req.uri.indexOf('//')!==0){
  h.location={value:'https://buildpulse.news'+req.uri};return {statusCode:308,headers:h};
 }
 h['content-type']={value:'text/html; charset=utf-8'};
 var res={statusCode:503,headers:h};
 if(req.method!=='HEAD')res.body={encoding:'text',data:PAGE};
 return res;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length!==4)throw Error('usage: node build_cloudfront.mjs index.html output.js');
 const page=readFileSync(process.argv[2]),code=build(page);
 writeFileSync(process.argv[3],code,{flag:'wx'});
 console.log(JSON.stringify({page_sha256:createHash('sha256').update(page).digest('hex'),function_sha256:createHash('sha256').update(code).digest('hex'),bytes:Buffer.byteLength(code),release_authorized:false}));
}
