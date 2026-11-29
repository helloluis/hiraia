import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const dir=mkdtempSync(path.join(tmpdir(),'hiraia-picker-'));
process.on('exit',()=>rmSync(dir,{recursive:true,force:true}));
const mocks={
 svg:`import React from 'react'; const el=tag=>({accessible,importantForAccessibility,...p})=>React.createElement(tag,p,p.children);export default el('svg');export const Circle=el('circle'),Path=el('path');`,
 native:`import React from 'react'; const el=(tag)=>(p)=>React.createElement(tag,{'data-color':Object.assign({},...[p.style].flat().filter(Boolean)).color,...(p.accessibilityLabel?{'aria-label':p.accessibilityLabel}:{}),...(tag==='button'?{'data-height':Object.assign({},...[p.style].flat().filter(Boolean)).minHeight}:{} )},p.children); export const View=el('div'), ScrollView=el('section'), SafeAreaView=el('main'), KeyboardAvoidingView=el('div'), Text=el('span'), Pressable=el('button'), ActivityIndicator=el('i'), Image=el('img'); export const TextInput=p=>React.createElement('input',{'aria-label':p.accessibilityLabel}); export const Modal=p=>p.visible?React.createElement('dialog',null,p.children):null; export const Platform={OS:'android'}, Keyboard={dismiss(){}}, AccessibilityInfo={}, AppState={currentState:'active'}, Animated={Value:class{constructor(v){}},Text:el('span'),View:el('div')}, useWindowDimensions=()=>({fontScale:1}), BackHandler={addEventListener(){return {remove(){}}}}, StyleSheet={create:x=>x,absoluteFillObject:{}};`,
 profiles:`export const useProfiles=()=>globalThis.pickerState; export const cleanFirstName=s=>s.trim(); export const selectFirstProfile=async()=>{}; export const selectProfile=async()=>{}; export const cancelProfileChoice=()=>{};`,
 engine:`export const useEngineStore=fn=>fn({language:globalThis.pickerLanguage||'tagalog'});`,
 theme:`export const card={board:'#18382e',stock:'#f5e9cf',ink:'#18382e',peach:'#e8b58e',gold:'#dda529',olive:'#546345',sage:'#8C9E6E'}; export const fonts={cardBody:'body',cardBodyBold:'bold'};`,
 graphics:`import React from 'react'; export const SlideCard=p=>p.children; export const Wordmark=()=>React.createElement('span',null,'hiraia'); export const CardPrint=()=>null; export const IndexBand=p=>React.createElement('span',null,p.label); export const cardFrame={content:{},stampImage:{}};`,
 expo:`export const reloadAppAsync=async()=>{};`, telemetry:`export const drainTelemetryWrites=async()=>{};`, image:`export default null;`
};
for(const [key,value] of Object.entries(mocks))writeFileSync(path.join(dir,key+'.mjs'),value);
const outfile=path.join(dir,'picker.cjs');
await build({entryPoints:[path.resolve(import.meta.dirname,'../src/profiles/ProfilePicker.tsx')],outfile,bundle:true,platform:'node',format:'cjs',jsx:'automatic',external:['react','react/jsx-runtime'],plugins:[{name:'native-render-fixture',setup(b){b.onResolve({filter:/.*/},args=>{let key;
 if(args.path==='react-native-svg')key='svg';else if(['react-native','react-native-safe-area-context'].includes(args.path))key='native';
 else if(args.path.endsWith('/store/engineStore'))key='engine';else if(args.path==='./index')key='profiles';else if(args.path.endsWith('/theme'))key='theme';else if(/Wordmark|SlideCard|CardFrame/.test(args.path))key='graphics';else if(args.path==='expo')key='expo';else if(args.path.endsWith('/telemetry'))key='telemetry';else if(args.path.endsWith('.png'))key='image';
 return key?{path:path.join(dir,key+'.mjs')}:null;
});}}]});
// Resolve React from this workspace for the temporary CJS module.
const source=createRequire(import.meta.url); const Module=source('node:module');
const prior=process.env.NODE_PATH;process.env.NODE_PATH=path.dirname(path.dirname(source.resolve('react/package.json')));Module._initPaths();
const {ProfilePicker}=source(outfile);
for(const requiresChoice of [true,false]) for(const names of [[],['Ana'],['Ana','Ben'],['Ana','Ana']])test(`${requiresChoice?'cold':'optional'} selector renders branded greeting, static prompt, names and New User (${names.join(',')||'Guest'})`,()=>{
 globalThis.pickerState={profiles:names.map((name,i)=>({id:'profile'+i,name})),hasChoice:!requiresChoice||names.length>0,requiresChoice};
 const html=renderToStaticMarkup(React.createElement(ProfilePicker,{onCancel(){},async onFirstChoice(){}}));
 const text=[...html.matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map(x=>x[1]);assert.deepEqual(text,['hiraia','Kumusta','Piliin ang pangalan mo para magpatuloy.',...names,'Guest','+ New User']);
 assert.doesNotMatch(html,/<input|WELCOME|Who’s|Continue as|New student|optional|activity|progress|Cancel/);
 const heights=[...html.matchAll(/data-height="(\d+)"/g)].map(x=>Number(x[1]));assert.ok(heights.every(x=>x>=44));assert.equal(heights.filter(x=>x>=64).length,names.length+1);
 assert.match(html,/aria-label="New User"/);
 assert.match(html,/<span data-color="#8C9E6E">Kumusta<\/span>/);
 assert.equal((html.match(/stroke="#8C9E6E"/g)||[]).length,2);assert.equal((html.match(/fill="#8C9E6E"/g)||[]).length,2);
 assert.doesNotMatch(html,/😀|🙂|☺|Hola|Bonjour|こんにちは|#FFF/i);
 if(requiresChoice)assert.doesNotMatch(html,/<dialog/);else assert.match(html,/<dialog/);
});

test('English prompt uses existing UI language without translating profile names',()=>{
 globalThis.pickerLanguage='english';globalThis.pickerState={profiles:[{id:'a',name:'Ligaya'}],hasChoice:true,requiresChoice:true};
 const html=renderToStaticMarkup(React.createElement(ProfilePicker,{onCancel(){},async onFirstChoice(){}}));
 assert.match(html,/Hello/);assert.match(html,/Pick your name to continue\./);assert.match(html,/Ligaya/);assert.doesNotMatch(html,/Piliin/);
});
