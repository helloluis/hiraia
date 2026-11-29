package expo.modules.hiraiavoice

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.MessageDigest
import org.json.JSONObject

class Phones {
 companion object {
  init { System.loadLibrary("hiraia_frontend") }
  @JvmStatic external fun initializePhones(path: String): Int
  @JvmStatic external fun nativePhones(text: ByteArray): ByteArray
 }
}

/** Versioned, SHA-256 checked local assets. No fallback to an obsolete model. */
class HiraiaVoiceModule : Module() {
 private var root: File? = null
 private var ready = false
 private var installer: VoiceProvisioner? = null
 private fun provisioner(): VoiceProvisioner = synchronized(guard) {
  installer ?: VoiceProvisioner(File(appContext.reactContext!!.filesDir,"voices-v05-rc1").also {it.mkdirs()},JSONObject(appContext.reactContext!!.assets.open("v05/downloads.json").bufferedReader().use {it.readText()})).also {installer=it}
 }
 private val guard = Any()
 private fun bundled(): Boolean = appContext.reactContext!!.assets.list("v05")!!.contains("bundled.json")
 private fun requireModel(model: String) {
  require(model in if (bundled()) listOf("english-rc", "filipino") else listOf("english-rc", "filipino", "english-r0", "filipino-r0")) { "Unsupported voice: $model" }
 }
 private fun digest(f: File): String {
  val md = MessageDigest.getInstance("SHA-256")
  f.inputStream().buffered().use { s -> val b=ByteArray(1024*1024); while(true) { val n=s.read(b); if(n<0) break; md.update(b,0,n) } }
  return md.digest().joinToString("") { "%02x".format(it) }
 }
 private fun ensure(relative: String, pins: JSONObject): File {
  val ctx=appContext.reactContext ?: error("React context unavailable")
  val dir=root ?: File(ctx.filesDir,"voices-v05-rc1").also { it.mkdirs(); root=it }
  require(!relative.contains("..") && !relative.startsWith("/"))
  val dest=File(dir,relative)
  if(!dest.exists()) {
   dest.parentFile!!.mkdirs()
   val tmp=File(dest.path+".copying")
   ctx.assets.open("v05/$relative").use { input -> tmp.outputStream().use { input.copyTo(it) } }
   check(digest(tmp)==pins.getString(relative)) { "Bundled SHA256 mismatch: $relative" }
   check(tmp.renameTo(dest)) { "Cannot promote verified asset" }
  }
  check(digest(dest)==pins.getString(relative)) { "Installed voice asset SHA256 mismatch: $relative" }
  return dest
 }
 private fun pins(): JSONObject = JSONObject(appContext.reactContext!!.assets.open("v05/integrity.json").bufferedReader().use { it.readText() })
 override fun definition() = ModuleDefinition {
  Name("HiraiaVoice")
  AsyncFunction("initialize") {
   synchronized(guard) {
    val start=System.nanoTime()
    if(!ready) {
     val p=pins()
     p.keys().asSequence().filter { !it.startsWith("models/") }.forEach { ensure(it,p) }
     check(Phones.initializePhones(root!!.absolutePath)>0) { "eSpeak initialization failed" }
     ready=true
    }
    mapOf("root" to root!!.absolutePath,"elapsedMs" to (System.nanoTime()-start)/1e6)
   }
  }
  Function("phonemes") { text: String ->
   synchronized(guard) { check(ready); String(Phones.nativePhones(text.toByteArray(Charsets.UTF_8)),Charsets.UTF_8) }
  }
  AsyncFunction("modelPath") { model: String ->
   synchronized(guard) {
    requireModel(model)
    if (bundled()) ensure("models/$model/model.onnx", pins()).absolutePath
    else provisioner().file(model).also { check(it.isFile) { "Download this voice in Settings before offline use." } }.absolutePath
   }
  }
  AsyncFunction("verifyModel") { path: String, model: String ->
   synchronized(guard) {
    requireModel(model)
    val f=File(path).canonicalFile
    check(f.path.startsWith(appContext.reactContext!!.filesDir.canonicalPath+"/"))
    check(digest(f)==pins().getString("models/$model/model.onnx")) { "Installed model SHA256 mismatch: $model" }
    true
   }
  }
  Function("downloadStatus") { provisioner().status() }
  Function("pauseDownload") { provisioner().pause() }
  AsyncFunction("inspectDownloads") {
   if (bundled()) synchronized(guard) {
    listOf("english-rc", "filipino").associateWith { model ->
     val file = ensure("models/$model/model.onnx", pins())
     mapOf("phase" to "ready", "bytes" to file.length(), "total" to file.length(), "error" to "")
    }
   } else provisioner().inspect()
  }
  AsyncFunction("downloadModel") { model: String ->
   requireModel(model)
   check(!bundled()) { "Voices are included in this edition" }
   provisioner().download(model)
  }
  AsyncFunction("memory") {
   File("/proc/self/status").readLines().filter { it.startsWith("VmRSS:") || it.startsWith("VmHWM:") }.joinToString("\n")
  }
 }
}
