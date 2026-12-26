import {test} from 'node:test';
import assert from 'node:assert/strict';
import {literalNumbersPreserved} from '../src/lib/buildpulse/translation-release-policy.ts';
const compare=(a,b)=>literalNumbersPreserved([{id:'n',text:a}],[{id:'n',text:b}]);
const cases=[
 ['unchanged signed value','growth -5%','decrease -5%',true],
 ['lost negative sign','-5%','5%',false],
 ['reversed sign','+5%','-5%',false],
 ['unicode minus','-5%','−5%',true],
 ['fullwidth plus','+5%','＋５％',true],
 ['percent omitted','20%','20',false],
 ['percent inserted','20','20%',false],
 ['per mille changed','5‰','5%',false],
 ['basis-ten-thousand sign changed','5‱','5‰',false],
 ['localized percent spacing','20%','20\u202f%',true],
 ['currency changed','$100','€100',false],
 ['currency removed','£100','100',false],
 ['currency spacing','$100','$ 100',true],
 ['currency association changed','$100 and €20','€100 and $20',false],
 ['currency relocation conservatively reviewed','$100','100$',false],
 ['Arabic digits and percent','20%','٢٠٪',true],
 ['Devanagari digits','2026','२०२६',true],
 ['unsupported numeral forms require review','২০২৬','২০২৬',false],
 ['date unchanged','2026-12-06','2026-12-06',true],
 ['changed date','2026-12-06','2026-12-07',false],
 ['changed range','5-10','5-11',false],
 ['changed decimal separator conservatively reviewed','2.5','2,5',false],
 ['reordered numeric tokens','5 and 10','10 and 5',true],
 ['empty numeric sets','No figures','No numbers',true],
 ['added numeric claim','No figures','One claim: 2',false],
 ['duplicate numeric occurrence removed','5 and 5','5',false],
];
for(const [name,before,after,expected] of cases)test(name,()=>assert.equal(compare(before,after),expected));
test('segment identity must match',()=>assert.equal(literalNumbersPreserved([{id:'a',text:'5'}],[{id:'b',text:'5'}]),false));
test('segment count must match',()=>assert.equal(literalNumbersPreserved([{id:'a',text:'5'}],[]),false));
