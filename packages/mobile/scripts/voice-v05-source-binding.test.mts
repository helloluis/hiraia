import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {reviewedCardHints} from '../src/voice/v05/cardPronunciation.ts';
import annotations from '../src/voice/v05/reviewed-card-pronunciations.json';
// Execute the actual cardText accessor with an isolated cardDb row, without loading React Native.
const path=process.env.HIRAIA_CARD_ACCESSOR_BEFORE ?? new URL('../src/data/cards.ts',import.meta.url);
const source=readFileSync(path,'utf8').match(/export function cardText\([\s\S]*?\n\}/)![0].replace('export ','');
const wet=annotations.cards['ffct-27862'].exactText;
for(const [id,raw,expected] of [['ffct-27862',wet,1],['ffct-27862',wet+' ',0],['unknown',wet,0]] as const){
 test('raw record binding survives display trim: '+id+' '+JSON.stringify(raw.slice(-7)),()=>{
  const accessor=runInNewContext(stripTypeScriptTypes(source)+';cardText',{cardRow:()=>({fact:{tl:raw}}),FALLBACK:{tagalog:['tl']}});
  const display=accessor({id},'tagalog'),original=accessor({id},'tagalog',true);
  assert.equal(display,raw.trim());assert.equal(original,raw);
  assert.equal(reviewedCardHints(display,'tagalog','filipino',{cardId:id,field:'body',originalText:original}).length,expected);
 });
}
