package expo.modules.hiraiavoice

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import android.system.Os
import android.content.ComponentCallbacks2
import android.content.res.Configuration
import java.io.File
import java.security.MessageDigest
import java.security.DigestInputStream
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
 private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
 private fun digest(f: File): String {
  val md = MessageDigest.getInstance("SHA-256")
  val buffer = ByteArray(minOf(f.length().coerceAtLeast(1), 65536L).toInt())
  f.inputStream().use { input ->
   while (true) {
    val count = input.read(buffer)
    if (count < 0) break
    md.update(buffer, 0, count)
   }
  }
  return hex(md.digest())
 }
 // Private immutable APK assets. Reuse a successful digest only while the inode,
 // length and kernel change time (to nanoseconds) still identify the verified bytes.
 private val verified = mutableMapOf<String, List<Long>>()
 private fun identity(f: File): List<Long> = Os.stat(f.absolutePath).let {
  listOf(it.st_dev, it.st_ino, it.st_size, it.st_ctim.tv_sec, it.st_ctim.tv_nsec)
 }
 private fun ensure(relative: String, pins: JSONObject): File {
  val ctx=appContext.reactContext ?: error("React context unavailable")
  val dir=root ?: File(ctx.filesDir,"voices-v05-rc1").also { it.mkdirs(); root=it }
  require(!relative.contains("..") && !relative.startsWith("/"))
  val dest=File(dir,relative)
  if(!dest.exists()) {
   dest.parentFile!!.mkdirs()
   val tmp=File(dest.path+".copying")
   try {
    val md = MessageDigest.getInstance("SHA-256")
    DigestInputStream(ctx.assets.open("v05/$relative"), md).use { input ->
     tmp.outputStream().use { output -> input.copyTo(output, 65536) }
    }
    check(hex(md.digest()) == pins.getString(relative)) { "Bundled SHA256 mismatch: $relative" }
    check(tmp.renameTo(dest)) { "Cannot promote verified asset" }
    verified[relative] = identity(dest)
   } finally { tmp.delete() }
  }
  val before = identity(dest)
  if (verified[relative] != before) {
   check(digest(dest)==pins.getString(relative) && identity(dest)==before) { "Installed voice asset SHA256 mismatch: $relative" }
   verified[relative] = before
  }
  return dest
 }
 private fun pins(): JSONObject = JSONObject(appContext.reactContext!!.assets.open("v05/integrity.json").bufferedReader().use { it.readText() })
 private val memoryCallbacks = object : ComponentCallbacks2 {
  override fun onConfigurationChanged(config: Configuration) {}
  override fun onLowMemory() { sendEvent("onVoiceMemoryPressure", mapOf("level" to 80)) }
  override fun onTrimMemory(level: Int) {
   if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW && level != ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN)
    sendEvent("onVoiceMemoryPressure", mapOf("level" to level))
  }
 }
 override fun definition() = ModuleDefinition {
  Name("HiraiaVoice")
  Events("onVoiceMemoryPressure")
  OnCreate { appContext.reactContext?.applicationContext?.registerComponentCallbacks(memoryCallbacks) }
  OnDestroy { appContext.reactContext?.applicationContext?.unregisterComponentCallbacks(memoryCallbacks) }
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
    if (bundled()) {
     val planPins = appContext.reactContext!!.assets.open("v05/plan-pins.json").bufferedReader().use { JSONObject(it.readText()) }
     listOf("encoder","decoder").forEach { ensure("models/$model/piper-v2-$it.plan", planPins) }
     ensure("models/$model/model.onnx", pins()).absolutePath
    }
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
     // Bundled availability comes from the signed APK. modelPath materializes and
     // verifies the selected weights before the QVAC worker can load them.
     val bytes = appContext.reactContext!!.assets.open("v05/models/$model/model.onnx").use { it.available().toLong() }
     check(bytes > 0)
     mapOf("phase" to "ready", "bytes" to bytes, "total" to bytes, "error" to "")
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
