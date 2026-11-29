'use strict';
// Source-only runtime build. Uses existing locked web devDependencies; it installs
// nothing and adds no desktop/root package dependency or lockfile entry.
const fs=require('node:fs/promises');
const path=require('node:path');
const {createRequire}=require('node:module');
const root=path.resolve(__dirname,'../../..'),web=path.join(root,'packages/tala-web');
const dependencyWeb=require('./checkin.cjs').fixturePaths().web;
const webRequire=createRequire(path.join(dependencyWeb,'package.json'));
const tsxRequire=createRequire(webRequire.resolve('tsx/package.json'));
const esbuild=tsxRequire('esbuild'),postcss=webRequire('postcss'),tailwind=webRequire('tailwindcss');
const android=process.argv[2]==='android';
if(process.argv[2]&&!android)throw new Error('Expected android or no target');
const out=android?path.join(root,'packages/tala-mobile/modules/tala-offline/android/src/main/assets/tala-offline'):path.join(__dirname,'../src/offline/generated');
const sourceCore=path.join(root,'packages/tala-core');
// Dependencies may be installed in the same-commit byte-verified fixture. Every
// application entry/import is still resolved against the full reviewed checkout.
const coreExports=require(path.join(sourceCore,'package.json')).exports;
const sourceAliases=Object.fromEntries(Object.entries(coreExports).map(([k,v])=>['@hiraia/tala-core'+(k==='.'?'':k.slice(1)),path.resolve(sourceCore,v)]));
const options={nodePaths:[path.join(dependencyWeb,'node_modules'),path.resolve(dependencyWeb,'../../node_modules')],alias:sourceAliases};
// Shared UI files export both reader primitives and online links/navigation.
// Their unused Next CommonJS imports otherwise run at module evaluation and
// expect Next's process.env substitutions. Only these unused imports may be
// elided; any reachable Next implementation is rejected below, not polyfilled.
const readerOnly={name:'reader-only-next-imports',setup(build){
  build.onResolve({filter:/^next\/(link|navigation)$/},args=>({path:webRequire.resolve(args.path),sideEffects:false}));
}};
async function main(){
  if(!android)require('./prepare-shared.cjs').prepareShared();
  await fs.mkdir(out,{recursive:true});
  const reader=await esbuild.build({...options,plugins:[readerOnly],metafile:true,entryPoints:[android?path.join(root,'packages/tala-mobile/src/features/offline/entry.tsx'):path.join(__dirname,'../src/offline/entry.tsx')],outfile:path.join(out,'app.js'),bundle:true,platform:'browser',format:'iife',target:'chrome134',jsx:'automatic',minify:true,
    tsconfig:path.join(web,'tsconfig.json'),define:{'process.env.NODE_ENV':'"production"'}});
  const next=Object.values(reader.metafile.outputs).flatMap(output=>Object.entries(output.inputs).filter(([name,value])=>/\/node_modules\/next\//.test('/'+name.replaceAll('\\','/'))&&value.bytesInOutput>0));
  if(next.length)throw new Error('Standalone reader must not include the Next runtime: '+next.map(([name])=>name).join(', '));
  await esbuild.build({...options,stdin:{contents:"export { OfflinePack } from './packages/tala-core/src/contracts/offline'; export { PackIndex, PackDetail } from './packages/tala-core/src/contracts/packs';",resolveDir:root,sourcefile:'offline-contracts.ts'},outfile:path.join(out,'contracts.cjs'),bundle:true,platform:'node',format:'cjs',target:'node22',minify:true});
  const configBuild=await esbuild.build({...options,entryPoints:[path.join(web,'tailwind.config.ts')],bundle:true,platform:'node',format:'cjs',write:false});
  const configModule={exports:{}};new Function('module','exports',configBuild.outputFiles[0].text)(configModule,configModule.exports);
  const config=configModule.exports.default;config.content=[path.join(web,'src/**/*.{ts,tsx}')];
  const input=(await fs.readFile(path.join(web,'src/app/globals.css'),'utf8')).replaceAll("url('/fonts/","url('./");
  const css=await postcss([tailwind(config),webRequire('autoprefixer')]).process(input,{from:path.join(web,'src/app/globals.css'),to:path.join(out,'app.css')});
  await fs.writeFile(path.join(out,'app.css'),css.css);
  for(const name of ['fraunces-semibold.woff2','tala-slide-sans-regular.woff2','tala-slide-sans-bold.woff2','tala-slide-serif-bold.woff2'])await fs.copyFile(path.join(web,'public/fonts',name),path.join(out,name));
  await fs.writeFile(path.join(out,'index.html'),'<!doctype html><html lang="fil"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tala · Offline materials</title><link rel="stylesheet" href="./app.css"></head><body class="bg-cream text-forest"><div id="app"></div><script src="./app.js"></script></body></html>\n');
  const files=await fs.readdir(out);console.log(JSON.stringify({files:await Promise.all(files.map(async name=>({name,bytes:(await fs.stat(path.join(out,name))).size}))),tools:{esbuild:esbuild.version}},null,2));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
