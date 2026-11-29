import {Link} from 'expo-router';
import {useEffect,useState,useSyncExternalStore} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import type {Language} from '@hiraia/shared';
import {chooseRollback,loadVoiceChoice,modelFor,subscribeVoiceChoice,downloadSnapshot,inspectDownloads,provisionModel,pauseDownload,type Model} from './runtime';
import manifest from './download-manifest.json';
import {stop} from '../player';
import {BUNDLED_V05} from './runtime';
export function VoiceChoice({language}:{language:Language}) {
 const model=useSyncExternalStore(subscribeVoiceChoice,()=>modelFor(language));
 const downloads=useSyncExternalStore(subscribeVoiceChoice,downloadSnapshot);
 const [error,setError]=useState('');
 useEffect(()=>{if(BUNDLED_V05)return;void Promise.all([loadVoiceChoice(language),inspectDownloads()]).catch(e=>setError(String(e)));const sub=AppState.addEventListener('change',s=>{if(s!=='active')pauseDownload();else void inspectDownloads();});return()=>sub.remove();},[language]);
 if(BUNDLED_V05)return null;
 const models:Model[]=language==='english'?['english-rc','english-r0']:['filipino','filipino-r0'];
 const transferring=Object.values(downloads).some(s=>['downloading','verifying'].includes(s.phase));
 return <View style={{gap:10,marginVertical:12}}><Text style={{fontSize:18}}>Voice downloads · {language==='english'?'English':'Filipino'}</Text>
 <Text>Download a voice once to read aloud offline. Lesson text works without a voice download. R0 is an optional rollback download. Other AI and image downloads start paused in this RC; enable them in Settings if needed.</Text>
 {models.map(id=>{const state=downloads[id];const ready=state?.phase==='ready';const busy=['downloading','verifying'].includes(state?.phase??'');const label=id.endsWith('r0')?'Shipped R0 fallback':'Accepted v0.5 voice';return <View key={id} style={{gap:6,padding:10,borderWidth:1,borderRadius:8}}>
 <Text>{label} · {(manifest[id].bytes/1e6).toFixed(2)} MB{model===id?' · selected':''}</Text>
 <Text accessibilityLiveRegion="polite">{ready?'Ready offline':state?.phase??'Checking'}{state&&state.bytes>0&&!ready?` · ${(100*state.bytes/state.total).toFixed(0)}%`:''}</Text>
 {!!state?.error&&<Text accessibilityRole="alert">{state.error}</Text>}
 <Pressable accessibilityRole="button" disabled={transferring&&!busy} onPress={()=>{
  setError('');if(busy){pauseDownload();return;}stop();
  void (async()=>{if(!ready)await provisionModel(id);await chooseRollback(language,id.endsWith('r0'));})().catch(e=>setError(String(e)));
 }} style={{padding:12,backgroundColor:'#eee',opacity:transferring&&!busy?0.5:1}}><Text>{busy?'Pause download':ready?`Use ${label}`:state?.bytes?`Resume ${label}`:`Download ${label}`}</Text></Pressable>
 </View>})}
 {!!error&&<Text accessibilityRole="alert">{error}</Text>}
 <Link href="/voice-rc-check">Release-candidate checks</Link></View>;
}
