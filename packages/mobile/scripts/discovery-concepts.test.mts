import assert from 'node:assert/strict';
import {test} from 'node:test';
import index from '../src/generated/cardsIndex.generated.json';
import {supplement} from '../src/data/lessonSupplement';
import {discoveryConcepts, discoveryConceptCooldown} from '../src/data/discoveryConcepts';
import {loadCards} from './load-cards-node.mts';
import {lessonsForGrade,planLesson} from '../src/data/lessonPlan';
const C=await loadCards();
test('reviewed overlapping facts are spaced equally for local and global subjects',()=>{
 const all=Object.values(discoveryConcepts).flat();
 assert.equal(new Set(all).size,all.length);
 for(const group of Object.values(discoveryConcepts)){
  const allowed=discoveryConceptCooldown(group[0]!);
  for(const id of group){assert.ok(C.getCard(id),id);assert.equal(allowed(id),false,id);}
  const afterWindow=discoveryConceptCooldown('unrelated', [...group,'a','b','c','d','e']);
  for(const id of group)assert.equal(afterWindow(id),true,id);
 }
});
test('same animal with a different learning purpose is not blocked',()=>{
 const ostrich=discoveryConceptCooldown('ffct-01100');
 for(const id of ['ffct-01381','ffct-08439','ffct-09527','ffct-09975'])assert.ok(ostrich(id),id);
 const chicken=discoveryConceptCooldown('ffct-03917');
 for(const id of ['ffct-02427','ffct-11274'])assert.ok(chicken(id),id);
 for(const id of ['ffct-09315','ffct-10953','ffct-14509'])assert.ok(discoveryConceptCooldown('ffct-06436')(id),id);
});
test('real discovery skips nearby variants, with or without a feed context',()=>{
 for(const group of Object.values(discoveryConcepts)){
  const cur=group[0]!;
  for(const ctx of [undefined,{studentGrade:5,currentQuarter:2,now:1,cardSeen:new Map(),competencySeen:new Map()}]){
   const choices=C.nextChoices(cur,new Set([cur]),'english',{recentIds:[cur],ctx});
   assert.ok(choices.length);
   for(const ch of choices)assert.ok(!group.includes(ch.factId),`${cur} -> ${ch.factId}`);
  }
 }
});
test('exhausted discovery can fall back; reviewed groups never permanently ban a card',()=>{
 const [cur, remaining]=discoveryConcepts.chickenIncubation;
 const seen=new Set([...index.cards,...supplement.cards].map(c=>c.id));
 seen.delete(remaining!);
 const choices=C.nextChoices(cur,seen,'english',{recentIds:[cur!]});
 assert.ok(choices.some((c:any)=>c.factId===remaining));
});
test('camouflage retains global examples and adds a quiz-backed insect in the actual term run',()=>{
 const lesson=lessonsForGrade(5).find(l=>l.units.some(u=>u.id==='G5-L-9:camouflage'))!;
 assert.ok(lesson);
 const unit=lesson.units.find(u=>u.id==='G5-L-9:camouflage')!;
 for(const id of ['ffct-01177','ffct-08556','ffct-08731']){
  assert.ok(unit.cardIds.includes(id));assert.ok(unit.quizCardIds.includes(id));assert.ok(C.questionForFact(id));
 }
 assert.ok(C.getCard('ffct-09519'),'generic explanation remains in discovery');
 for(let seed=0;seed<8;seed++){
  const run=planLesson(lesson,new Set(),undefined,seed);
  for(const id of unit.cardIds)assert.ok(run.cards.includes(id));
  assert.deepEqual(planLesson(lesson,new Set(),JSON.parse(JSON.stringify(run)),999).cards,run.cards);
 }
});
