'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'scripts/build.cjs'),'utf8');

function run(failRuntime){
  const order=[],writes=[];
  const reachedBuilder=new Error('fixture stops before loading native packager');
  const failedRuntime=new Error('post-build runtime test failed');
  let caught;
  const fixtureRequire=name=>{
    if(name==='node:fs')return{writeFileSync:(...args)=>writes.push(args)};
    if(name==='node:path'||name==='node:crypto')return require(name);
    if(name==='../package.json')return require('../package.json');
    if(name==='./checkin.cjs')return{beginBuild:()=>{order.push('gate');return{};}};
    if(name==='node:child_process')return{execFileSync:(command,args)=>{
      if(command==='git'){assert.deepEqual(Array.from(args),['rev-parse','HEAD']);return 'a'.repeat(40);}
      assert.equal(command,process.execPath);
      if(args.length===1&&args[0]===path.join(root,'scripts/build-offline.cjs')){order.push('reader');return;}
      assert.deepEqual(Array.from(args),['--test',path.join(root,'test/postbuild/offline-runtime.test.cjs')]);
      assert.ok(fs.statSync(args[1]).isFile());order.push('runtime');
      if(failRuntime)throw failedRuntime;
    }};
    if(name==='electron-builder'){order.push('builder');throw reachedBuilder;}
    throw new Error('Unexpected build fixture import: '+name);
  };
  // Execute the actual entrypoint with fake gate/process boundaries. No git
  // mutation, build, metadata write or native packager is executed by this test.
  try{vm.runInNewContext(source,{require:fixtureRequire,__dirname:path.join(root,'scripts'),
    process:{argv:['node','build.cjs','win32','x64'],platform:'win32',execPath:process.execPath,chdir:()=>{},env:{}},console});}
  catch(error){caught=error;}
  return{order,writes,caught,reachedBuilder,failedRuntime};
}

test('native build requires generated-contract runtime test after reader and before packager',()=>{
  const r=run(false);assert.equal(r.caught,r.reachedBuilder);
  assert.deepEqual(r.order,['gate','reader','runtime','builder']);assert.deepEqual(r.writes,[]);
});
test('failed post-build runtime test prevents packager loading and metadata writes',()=>{
  const r=run(true);assert.equal(r.caught,r.failedRuntime);
  assert.deepEqual(r.order,['gate','reader','runtime']);assert.deepEqual(r.writes,[]);
});
