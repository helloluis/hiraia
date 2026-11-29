import {test} from 'node:test';
import assert from 'node:assert/strict';
import {boundedSessionHook} from './session-boundary';
for(const path of ['sign-in','refresh','sign-out'])for(const state of ['hang','throws','unavailable'])test(`${path} completes with storage ${state} and access is locked first`,async()=>{
  let locked=false;
  const call=boundedSessionHook({lock:()=>{locked=true;},apply:async()=>{
    assert.equal(locked,true);
    if(state==='hang')return new Promise<boolean>(()=>{});
    if(state==='throws')throw new Error('unavailable');return false;
  }},10);
  const p=call(path==='sign-out'?'lock':'verified','synthetic');assert.equal(locked,true);
  assert.equal(await p,false);
});
test('an obsolete or timed-out account transition cannot unlock prior-account data',async()=>{
  let active='public',complete:()=>void=()=>{};
  const call=boundedSessionHook({lock:()=>{active='public';},apply:async(event,id,current)=>{
    if(event==='lock')return true;
    await new Promise<void>(r=>{complete=r;});if(current())active=id!;return current();
  }},10);
  const prior=call('verified','alice');await new Promise(r=>setImmediate(r));
  await call('lock');complete();assert.equal(await prior,false);assert.equal(active,'public');
  const timed=call('verified','bob');assert.equal(await timed,false);complete();await new Promise(r=>setImmediate(r));assert.equal(active,'public');
});
