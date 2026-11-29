import { encode as encodeR0 } from "../tokenizer";
// Native staging port of frozen hiraia-phonemes-v2. No acoustic/model changes.
import {normalizeForSpeech} from './normalize';
import {speechChunks} from './chunk';
import {coalesceShortFragments} from './pause_policy';
import FRONTEND_DATA from "./data.json";
let Native: {phonemes(text:string):string};
export function bindPhonemizer(fn:(text:string)=>string) { Native={phonemes:fn}; }
const D:any=FRONTEND_DATA, vowels='aeiouAEIOU';
const functionWords=new Set('ang ng sa at ay na ni si kay mga nang ka ko mo po ba pa man kung may o rin din daw raw lang'.split(' '));
const priority=new Set([...functionWords,...'kita tayo kami kayo sila ako ikaw siya ito iyan iyon dito diyan doon isa muna para pero hindi opo naman lamang dahil kapag habang bago pag maging saan ano anong alin kanino sino bakit paano ilang marami ibang mayroon wala walang lahat'.split(' '),...D.overrides.filipino_routing_priority||[]]);
const membership=new Set(D.membership), borrowings=new Set(D.overrides.english_borrowings_in_filipino), ambiguous=new Set(D.overrides.ambiguous_loans_for_language_review);
const removeMarks=(s:string)=>s.normalize('NFD').replace(/[\u0300\u0301\u0302]/g,'').normalize('NFC');
const filipinoPriority=new Set([...priority,...Object.keys(D.stress),...ambiguous,...D.dictionary.entries.filter((e:any)=>e.language==='fil-PH').flatMap((e:any)=>e.forms.map((s:string)=>removeMarks(s).toLowerCase()))]);
const targets=Object.fromEntries(D.target.entries.map((e:any)=>[e.word,e]));
const overrides=new Map(D.overrides.entries.flatMap((e:any)=>e.forms.map((f:string)=>[e.language+':'+f.normalize('NFC').toLowerCase(),e])));
const wordPattern=/(?<![\p{L}\p{N}_])\p{L}+(?:[-'’]\p{L}+)*(?![\p{L}\p{N}_])/gu;
function english(text:string):string[]{
 const groups:string[]=[];let current='';
 for(const line of Native.phonemes(text).split('\n').filter(Boolean)){
  const [rawP,rawT,end]=line.split('\t');const p=rawP!,t=rawT!;current+=p.replace(/\([^)]+\)/g,'')+t+([',',':',';'].includes(t)?' ':'');
  if(end==='1'){groups.push(current.normalize('NFD'));current='';}
 }
 if(current)groups.push(current.normalize('NFD'));return groups;
}
function englishWithOverrides(text:string):string {
 // Same longest-first dictionary forms and punctuation assembly as frozen Python.
 const forms=D.dictionary.entries.filter((e:any)=>e.language==='en-PH').flatMap((e:any)=>e.forms.map((f:string)=>({form:f,e}))).sort((a:any,b:any)=>b.form.length-a.form.length||a.form.localeCompare(b.form));
 const matches:any[]=[];const lower=text.toLowerCase();
 for(let i=0;i<text.length;){const hit=forms.find((f:any)=>lower.startsWith(f.form.toLowerCase(),i)&&!/[\p{L}\p{N}_]/u.test(text[i-1]!||'')&&!/[\p{L}\p{N}_]/u.test(text[i+f.form.length]!||''));if(hit&& !/^['’]s(?:$|[^\p{L}\p{N}_])/iu.test(text.slice(i+hit.form.length))){matches.push({start:i,end:i+hit.form.length,phones:hit.e.phonemes});i+=hit.form.length;}else i++;}
 if(!matches.length)return english(text).join(' ');
 const groups:string[]=[];let cur='';
 const flush=()=>{cur=cur.trimEnd();if(cur)groups.push(cur);cur='';};
 function separator(c:string){if(/\s/u.test(c)){if(cur&&!cur.endsWith(' '))cur+=' ';return;}cur=cur.trimEnd();if('.!?'.includes(c)){if(cur){cur+=c;flush();}else if(groups.length&&/[.!?]$/.test(groups[groups.length-1]!))groups[groups.length-1]!+=c;else throw Error('Terminal without speech');}else{if(!cur)throw Error('Clause without speech');cur+=c;}}
 function ordinary(s:string){let i=0;while(i<s.length&&(/[\s,:;.!?]/u.test(s[i]!))){if(s[i]! ==='.'&&/\d/.test(s[i+1]||''))break;separator(s[i++]!);}const body=s.slice(i);if(!body)return;if(!/[\p{L}\p{N}]/u.test(body))throw Error('Unsupported separator');const g=english(body);for(let j=0;j<g.length;j++){if(j)flush();cur+=g[j]!;if(/[.!?]$/.test(cur))flush();}if(/\s$/.test(s))separator(' ');}
 let cursor=0;for(const m of matches){if(text[m.end]! ==='.'&&/^(mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|e\.g|i\.e)$/i.test(text.slice(m.start,m.end)))throw Error('Ambiguous override period');ordinary(text.slice(cursor,m.start));cur+=m.phones;cursor=m.end;}ordinary(text.slice(cursor));flush();return groups.join(' ');
}
function filipinoWord(word:string):string{
 let plain='',stress:number|null=null,glottal=false,v=-1;
 for(const c of word.normalize('NFD')){if(vowels.includes(c))v++;if(/[\u0300\u0301\u0302]/.test(c)){if(v<0)throw Error('Stress without vowel');if(c!=='\u0300'){if(stress!==null)throw Error('Multiple stress');stress=v;}if(c!=='\u0301')glottal=true;}else plain+=c;}
 plain=plain.normalize('NFC');const key=removeMarks(word).toLowerCase();let forceTagalog=stress!==null||!!targets[key];
 const override:any=overrides.get('tagalog:'+key);if(override)return override.phonemes;
 const entry=D.dictionary.entries.find((e:any)=>e.language==='fil-PH'&&e.forms.some((f:string)=>f.toLowerCase()===word.toLowerCase()));if(entry)return entry.phonemes;
 if(!forceTagalog&&((borrowings.has(key)&&!priority.has(key))||(membership.has(key)&&!filipinoPriority.has(key))||(/^[\x00-\x7f]+$/.test(word)&&word===word.toUpperCase()&&/[A-Z]/.test(word)&&word.length>1&&!functionWords.has(key))))return english(removeMarks(word)).join(' ');
 plain=plain.toLowerCase().replace(/’/g,"'");if(key==='ng')return 'naŋ';if(key==='mga')return 'maŋˈa';
 let explicit=stress!==null;if(stress===null&&targets[key]){stress=targets[key].orthographic_vowel_index;explicit=true;}if(stress===null&&key in D.stress){stress=D.stress[key];explicit=true;}
 const phones:string[]=[],pos:Record<number,number>={};v=-1;
 for(let i=0;i<plain.length;){const c=plain[i]!,pair=plain.slice(i,i+2);if(pair==='qu'){phones.push('k');v++;i+=2;continue;}
 const pairs:any={ng:'ŋ',ny:'ɲ',ch:'tʃ',sh:'ʃ',ts:'ts',dy:'dj'};if(pairs[pair]){phones.push(...pairs[pair]);i+=2;continue;}
 if('aeiou'.includes(c)){v++;pos[v]=phones.length;phones.push(c);}else if("-'’".includes(c)){}else if(c==='c')phones.push('ei'.includes(plain[i+1]||'~')?'s':'k');else if(({g:'ɡ',r:'ɾ',ñ:'ɲ',y:'j',x:'ks',j:'dʒ'} as any)[c])phones.push(...({g:'ɡ',r:'ɾ',ñ:'ɲ',y:'j',x:'ks',j:'dʒ'} as any)[c]);else if('bdfhklmnpqstvwz'.includes(c))phones.push(c==='q'?'k':c);else throw Error('Unsupported Filipino grapheme '+c);i++;}
 // v0.5 integration repair: recovered Joaquin index 2 names the third SPOKEN
 // vowel; qu has a silent orthographic u. Scope only this known invalid entry.
 if(key==='joaquin' && stress===2 && !(stress in pos) && 3 in pos)stress=3;
 const nuclei=Object.keys(pos).map(Number);if(!nuclei.length)throw Error('No Filipino vowel nucleus: '+word);if(stress===null)stress=nuclei[Math.max(0,nuclei.length-2)]!;if(stress===null || !(stress in pos))throw Error('Stress on nonexistent vowel: '+word);
 if(!functionWords.has(key)||explicit)phones.splice(pos[stress]!,0,'ˈ');if(glottal)phones.push('ʔ');return phones.join('');
}
function filipino(text:string,hints:any[]=[]):string {
 const words=[...text.matchAll(wordPattern)],phrases=D.overrides.english_borrowing_phrases.map((p:string)=>p.toLowerCase().split(/\s+/)).sort((a:any,b:any)=>b.length-a.length||a.join(' ').localeCompare(b.join(' ')));
 const boundHints=new Map<number,any>();let previousEnd=0;for(const h of hints){const start=[...text].slice(0,h.start).join('').length,end=[...text].slice(0,h.end).join('').length;if(!Number.isInteger(h.start)||!Number.isInteger(h.end)||h.start<previousEnd||h.end<=h.start||h.end>[...text].length||!h.source||!h.status||!h.phonemes||/[\s,:;.!?]/.test(h.phonemes)||!words.some(w=>w.index===start)||!words.some(w=>w.index!+w[0].length===end))throw Error('Invalid bound pronunciation override');ids(h.phonemes);boundHints.set(start,{...h,start,end});previousEnd=h.end;}
 const punct:any={'—':',','–':',','…':'.','(':',',')':','};
 const sep=(s:string)=>[...s].map(c=>/\s/u.test(c)?' ':',.!?:;'.includes(c)?c:punct[c]||('"“”‘’'.includes(c)?'':(()=>{throw Error('Unsupported separator '+c)})())).join('');
 let out='',cursor=0;
 for(let i=0;i<words.length;){const w=words[i]!;out+=sep(text.slice(cursor,w.index));const hint=boundHints.get(w.index!);if(hint){out+=hint.phonemes;cursor=hint.end;while(i<words.length&&words[i]!.index!<cursor)i++;continue;}const phrase=phrases.find((p:string[])=>words.length-i>=p.length&&p.every((s,j)=>removeMarks(words[i+j]![0]).toLowerCase()===s)&&p.slice(1).every((_:string,j:number)=>/^\s+$/.test(text.slice(words[i+j]!.index!+words[i+j]![0].length,words[i+j+1]!.index))));const size=phrase?.length||1,last=words[i+size-1]!;cursor=last.index!+last[0].length;out+=phrase?english(removeMarks(text.slice(w.index,cursor))).join(' '):filipinoWord(w[0]);i+=size;}
 out+=sep(text.slice(cursor));return out.replace(/ +/g,' ').trim();
}
export function phones(text:string,lang:string,hints:any[]=[]):string {
 if(!text.trim()||/[\d\[\]<>|\p{C}]/u.test(text))throw Error('Use spoken-out ordinary text; unsupported digits, controls or markup');
 const n=text.normalize('NFC');if(hints.length&&(n!==text||lang!=='tagalog'))throw Error('Explicit hints require exact NFC Filipino text');return (lang==='english'?englishWithOverrides(n):filipino(n,hints)).normalize('NFD');
}
export function ids(p:string):number[]{const m=D.map.phoneme_id_map;const out=[...m['^'],...m['_']];for(const c of p.normalize('NFD')){if(!m[c]||'_^$'.includes(c))throw Error('Unsupported/reserved phoneme '+c);out.push(...m[c],...m['_']);}return [...out,...m['$']];}
export function normalizeFilipinoInput(text:string,options:any={}):string {
 // Preserve all heard plain-text inputs exactly, including bound pronunciation spans.
 if(!/[0-9%°]/.test(text)) return text;
 if(options.pronunciationOverrides?.length) throw Error('Numeric normalization cannot move bound pronunciation spans');
 const expanded=text.replace(/(\d(?:[.,]\d+)?)\s*(cm|mm|km|m|kg|mg|g)\b/g,(_,n,u)=>n+' '+({cm:'sentimetro',mm:'milimetro',km:'kilometro',m:'metro',kg:'kilogramo',mg:'miligramo',g:'gramo'} as any)[u]);
 return normalizeForSpeech(expanded,'tagalog');
}
export function prepare(text:string,model:string,options:any={}):{model:any;language:string;sampleRate:number;parts:{text:string;pauseAfterMs:number;ids:number[]}[]} {
 const lang=model.startsWith('english')?'english':'tagalog';const rc=D.models[model].piper;
 // Frozen Filipino candidate is whole-passage, without English normalization/chunking.
 const parts=model==='filipino'?[{text:normalizeFilipinoInput(text,options),pauseAfterMs:0}]:speechChunks(normalizeForSpeech(text,lang as any));
 const policy=model==='english-rc'?coalesceShortFragments(parts):parts;
 return {model,language:lang,sampleRate:D.models[model].sampleRate,parts:policy.map(p=>({...p,ids:rc?ids(phones(p.text,lang,options.pronunciationOverrides||[])):encodeR0(p.text,D[model].vocab)}))};
}
(globalThis as any).Voice={prepare,phones,ids};
