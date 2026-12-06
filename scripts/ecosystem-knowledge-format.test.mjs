import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ecosystemContext,ecosystemEvidence} from '../src/lib/buildpulse/ecosystem-knowledge.ts';
test('empty request does not inject context',()=>assert.equal(ecosystemContext(''),'') );
test('real newline separators rather than literal escape sequences',()=>{const context=ecosystemContext('BuildPulse AI');assert.ok(context.includes('\n\n'));assert.equal(context.includes('\\n'),false)});
test('selected evidence and source URLs stay associated',()=>{const query='EnteleWALLET';const evidence=ecosystemEvidence(query);const context=ecosystemContext(query);assert.ok(evidence.length);for(const [i,node] of evidence.entries())assert.ok(context.includes('['+(i+1)+'] '+node.label+' ('+node.type+')\n'+node.summary+'\nOfficial: '+node.url))});
test('reference warning remains present',()=>assert.match(ecosystemContext('SOVRA AI'),/Do not invent unsupported status claims/));
test('canonical ecosystem spelling retained',()=>assert.ok(ecosystemContext('Entelechrome').includes('ENTELΞKRON')));
