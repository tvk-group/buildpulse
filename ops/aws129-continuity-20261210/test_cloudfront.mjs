import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {build} from './build_cloudfront.mjs';
const page=Buffer.from('<html>synthetic</html>');
const pin=createHash('sha1').update('blob '+page.length+'\0').update(page).digest('hex');
const code=build(page,pin);
function invoke(host='buildpulse.news',method='GET',uri='/',extra={}){
 return runInNewContext(code+';handler(event)',{event:{request:{headers:{host:{value:host,...extra}},method,uri,querystring:{secret:{value:'not-reflected'}}}}});
}
test('exact body and headers',()=>{const r=invoke();assert.equal(r.statusCode,503);assert.equal(r.body.data,page.toString());assert.equal(r.headers['cache-control'].value,'no-store');assert.match(r.headers['content-security-policy'].value,/frame-ancestors 'none'/);assert.equal(r.cookies,undefined)});
test('HEAD no body',()=>assert.equal(invoke('buildpulse.news','HEAD').body,undefined));
test('canonical redirect strips query',()=>{const r=invoke('www.buildpulse.news','GET','/news');assert.equal(r.statusCode,308);assert.equal(r.headers.location.value,'https://buildpulse.news/news')});
test('POST never redirected',()=>assert.equal(invoke('www.buildpulse.news','POST').statusCode,503));
test('unsafe URI never redirected',()=>{for(const p of ['//evil.invalid','/a%0d','/a\\b','/a\n','/a?b'])assert.equal(invoke('www.buildpulse.news','GET',p).statusCode,503)});
test('unknown host blocked',()=>assert.equal(invoke('other.invalid').statusCode,421));
test('duplicate host blocked',()=>assert.equal(invoke('buildpulse.news','GET','/',{multiValue:[{value:'buildpulse.news'},{value:'other.invalid'}]}).statusCode,421));
test('wrong page rejected',()=>assert.throws(()=>build(page)));
test('malformed UTF8 rejected',()=>assert.throws(()=>build(Buffer.from([255]),pin)));
test('oversize rejected',()=>assert.throws(()=>build(Buffer.alloc(4097),pin)));
