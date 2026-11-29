package org.hiraia.tala.offline

import android.app.Activity
import android.app.Instrumentation
import android.content.Intent
import android.os.Bundle
import android.util.Base64
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.ByteArrayInputStream
import java.io.File
import java.net.URL
import java.net.URLStreamHandler
import java.security.Principal
import java.security.cert.Certificate
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.HttpsURLConnection

/** Emulator-only checks in the library's disposable test APK. No account, teacher
 * DB, production credential or network socket is used. This is not an app test. */
class OfflineInstrumentation : Instrumentation() {
    private val results = JSONArray()
    private val requests = AtomicInteger()
    private var reader: Activity? = null
    private var web: WebView? = null
    private var serial = 0
    private var walkPhase: String? = null
    override fun onCreate(arguments: Bundle?) { super.onCreate(arguments); walkPhase = arguments?.getString("walkPhase"); start() }
    private fun checkCase(name: String, run: () -> Unit) {
        run(); results.put(JSONObject().put("name", name).put("status", "passed"))
    }
    private fun js(source: String): String {
        val latch = CountDownLatch(1); var result = ""
        runOnMainSync { web!!.evaluateJavascript(source) { result = it; latch.countDown() } }
        check(latch.await(10, TimeUnit.SECONDS)) { "WebView callback timeout" }; return result
    }
    private fun until(source: String) {
        repeat(100) { if (js(source) == "true") return; Thread.sleep(100) }
        error("WebView state timeout")
    }
    private fun invoke(action: String, input: JSONObject = JSONObject()): JSONObject {
        val id = (++serial).toString()
        val request = JSONObject().put("id", id).put("action", action).put("input", input).toString()
        js("window.__nativeTestReplies=window.__nativeTestReplies||{};window.__talaReply=(id,v)=>window.__nativeTestReplies[id]=v;TalaNative.request(${JSONObject.quote(request)});")
        until("!!window.__nativeTestReplies[${JSONObject.quote(id)}]")
        val encoded = js("JSON.stringify(window.__nativeTestReplies[${JSONObject.quote(id)}])")
        return JSONObject(JSONTokener(encoded).nextValue() as String)
    }
    override fun onStart() {
        if (walkPhase != null) {
            val result = OfflineMaterialWalk(this, walkPhase!!).run()
            finish(if (result.optBoolean("passed")) Activity.RESULT_OK else Activity.RESULT_CANCELED,
                Bundle().apply { putString("stream", result.toString(2) + "\n") })
            return
        }
        var status = Activity.RESULT_OK
        try {
            // Library instrumentation must never run against a teacher's app.
            check(targetContext.packageName == "org.hiraia.tala.offline.test") { "Disposable library test APK required" }
            check(android.os.Build.FINGERPRINT.contains("generic") || android.os.Build.MODEL.contains("Emulator") || android.os.Build.PRODUCT.contains("sdk")) { "Emulator only" }
            // Process-local test transport intercepts ALL java.net HTTPS attempts.
            // Nothing is sent to Tala; WebView separately has network loads disabled.
            URL.setURLStreamHandlerFactory { protocol ->
                if (protocol != "https" && protocol != "http") null else object : URLStreamHandler() {
                    override fun openConnection(url: URL) = object : HttpsURLConnection(url) {
                        init { requests.incrementAndGet() }
                        override fun connect() = Unit
                        override fun disconnect() = Unit
                        override fun usingProxy() = false
                        override fun getResponseCode() = 503
                        override fun getInputStream() = ByteArrayInputStream(ByteArray(0))
                        override fun getCipherSuite() = "TEST-NO-NETWORK"
                        override fun getLocalCertificates(): Array<Certificate>? = null
                        override fun getServerCertificates(): Array<Certificate> = emptyArray()
                        override fun getPeerPrincipal(): Principal? = null
                        override fun getLocalPrincipal(): Principal? = null
                    }
                }
            }
            val scope = UUID.randomUUID().toString(); val other = UUID.randomUUID().toString()
            val first = EncryptedFiles(targetContext, scope)
            val key = "$scope/catalogues/synthetic"; val original = "Synthetic retained bytes Ω × 3"
            checkCase("Android Keystore encrypted write survives a fresh store instance") {
                first.write(key, original); check(EncryptedFiles(targetContext, scope).read(key) == original)
                val folder = File(targetContext.noBackupFilesDir, "offline-materials/" + sha(scope.toByteArray()))
                check(folder.listFiles()!!.all { !it.readBytes().toString(Charsets.UTF_8).contains(original) })
            }
            checkCase("refused oversized replacement leaves the previous copy byte-identical") {
                check(runCatching { first.write(key, "x".repeat(1_500_001)) }.isFailure)
                check(first.read(key) == original)
            }
            checkCase("another account cannot decrypt copied encrypted bytes") {
                val folder = File(targetContext.noBackupFilesDir, "offline-materials/" + sha(scope.toByteArray()))
                val encoded = Base64.encodeToString(key.toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING) + ".bin"
                val second = EncryptedFiles(targetContext, other)
                val destination = File(targetContext.noBackupFilesDir, "offline-materials/" + sha(other.toByteArray()) + "/" + encoded)
                destination.writeBytes(File(folder, encoded).readBytes())
                check(runCatching { second.read(key) }.isFailure)
                check(first.read(key) == original)
            }
            checkCase("changed ciphertext is rejected without affecting the good copy") {
                val bad = "$scope/catalogues/corrupt"; first.write(bad, original)
                val encoded = Base64.encodeToString(bad.toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING) + ".bin"
                val file = File(targetContext.noBackupFilesDir, "offline-materials/" + sha(scope.toByteArray()) + "/" + encoded)
                val bytes = file.readBytes(); bytes[bytes.lastIndex] = (bytes.last().toInt() xor 1).toByte(); file.writeBytes(bytes)
                check(runCatching { first.read(bad) }.isFailure); check(first.read(key) == original)
            }
            checkCase("logout revokes the active generation before retained files can be used") {
                val access = OfflineSession.Access(scope, null, "en", OfflineSession.generation.incrementAndGet())
                OfflineSession.current = access; OfflineSession.valid(access)
                OfflineSession.lock(targetContext)
                check(OfflineSession.current == null); check(runCatching { OfflineSession.valid(access) }.isFailure)
                check(first.read(key) == original) // privileged test reader; app bridge remains locked
            }
            val access = OfflineSession.Access(scope, null, "en", OfflineSession.generation.incrementAndGet())
            OfflineSession.current = access
            reader = startActivitySync(Intent(targetContext, OfflineActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            val field = OfflineActivity::class.java.getDeclaredField("web").apply { isAccessible = true }
            web = field.get(reader) as WebView
            until("document.body.textContent.includes('Offline materials')")
            checkCase("actual WebView is local-only with file/content/network loads disabled") {
                runOnMainSync {
                    check(web!!.url == "https://offline.tala.invalid/")
                    check(!web!!.settings.allowFileAccess && !web!!.settings.allowContentAccess && web!!.settings.blockNetworkLoads)
                    check(web!!.settings.mixedContentMode == android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW)
                }
                check(js("typeof TalaNative.request==='function' && typeof require==='undefined'") == "true")
            }
            checkCase("CSP blocks renderer network fetch and remote frames") {
                js("window.__fetchBlocked=false;fetch('https://tala.hiraia.org/api/v1/health').catch(()=>window.__fetchBlocked=true)")
                until("window.__fetchBlocked")
                js("window.__frameBlocked=false;addEventListener('securitypolicyviolation',e=>{if(e.violatedDirective==='frame-src')window.__frameBlocked=true});const f=document.createElement('iframe');f.src='https://tala.hiraia.org/';document.body.append(f)")
                until("window.__frameBlocked")
            }
            checkCase("native bridge refuses other-account reads, arbitrary fetches and commands") {
                for ((action, input) in listOf(
                    "get" to JSONObject().put("key", "$other/catalogues/synthetic"),
                    "get" to JSONObject().put("key", "../../secret"),
                    "fetchOpen" to JSONObject().put("path", "https://tala.hiraia.org/api/v1/auth/me"),
                    "fetchOpen" to JSONObject().put("path", "/api/v1/sync/pull"),
                    "exec" to JSONObject().put("command", "anything"))) {
                    check(!invoke(action, input).getBoolean("ok"))
                }
            }
            checkCase("native SHA-256 streams bounded chunks and releases finished handles") {
                val bytes = "Synthetic digest: Ω × 3".toByteArray()
                val id = invoke("hashBegin").getString("value")
                check(invoke("hashUpdate", JSONObject().put("id", id).put("bytes", b64(bytes))).getBoolean("ok"))
                check(invoke("hashFinish", JSONObject().put("id", id)).getString("value") == sha(bytes))
                check(!invoke("hashUpdate", JSONObject().put("id", id).put("bytes", b64(bytes))).getBoolean("ok"))
                val overflow = invoke("hashBegin").getString("value")
                check(!invoke("hashUpdate", JSONObject().put("id", overflow).put("bytes", b64(ByteArray(65537)))).getBoolean("ok"))
                check(invoke("hashClose", JSONObject().put("id", overflow)).getBoolean("ok"))
            }
            checkCase("account switch makes an old activity capability unusable") {
                OfflineSession.current = OfflineSession.Access(other, null, "en", OfflineSession.generation.incrementAndGet())
                check(!invoke("identity").getBoolean("ok"))
                check(runCatching { OfflineSession.valid(access) }.isFailure)
            }
        } catch (error: Throwable) {
            status = Activity.RESULT_CANCELED
            results.put(JSONObject().put("name", "instrumentation aborted").put("status", "failed").put("error", error.javaClass.simpleName + ": " + error.message?.take(180)))
        } finally {
            reader?.let { runOnMainSync { it.finish() } }
            OfflineSession.lock(targetContext)
            val report = JSONObject().put("kind", "Android emulator library instrumentation; synthetic only; no app parity claim")
                .put("results", results).put("nativeTransport", "process-local deny-all HTTPS stub; no socket")
                .put("deniedNativeRequests", requests.get()).put("physicalDevice", false)
            finish(status, Bundle().apply { putString("stream", report.toString(2) + "\n") })
        }
    }
}
