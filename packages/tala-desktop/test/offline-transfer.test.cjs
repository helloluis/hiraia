const {test}=require('node:test');
const assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const {gzipAvailable,decodeGzip}=require('../src/offline/transfer.cjs');
const hash=b=>createHash('sha256').update(b).digest('hex');
const body=b=>new Blob([b]).stream();
async function decoded(b,size){const parts=[];for await(const c of decodeGzip(body(b),size))parts.push(c);return Buffer.concat(parts);}
test('gzip changes transport only; decoded original bytes/hash and logical identity resume',async()=>{
  const original=Buffer.from('Original Unicode π × Filipino: kagamitan.\n'.repeat(5000)),packed=gzipSync(original,{level:9});
  const output=await decoded(packed,original.length);assert.deepEqual(output,original);assert.equal(hash(output),hash(original));
  assert.equal(gzipAvailable({type:'application/json',bytes:original.length}),true);
  assert.equal(gzipAvailable({type:'application/json',bytes:original.length},65536),false);
  for(const type of ['font/woff2','image/png','image/webp','application/pdf','application/vnd.openxmlformats-officedocument.presentationml.presentation'])assert.equal(gzipAvailable({type,bytes:10000}),false);
});
test('gzip rejects declared-size overflow, truncated data, CRC errors, trailing garbage and extra nonempty output',async()=>{
  const original=Buffer.from('checked original '.repeat(10000)),packed=gzipSync(original);
  const crc=Buffer.from(packed);crc[crc.length-8]^=1;
  for(const b of [packed.subarray(0,-1),crc,Buffer.concat([packed,Buffer.from('x')]),Buffer.concat([packed,gzipSync('second')])])await assert.rejects(decoded(b,original.length),e=>e.code==='integrity_failed');
  let bytesYielded=0;await assert.rejects(async()=>{for await(const c of decodeGzip(body(gzipSync(Buffer.alloc(8*1024*1024))),1024))bytesYielded+=c.length;},e=>e.code==='integrity_failed');
  assert.ok(bytesYielded<=1024,'no output beyond the declared limit reaches storage');
  await assert.rejects(decoded(packed,original.length+1),e=>e.code==='integrity_failed');
});
test('empty concatenated gzip member either fails or preserves exact decoded identity, depending on runtime',async t=>{
  const original=Buffer.from('original checked bytes'),packed=Buffer.concat([gzipSync(original),gzipSync('')]);
  let output;
  try{output=await decoded(packed,original.length);}catch(e){assert.equal(e.code,'integrity_failed');t.diagnostic(`Node ${process.versions.node}: rejected empty member`);return;}
  assert.deepEqual(output,original);assert.equal(hash(output),hash(original));
  t.diagnostic(`Node ${process.versions.node}: accepted empty member with unchanged decoded bytes`);
});
