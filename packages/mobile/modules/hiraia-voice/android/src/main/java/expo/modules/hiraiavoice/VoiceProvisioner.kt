package expo.modules.hiraiavoice

import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONObject

/** Immutable HTTPS objects. Only exact size + SHA256 files become usable models.
 * Partial files survive pause, network errors and process restart. No automatic downloads. */
class VoiceProvisioner(private val root: File, private val manifest: JSONObject) {
 private val states = ConcurrentHashMap<String, Map<String, Any>>()
 private val busy = AtomicBoolean(false)
 private val paused = AtomicBoolean(false)
 @Volatile private var connection: HttpURLConnection? = null
 private fun meta(model: String): JSONObject { require(manifest.has(model)); return manifest.getJSONObject(model) }
 fun file(model: String): File { meta(model); return File(root,"models/$model/model.onnx") }
 private fun partial(model: String) = File(file(model).path+".partial")
 private fun sha(f: File): String {
  val md=MessageDigest.getInstance("SHA-256")
  f.inputStream().buffered().use { s -> val b=ByteArray(1024*1024); while(true) { val n=s.read(b); if(n<0)break; md.update(b,0,n) } }
  return md.digest().joinToString("") { "%02x".format(it) }
 }
 private fun valid(f: File, m: JSONObject) = f.isFile && f.length()==m.getLong("bytes") && sha(f)==m.getString("sha256")
 private fun state(model: String, phase: String, bytes: Long, error: String="") {
  states[model]=mapOf("phase" to phase,"bytes" to bytes,"total" to meta(model).getLong("bytes"),"error" to error)
 }
 fun status(): Map<String, Map<String, Any>> = manifest.keys().asSequence().associateWith { model ->
  states[model] ?: mapOf("phase" to "checking","bytes" to partial(model).length(),"total" to meta(model).getLong("bytes"),"error" to "")
 }
 fun inspect(): Map<String, Map<String, Any>> {
  if(busy.get())return status()
  manifest.keys().forEach { model ->
   val f=file(model); val m=meta(model)
   when { valid(f,m) -> state(model,"ready",f.length())
    f.exists() -> state(model,"failed",0,"Installed voice failed integrity. Download again to repair.")
    partial(model).exists() -> state(model,"paused",partial(model).length())
    else -> state(model,"missing",0) }
  }
  return status()
 }
 fun pause() { paused.set(true); connection?.disconnect() }
 fun download(model: String): String {
  val m=meta(model);check(busy.compareAndSet(false,true)) { "Another voice download is active. Pause it first." }
  paused.set(false);val dest=file(model);dest.parentFile!!.mkdirs();val tmp=partial(model);val size=m.getLong("bytes")
  try {
   if(valid(dest,m)) {state(model,"ready",size);return dest.absolutePath}
   if(tmp.length()>size)check(tmp.renameTo(File(tmp.path+".rejected-"+System.currentTimeMillis())))
   var offset=tmp.length()
   check(root.usableSpace >= size-offset+20_000_000) { "Not enough storage. Free space and retry." }
   if(offset<size) {
    val url=URL(m.getString("url"));require(url.protocol=="https" && url.host=="assets.hiraia.org")
    val c=url.openConnection() as HttpURLConnection;connection=c
    c.connectTimeout=15000;c.readTimeout=20000;c.instanceFollowRedirects=false
    c.setRequestProperty("Accept-Encoding","identity")
    c.setRequestProperty("User-Agent","Hiraia-v0.5-RC3-Android")
    if(offset>0)c.setRequestProperty("Range","bytes=$offset-")
    val code=c.responseCode
    if(code==206) {
     check(c.getHeaderField("Content-Range")=="bytes $offset-${size-1}/$size") { "Invalid resumed response range" }
    } else { check(code==200) { "Voice download HTTP $code. Retry when connected." };offset=0 }
    val length=c.getHeaderFieldLong("Content-Length",-1)
    check(length==-1L || length==size-offset) { "Unexpected download length" }
    var count=offset;state(model,"downloading",count)
    android.util.Log.i("HiraiaProvision","$model HTTP=$code resumeOffset=$offset total=$size")
    c.inputStream.buffered().use { input -> java.io.FileOutputStream(tmp,offset>0).use { output ->
     val b=ByteArray(64*1024)
     while(true) { if(paused.get())throw java.io.IOException("Paused");val n=input.read(b);if(n<0)break
      check(count+n<=size) { "Voice download exceeds pinned size" };output.write(b,0,n);count+=n;state(model,"downloading",count)
     };output.fd.sync()
    } }
    check(count==size) { "Download interrupted; resume to finish." }
   }
   if(paused.get())throw java.io.IOException("Paused")
   state(model,"verifying",tmp.length())
   if(!valid(tmp,m)) {
    check(tmp.renameTo(File(tmp.path+".rejected-"+System.currentTimeMillis())))
    error("Downloaded voice failed SHA256 verification. Nothing installed; retry.")
   }
   // Preserve corrupt prior files for diagnosis; never overwrite a verified installation.
   if(dest.exists())check(dest.renameTo(File(dest.path+".rejected-"+System.currentTimeMillis())))
   check(tmp.renameTo(dest)) { "Cannot install verified voice" }
   state(model,"ready",size);return dest.absolutePath
  } catch(e:Exception) {
   state(model,if(paused.get())"paused" else "failed",tmp.length(),if(paused.get())"" else (e.message ?: "Download failed"));throw e
  } finally {connection?.disconnect();connection=null;busy.set(false)}
 }
}
