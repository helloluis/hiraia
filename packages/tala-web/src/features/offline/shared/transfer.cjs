'use strict';
const {MaterialError}=require('./errors.cjs');
const GZIP_MAX=4*1024*1024;
// Identity is the exact decoded length plus the store's SHA-256 check. Standard
// decoders differ on empty concatenated members (Node 22 accepts, Chromium and
// Electron's Node 24 reject); no universal single-member claim is made.
function gzipAvailable(asset,offset=0){
  return offset===0&&asset.type==='application/json'&&asset.bytes>=1024&&asset.bytes<=GZIP_MAX&&
    typeof DecompressionStream==='function'&&typeof ReadableStream==='function';
}
async function* decodeGzip(body,expectedBytes){
  if(!Number.isSafeInteger(expectedBytes)||expectedBytes<1||expectedBytes>GZIP_MAX||!body?.getReader)throw new MaterialError('integrity_failed');
  const source=body.getReader();let input=0,total=0,pending=new Uint8Array(0),offset=0;
  // Feed small compressed pieces, applying backpressure before another piece.
  // A high-ratio stream cannot inflate one giant supplied input chunk at once.
  const bounded=new ReadableStream({async pull(controller){
    try{
      if(offset===pending.length){
        const r=await source.read();if(r.done){controller.close();return;}
        if(!(r.value instanceof Uint8Array)||(input+=r.value.length)>expectedBytes+65536)throw new MaterialError('integrity_failed');
        pending=r.value;offset=0;
      }
      const end=Math.min(offset+256,pending.length);controller.enqueue(pending.subarray(offset,end));offset=end;
    }catch(e){controller.error(e);await source.cancel().catch(()=>{});}
  },cancel(){return source.cancel().catch(()=>{});}},{highWaterMark:0});
  const reader=bounded.pipeThrough(new DecompressionStream('gzip')).getReader();
  try{
    while(true){const r=await reader.read();if(r.done)break;
      total+=r.value.length;if(total>expectedBytes)throw new MaterialError('integrity_failed');yield r.value;
    }
    if(total!==expectedBytes)throw new MaterialError('integrity_failed');
  }catch{throw new MaterialError('integrity_failed');}
  finally{await reader.cancel().catch(()=>{});await source.cancel().catch(()=>{});}
}
module.exports={gzipAvailable,decodeGzip,GZIP_MAX};
