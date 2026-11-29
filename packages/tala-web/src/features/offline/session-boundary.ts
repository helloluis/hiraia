/** Authentication must not wait indefinitely for unavailable local storage. A new
 * transition revokes access synchronously; a timed-out/obsolete write cannot unlock it. */
export function boundedSessionHook(services: {
  lock: () => void;
  apply: (event:'verified'|'lock', userId:string|undefined, stillCurrent:()=>boolean) => Promise<boolean>;
}, timeoutMs=1200) {
  let generation=0;
  return async (event:'verified'|'lock',userId?:string):Promise<boolean> => {
    const own=++generation; let expired=false, timer:ReturnType<typeof setTimeout>|undefined;
    try {
      services.lock();
      return await Promise.race([
        Promise.resolve().then(()=>services.apply(event,userId,()=>!expired&&generation===own)).catch(()=>false),
        new Promise<boolean>(resolve=>{timer=setTimeout(()=>{expired=true;resolve(false);},timeoutMs);}),
      ]);
    } catch { return false; }
    finally { if(timer) clearTimeout(timer); }
  };
}
