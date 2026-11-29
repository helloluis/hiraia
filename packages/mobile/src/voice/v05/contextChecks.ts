import {prepare,phones} from './frontend';
import {cardSpeechInput} from './cardInput';
import {reviewedCardHints,type CardVoiceContext} from './cardPronunciation';
import goldens from './context-goldens.json';
export function contextTrace(text:string,context?:CardVoiceContext) {
 const input=cardSpeechInput(text.trim());
 const hints=reviewedCardHints(input,'tagalog','filipino',context);
 const prepared=prepare(input,'filipino',{pronunciationOverrides:hints});
 return {input,hints,prepared,parts:prepared.parts.map(p=>({normalized:p.text,phonemes:phones(p.text,'tagalog',hints),ids:p.ids}))};
}
export function contextualFrontendChecks() {
 const rows=goldens.map(g=>{const context=g.enabled?{cardId:g.cardId,field:'body' as const,originalText:g.text}:undefined;
  const trace=contextTrace(g.text,context);return {id:g.id,enabled:g.enabled,pass:JSON.stringify(trace.parts)===JSON.stringify(g.parts),trace};});
 const wet=goldens[0]!,control=goldens[2]!;
 const controls=[
  {id:'unknown-card',cardId:'unknown',text:wet.text},
  {id:'edited-trailing-space-before-ui-trim',cardId:wet.cardId,text:wet.text+' '},
  {id:'edited-word',cardId:wet.cardId,text:wet.text.replace('basang','binabasa')},
  {id:'edited-case',cardId:wet.cardId,text:wet.text.toUpperCase()},
  {id:'edited-layout',cardId:wet.cardId,text:wet.text.replace('! ','!\n\n')},
  {id:'read-diagnostic',cardId:'read-diagnostic',text:'Basa muna tayo ng kuwento.'},
  {id:'unseen-wet',cardId:'unknown',text:'Basa ang papel.'},
 ].map(c=>{const context={cardId:c.cardId,field:'body' as const,originalText:c.text};const t=contextTrace(c.text,context),b=contextTrace(c.text);
  return {...c,pass:t.hints.length===0&&JSON.stringify(t.parts)===JSON.stringify(b.parts),trace:t};});
 const title=reviewedCardHints(wet.text,'tagalog','filipino',{cardId:wet.cardId,field:'title',originalText:wet.text});
 const otherModels=['english-rc','english-r0','filipino-r0'].map(m=>({model:m,pass:reviewedCardHints(wet.text,m.startsWith('english')?'english':'tagalog',m,{cardId:wet.cardId,field:'body',originalText:wet.text}).length===0}));
 const pass=rows.every(r=>r.pass)&&controls.every(r=>r.pass)&&title.length===0&&otherModels.every(r=>r.pass);
 return {status:pass?'PASS':'FAIL',rows,controls,titleExcluded:title.length===0,otherModels};
}
