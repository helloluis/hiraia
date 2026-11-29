'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validate,localUrl}=require('../src/offline/runtime.cjs');
test('offline IPC rejects arbitrary URLs, accounts, paths, unknown commands and malformed selections',()=>{
  const invalid=[['read',{id:'../../private',hash:'a'.repeat(64)}],['read',{id:'pack:sci26-g5-t2-w10:en:plan',hash:'a'.repeat(64),account:'other'}],['prepare',{selection:[{packId:'https://other.invalid',language:'en'}]}],['prepareFile',{packId:'sci26-g5-t2-w10',language:'en',kind:'exe'}],['remove',{id:'pack:sci26-g5-t2-w10:en:plan',path:'/etc/passwd'}],['fetch',{url:'https://example.com'}],['identity',{account:'bob'}],['start',{url:'https://example.com'}]];
  for(const [action,value] of invalid)assert.throws(()=>validate(action,value));
  assert.doesNotThrow(()=>validate('prepare',{selection:[{packId:'sci26-g5-t2-w10',language:'en'}]}));
  for(const url of ['file:///etc/passwd','tala-offline://evil/','tala-offline://app@evil/','https://app/','tala-offline://app:123/'])assert.equal(localUrl(url),false,url);
  assert.equal(localUrl('tala-offline://app/'),true);
});
