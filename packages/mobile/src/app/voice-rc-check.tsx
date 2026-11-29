import {useState} from 'react';
import {ScrollView,Text,Pressable,Share} from 'react-native';
import Constants from 'expo-constants';
import {Directory,File,Paths} from 'expo-file-system';
import {Link} from 'expo-router';
import {BUNDLED_V05,V05_RC,initialize,prepareVoice,chooseRollback,modelFor,synthesizePrepared,closeVoice,voiceMemory} from '../voice/v05/runtime';
import {prepare} from '../voice/v05/frontend';
import {provisionModel,pauseDownload,inspectDownloads,downloadSnapshot,type Model} from '../voice/v05/runtime';
import {VoiceChoice} from '../voice/v05/VoiceChoice';
import cases from '../voice/v05/cases.json';
import {encodeWav} from '../voice/wav';
import {getAllSettings} from '../db/repo';
import {speak,stop} from '../voice/player';
import {cardSpeechInput} from '../voice/v05/cardInput';
import {voiceEvents} from '../voice/v05/diagnostics';
import cardFixture from '../voice/v05/card-failure-cases.json';
import {contextualFrontendChecks} from '../voice/v05/contextChecks';
import contextGoldens from '../voice/v05/context-goldens.json';

export default function VoiceRCCheck() {
 const [status,setStatus]=useState('Ready'),[busy,setBusy]=useState(false);
 if(!V05_RC || BUNDLED_V05)return <Text>Release-candidate checks unavailable.</Text>;
 async function exportDiagnostics() {
  const report={schema:'hiraia-rc-voice-log/v1',version:Constants.expoConfig?.version,
   versionCode:Constants.expoConfig?.android?.versionCode,generatedAt:new Date().toISOString(),
   memory:await voiceMemory(),models:downloadSnapshot(),events:voiceEvents(),
   note:'Local bounded diagnostics; no card text, student names, recordings or automatic upload.'};
  await Share.share({title:'Hiraia voice diagnostic log',message:JSON.stringify(report,null,2)});
 }
 async function runCardSequence() {
  setBusy(true);
  const dir=new Directory(Paths.document,'v05-card-checks');dir.create({idempotent:true,intermediates:true});
  const results:any={scope:'FULL_NATIVE_CARD_PLAYER',physicalDevice:'UNVERIFIED',
    sequenceNote:cardFixture.sequenceNote,checks:[],settingsBefore:await getAllSettings()};
  const save=()=>new File(dir,'results.json').write(JSON.stringify(results,null,2));
  const saved={english:modelFor('english').endsWith('r0'),tagalog:modelFor('tagalog').endsWith('r0')};
  try {
   await initialize(); await chooseRollback('tagalog',false);await chooseRollback('english',false);
   try {prepare(cardFixture.target.tl,'filipino');throw Error('Expected frozen raw-input rejection');}
   catch(e){results.rawRc3InputError=String(e);if(!String(e).includes('unsupported digits, controls or markup'))throw e;}
   const target=cardFixture.target;
   const controls=[...cardFixture.preceding.map(c=>({id:c.id,text:c.tl,language:'tagalog' as const,r0:false})),
    {id:target.id,text:target.tl,language:'tagalog' as const,r0:false},
    {id:'target-repeat-warm',text:target.tl,language:'tagalog' as const,r0:false},
    {id:'title-only',text:target.title_tl,language:'tagalog' as const,r0:false},
    {id:'title-and-body-control',text:target.title_tl+'. '+target.tl,language:'tagalog' as const,r0:false},
    {id:'short-untitled',text:'Ang halaman ay nasa paso.',language:'tagalog' as const,r0:false},
    {id:'long-paragraphs',text:[target.tl,target.tl,target.tl].join('\n\n'),language:'tagalog' as const,r0:false},
    {id:'english-body',text:target.en,language:'english' as const,r0:false},
    {id:'filipino-r0-body',text:target.tl,language:'tagalog' as const,r0:true},
    {id:'english-r0-body',text:target.en,language:'english' as const,r0:true},
    {id:'filipino-switch-back',text:target.tl,language:'tagalog' as const,r0:false}];
   for(const c of controls) {
    await chooseRollback(c.language,c.r0);const start=Date.now();const memoryBefore=await voiceMemory();
    let starts=0;setStatus('Card playback '+c.id);save();
    const p=await prepareVoice(cardSpeechInput(c.text),c.language);
    await speak(c.text,c.language,()=>{starts++;});
    results.checks.push({id:c.id,model:p.model,parts:p.parts.length,tokens:p.parts.reduce((n,x)=>n+x.ids.length,0),
      ms:Date.now()-start,starts,pass:starts===1,memoryBefore,memoryAfter:await voiceMemory(),events:voiceEvents()});
    if(starts!==1)throw Error('Card never started '+c.id);save();
   }
   // Supersede during preparation/inference; old result must not start audio.
   let cancelledStarts=0,newStarts=0;
   const first=speak(target.tl,'tagalog',()=>{cancelledStarts++;});
   await new Promise(resolve=>setTimeout(resolve,50));stop();
   await speak(target.tl,'tagalog',()=>{newStarts++;});await first;
   results.concurrency={cancelledStarts,newStarts,pass:cancelledStarts===0&&newStarts===1};
   if(!results.concurrency.pass)throw Error('Superseded utterance played');
   results.status='PASS';
  }catch(e){results.status='FAIL';results.error=String(e);results.events=voiceEvents();}
  finally {stop();await chooseRollback('english',saved.english);await chooseRollback('tagalog',saved.tagalog);
   results.settingsAfter=await getAllSettings();save();setStatus(results.status+' — v05-card-checks/results.json');setBusy(false);}
 }
 async function runContextChecks() {
  setBusy(true);const dir=new Directory(Paths.document,'v05-context-checks');dir.create({idempotent:true,intermediates:true});
  const saved={english:modelFor('english').endsWith('r0'),tagalog:modelFor('tagalog').endsWith('r0')};
  const results:any={scope:'FULL_HIRAIA_RC5_CONTEXT',humanAcceptedHostWav:'f6dc6441ec3b576cac19284985fabc39f40e41d27f1eb72927f962f6f53b21f2',physicalDevice:'UNVERIFIED',frontend:[],playback:[],settingsBefore:await getAllSettings()};
  const save=()=>new File(dir,'results.json').write(JSON.stringify(results,null,2));
  try {
   await initialize();results.context=contextualFrontendChecks();if(results.context.status!=='PASS')throw Error('Context phone/token parity failed');
   for(const c of cases){const p=prepare(c.text,c.language==='english'?'english-rc':'filipino',c);const pass=JSON.stringify(p.parts)===JSON.stringify(c.expected);results.frontend.push({id:c.id,pass});if(!pass)throw Error('Frontend mismatch '+c.id);}
   const wet=contextGoldens[0]!,read=contextGoldens[2]!;
   const items=[{id:'wet-annotated',cardId:wet.cardId,text:wet.text,language:'tagalog' as const,r0:false,applied:1},
    {id:'read-control',cardId:read.cardId,text:read.text,language:'tagalog' as const,r0:false,applied:0},
    {id:'unknown-card',cardId:'unknown',text:wet.text,language:'tagalog' as const,r0:false,applied:0},
    {id:'edited-text-trim-control',cardId:wet.cardId,text:wet.text+' ',language:'tagalog' as const,r0:false,applied:0},
    {id:'rc4-paragraph',cardId:cardFixture.target.id,text:cardFixture.target.tl,language:'tagalog' as const,r0:false,applied:0},
    {id:'english-switch',cardId:wet.cardId,text:'Now, the water evaporates.',language:'english' as const,r0:false,applied:0},
    {id:'filipino-r0',cardId:wet.cardId,text:wet.text,language:'tagalog' as const,r0:true,applied:0},
    {id:'english-r0',cardId:wet.cardId,text:'The paper bridge holds the coins.',language:'english' as const,r0:true,applied:0},
    {id:'wet-switch-back',cardId:wet.cardId,text:wet.text,language:'tagalog' as const,r0:false,applied:1}];
   for(const c of items){
    await chooseRollback(c.language,c.r0);const cardContext={cardId:c.cardId,field:'body' as const,originalText:c.text};
    const text=c.text.trim(),p=await prepareVoice(cardSpeechInput(text),c.language,{cardContext});
    const e=voiceEvents().filter(e=>e.event==='reviewed_card_pronunciation').slice(-1)[0];if(e?.detail.applied!==c.applied)throw Error('Annotation scope mismatch '+c.id);
    if(c.language==='tagalog'&&!c.r0&&c.text.trim()===wet.text){const golden=contextGoldens[c.applied?1:0]!;if(JSON.stringify(p.parts.map(x=>x.ids))!==JSON.stringify(golden.parts.map(x=>x.ids)))throw Error('Runtime token parity mismatch '+c.id);}
    setStatus('Context playback '+c.id);save();const t=Date.now(),memoryBefore=await voiceMemory();let starts=0;
    await speak(text,c.language,()=>{starts++;},cardContext);if(starts!==1)throw Error('Playback never started '+c.id);
    const wavs:string[]=[];for(const entry of new Directory(Paths.cache,'speech').list())if(entry instanceof File&&entry.name.endsWith('.wav')){const name=c.id+'-'+entry.name;entry.copy(new File(dir,name));wavs.push(name);}
    results.playback.push({id:c.id,model:p.model,parts:p.parts,annotationApplied:c.applied,starts,ms:Date.now()-t,memoryBefore,memoryAfter:await voiceMemory(),wavs,events:voiceEvents(),pass:true});save();
   }
   results.status='PASS';
  }catch(e){results.status='FAIL';results.error=String(e);results.events=voiceEvents();}
  finally {stop();await chooseRollback('english',saved.english);await chooseRollback('tagalog',saved.tagalog);results.settingsAfter=await getAllSettings();save();setStatus(results.status+' — v05-context-checks/results.json');setBusy(false);}
 }
 async function downloadCheck(model?:Model) {
  const dir=new Directory(Paths.document,'v05-provision-checks');dir.create({idempotent:true,intermediates:true});
  const save=()=>new File(dir,'downloads.json').write(JSON.stringify(downloadSnapshot(),null,2));
  let timer:ReturnType<typeof setInterval>|undefined;
  try {await inspectDownloads();save();if(model){timer=setInterval(save,500);await provisionModel(model);}await inspectDownloads();save();setStatus('Voice download state saved');}
  catch(e){save();setStatus(String(e));}finally {if(timer)clearInterval(timer);}
 }
 async function run(mode:'full'|'integration'='full') {
  setBusy(true);let results:any={scope:'FULL_APP_RC_NATIVE',mode,physicalDevice:'UNVERIFIED',frontend:[],synthesis:[]};
  const dir=new Directory(Paths.document,'v05-checks');dir.create({idempotent:true,intermediates:true});
  const save=()=>new File(dir,'results.json').write(JSON.stringify(results,null,2));
  try {
   results.settingsBefore=await getAllSettings();const t=Date.now();await initialize();results.initMs=Date.now()-t;
   for(const c of cases) {
    const model=c.language==='english'?'english-rc':'filipino';const p=prepare(c.text,model,c);
    const pass=JSON.stringify(p.parts)===JSON.stringify(c.expected);
    results.frontend.push({id:c.id,pass});if(!pass)throw Error('Frontend mismatch '+c.id);
   }
   save();setStatus('62 frontend checks passed. Synthesizing…');
   for(const language of ['english','tagalog'] as const) {
    const prior=modelFor(language).endsWith('r0');
    try {await chooseRollback(language,true);const p=await prepareVoice(language==='english'?'The paper bridge holds the coins.':'Ang halaman ay nasa paso.',language);const y=await synthesizePrepared(p.parts[0]!,p.model);results.synthesis.push({id:language+'-rollback',model:p.model,samples:y.length,rate:p.sampleRate,pass:y.length>0});}
    finally {await chooseRollback(language,prior);}
   }
   const selected=cases.filter(c=>mode==='integration' ? ['en-evaporation-boundary','mx1-fresh-en-long-tutoring','R06','R18'].includes(c.id) : c.language==='english'||['R01','R06','R07','R08','R09','R10','R18','R40'].includes(c.id));
   for(const c of selected) {
    const model=c.language==='english'?'english-rc':'filipino';const p=prepare(c.text,model,c);const start=Date.now();let samples=0,peak=0;
    for(let i=0;i<p.parts.length;i++) {
     const y=await synthesizePrepared(p.parts[i]!,model);samples+=y.length;
     for(const x of y)peak=Math.max(peak,Math.abs(x));
     new File(dir,`${c.id}-${i}.wav`).write(encodeWav(y,p.sampleRate,i<p.parts.length-1?p.parts[i]!.pauseAfterMs:0));
    }
    const ms=Date.now()-start;results.synthesis.push({id:c.id,model,ms,samples,rate:p.sampleRate,rtf:ms/1000/(samples/p.sampleRate),peak,pass:samples>0&&peak>0&&Number.isFinite(peak),memory:await voiceMemory()});save();setStatus('Synthesized '+c.id);
   }
   results.settingsAfter=await getAllSettings();results.status='PASS';save();setStatus('PASS — saved to v05-checks/results.json');
  }catch(e){results.status='FAIL';results.error=String(e);save();setStatus(String(e));}
  finally {setBusy(false);}
 }
 return <ScrollView contentContainerStyle={{padding:24,gap:20}}><Link href="/">Back to Hiraia</Link><Text style={{fontSize:24}}>Hiraia v0.5 RC checks</Text><Text selectable>{status}</Text>
 <Pressable disabled={busy} onPress={()=>void runContextChecks()} style={{padding:20,backgroundColor:'#ddd'}}><Text>Run scoped context checks</Text></Pressable>
 <Pressable disabled={busy} onPress={()=>void runCardSequence()} style={{padding:20,backgroundColor:'#ddd'}}><Text>Run exact card and sequence checks</Text></Pressable>
 <Pressable onPress={()=>void exportDiagnostics()} style={{padding:20,backgroundColor:'#ddd'}}><Text>Share voice diagnostic log</Text></Pressable>
 <Pressable disabled={busy} onPress={()=>void run()} style={{padding:20,backgroundColor:'#ddd'}}><Text>Run full app voice checks</Text></Pressable>
 <Pressable disabled={busy} onPress={()=>void run('integration')} style={{padding:20,backgroundColor:'#ddd'}}><Text>Run focused integration checks</Text></Pressable>
 <Pressable onPress={()=>void speak('Now, the water evaporates.','english')}><Text>Play English “Now” through card player</Text></Pressable>
 <Pressable onPress={()=>void speak('May 17 lapis sa kahon.','tagalog')}><Text>Play Filipino number through card player</Text></Pressable>
 <Pressable onPress={()=>{stop();void closeVoice().then(()=>setStatus('Sessions closed; next synthesis checks model integrity.'));}}><Text>Close voice sessions</Text></Pressable>
 <Pressable onPress={()=>void downloadCheck()}><Text>Inspect voice downloads</Text></Pressable>
 {(['english-rc','filipino','english-r0','filipino-r0'] as Model[]).map(model=><Pressable key={model} onPress={()=>void downloadCheck(model)} style={{padding:12,backgroundColor:'#eee'}}><Text>{'Provision '+model}</Text></Pressable>)}
 <Pressable onPress={()=>pauseDownload()}><Text>Pause voice download</Text></Pressable>
 <VoiceChoice language="english"/><VoiceChoice language="tagalog"/>
 </ScrollView>;
}
