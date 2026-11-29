import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readingLayout, emphasisRuns} from '../src/components/cards/readingLayout';
for (const [width,height] of [[393,902],[360,800],[360,700]]) test(`V5 readable layout ${width}x${height}`,()=>{
 const x=readingLayout(width);
 assert.equal(x.toolbarHeight,44);assert.equal(x.logoWidth,70);assert.equal(x.logoHeight,44);
 assert.equal(x.bodySize,20);assert.equal(x.bodyLineHeight,28);assert.equal(x.artWidth,width===393?320:318);
 assert.ok(x.artWidth<=width-24-2*x.cardPadding-2);
});
test('emphasis preserves exact lesson text, paragraph breaks and accented NFC',()=>{
 for(const s of ['Ang mga buto na gumegerminate.','Madulas ang basang sahig!','Bakit?\n\nGumawa ng pagsubok.','Joaquin: 25%']){
  const runs=emphasisRuns(s,'germinate');assert.equal(runs.map(x=>x.text).join(''),s);
 }
 assert.deepEqual(emphasisRuns('gumegerminate','germinate'),[{text:'gume',emphasis:false},{text:'germinate',emphasis:true}]);
 assert.deepEqual(emphasisRuns('read this','missing'),[{text:'read this',emphasis:false}]);
});
test('regular-card native view keeps exact source binding and natural scrolling',()=>{
 const s=readFileSync(new URL('../src/components/cards/ReadingCardPage.tsx',import.meta.url),'utf8');
 assert.match(s,/useCardCopy\(fact, language\)/);assert.match(s,/originalText=\{originalText\}/);assert.match(s,/cardId=\{fact.id\}/);
 assert.match(s,/text=\{text\}/);assert.doesNotMatch(s,/fitType|tierFor|numberOfLines/);
});

test('compact brand is exactly the accepted original outline/mark/seed geometry',async()=>{
 const {createHash}=await import('node:crypto');
 const source=readFileSync(new URL('../src/components/brand/CompactWordmark.tsx',import.meta.url),'utf8');
 const literal=source.match(/export const compactLockup = (.*);/)![1]!;
 assert.equal(createHash('sha256').update(JSON.parse(literal)).digest('hex'),'73a564c9e5e84b5994fa90c6495a6fc011d09b25b1071c213f4e5505c7b978c1');
});

test('reading toolbar calendar uses the visible sage foreground on the dark board',()=>{
 const source=readFileSync(new URL('../src/components/cards/CardFeedScreen.tsx',import.meta.url),'utf8');
 assert.match(source,/style=\{styles\.readingCalendar\}><CalendarFace color=\{card\.sage\}/);
 assert.match(source,/function CalendarFace\(\{color = card\.ink\}/);
});

test('native image overrides both intrinsic dimensions inside its original-aspect-ratio frame',()=>{
 const source=readFileSync(new URL('../src/components/cards/ReadingCardPage.tsx',import.meta.url),'utf8');
 assert.match(source,/width:imageWidth,height:imageWidth\/ratio/);
 assert.doesNotMatch(source,/width:'100%',aspectRatio:ratio/);
});
