package org.hiraia.tala.offline

import android.app.Activity
import android.app.Instrumentation
import android.content.Intent
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.URL
import java.net.URLStreamHandler
import java.security.Principal
import java.security.cert.Certificate
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.zip.GZIPOutputStream
import javax.net.ssl.HttpsURLConnection

/** Two separate `am instrument` processes, with force-stop between them. Uses
 * real Keystore/files/WebView and the production reader. Transport is an explicit
 * in-process SYNTHETIC fake; it cannot create an HTTP socket. No Expo/app parity claim. */
internal class OfflineMaterialWalk(private val test: Instrumentation, private val phase: String) {
    private val context get() = test.targetContext
    private val results = JSONArray()
    private val counts = java.util.concurrent.ConcurrentHashMap<String, AtomicInteger>()
    private val denied = AtomicInteger()
    private var activity: Activity? = null
    private var web: WebView? = null
    private var step = "preflight"
    private var sequence = 0
    private var highPss = 0L
    private lateinit var fixture: JSONObject
    private val token = "synthetic-offline-android-token-one" // authored test data, never valid on a server
    private fun js(source: String): String {
        val latch = CountDownLatch(1); var value = ""
        test.runOnMainSync { web!!.evaluateJavascript(source) { value = it; latch.countDown() } }
        check(latch.await(15, TimeUnit.SECONDS)) { "WebView callback timeout" }; return value
    }
    private fun until(source: String) {
        repeat(600) { if (js(source) == "true") return; Thread.sleep(100) }
        error("WebView state timeout")
    }
    private fun promise(expression: String): Any? {
        val key = "__offlineWalk" + (++sequence)
        js("Promise.resolve().then(()=>($expression)).then(v=>window.$key={ok:true,value:v},e=>window.$key={ok:false,error:e?.code||e?.name||'failed'});")
        until("!!window.$key")
        val value = JSONObject(JSONTokener(js("JSON.stringify(window.$key)")).nextValue() as String)
        js("delete window.$key")
        check(value.getBoolean("ok")) { value.optString("error") }
        return value.opt("value")
    }
    private fun invoke(action: String, input: JSONObject = JSONObject()) =
        promise("window.talaOffline.invoke(${JSONObject.quote(action)},$input)")
    private fun checkCase(name: String, block: () -> Unit) {
        step = name; block(); highPss = maxOf(highPss, android.os.Debug.getPss())
        results.put(JSONObject().put("name", name).put("status", "passed"))
    }
    private fun launch() {
        activity = test.startActivitySync(Intent(context, OfflineActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        val field = OfflineActivity::class.java.getDeclaredField("web").apply { isAccessible = true }
        web = field.get(activity) as WebView
        until("!!window.talaOffline && !!document.querySelector('[data-offline-counts]')")
    }
    private fun back() {
        js("document.querySelector('[data-verified-offline-open] > button').click()")
        until("!!document.querySelector('[data-offline-counts]')")
    }
    private fun open(id: String, kind: Int) {
        val selector = "[data-offline-edition='$id:en'] button"
        until("document.querySelectorAll(${JSONObject.quote(selector)}).length===3")
        js("document.querySelectorAll(${JSONObject.quote(selector)})[$kind].click()")
        until("!!document.querySelector('[data-offline-reader]')")
    }
    private fun installTransport() {
        URL.setURLStreamHandlerFactory { protocol ->
            if (protocol != "https" && protocol != "http") null else object : URLStreamHandler() {
                override fun openConnection(url: URL) = object : HttpsURLConnection(url) {
                    private var body: ByteArray? = null
                    private var status = 200
                    private var mime = "application/json"
                    private fun response() {
                        if (body != null) return
                        if (phase == "cold") { denied.incrementAndGet(); throw IOException("SYNTHETIC network disabled before session restore") }
                        check(url.protocol == "https" && url.host == "tala.hiraia.org" && url.port == -1) { "Unexpected synthetic origin" }
                        check(getRequestProperty("Authorization") == "Bearer $token") { "Synthetic auth binding required" }
                        val uri = url.toURI(); val query = (uri.rawQuery ?: "").split('&').filter { it.isNotEmpty() }.associate {
                            val pair = it.split('='); check(pair.size == 2); pair[0] to pair[1]
                        }
                        val key = uri.path + if (uri.path.endsWith("/index")) "?subject=" + query["subject"] else if (uri.path == "/api/v1/auth/me") "" else "?lang=" + query["lang"]
                        counts.computeIfAbsent(key) { AtomicInteger() }.incrementAndGet()
                        if (key == "/api/v1/auth/me") {
                            body = JSONObject().put("user", JSONObject().put("id", fixture.getJSONArray("accounts").getString(0))).toString().toByteArray(); return
                        }
                        val route = fixture.getJSONObject("routes").optJSONObject(key)
                        if (route == null) { status = 404; body = ByteArray(0); return }
                        val original = test.context.assets.open("offline-fixture/blobs/" + route.getString("file")).use { it.readBytes() }
                        check(original.size == route.getInt("bytes") && sha(original) == route.getString("file"))
                        val offset = query["offset"]?.toInt() ?: 0
                        check(offset in 0 until original.size); mime = route.getString("type")
                        body = if (query["encoding"] == "gzip") {
                            check(offset == 0 && mime == "application/json"); mime = "application/gzip"
                            ByteArrayOutputStream().also { out -> GZIPOutputStream(out).use { it.write(original) } }.toByteArray()
                        } else original.copyOfRange(offset, original.size)
                    }
                    override fun connect() = response()
                    override fun disconnect() = Unit
                    override fun usingProxy() = false
                    override fun getResponseCode(): Int { response(); return status }
                    override fun getInputStream(): java.io.InputStream { response(); return ByteArrayInputStream(body!!) }
                    override fun getContentLengthLong(): Long { response(); return body!!.size.toLong() }
                    override fun getHeaderField(name: String): String? { response(); return when (name.lowercase()) {
                        "content-type" -> mime; "content-length" -> body!!.size.toString(); "cache-control" -> "private, max-age=0"; else -> null
                    } }
                    override fun getCipherSuite() = "SYNTHETIC-NO-SOCKET"
                    override fun getLocalCertificates(): Array<Certificate>? = null
                    override fun getServerCertificates(): Array<Certificate> = emptyArray()
                    override fun getPeerPrincipal(): Principal? = null
                    override fun getLocalPrincipal(): Principal? = null
                }
            }
        }
    }
    fun run(): JSONObject {
        val report = JSONObject().put("kind", "Android emulator reader component; synthetic fake transport; no production contact")
            .put("phase", phase).put("pid", android.os.Process.myPid()).put("results", results).put("passed", false)
        try {
            check(phase in listOf("save", "cold")); check(context.packageName == "org.hiraia.tala.offline.test")
            check(android.os.Build.FINGERPRINT.contains("generic") || android.os.Build.MODEL.contains("Emulator") || android.os.Build.PRODUCT.contains("sdk"))
            fixture = JSONObject(test.context.assets.open("offline-fixture/fixture.json").bufferedReader().use { it.readText() })
            check(fixture.getBoolean("synthetic")); report.put("sourceCommit", fixture.getString("sourceCommit"))
            installTransport() // Before auth or WebView creation, including on the cold phase.
            val receipt = File(context.noBackupFilesDir, "offline-synthetic-save-receipt.json")
            if (phase == "save") check(!receipt.exists()) { "Fresh disposable test install required; no implicit replay" }
            else {
                val saved = JSONObject(receipt.readText())
                check(saved.getInt("pid") != android.os.Process.myPid()) { "Cold phase requires a new process" }
                check(saved.getString("sourceCommit") == fixture.getString("sourceCommit"))
                check(saved.getBoolean("passed"))
            }
            checkCase("same-account native session, or cold encrypted binding restore") {
                val access = OfflineSession.establish(context, token, "en")
                check(access.scope == fixture.getJSONArray("accounts").getString(0))
                if (phase == "cold") check(denied.get() == 1)
            }
            launch()
            val inventories = fixture.getJSONArray("inventories")
            for (n in 0 until inventories.length()) {
                val pack = inventories.getJSONObject(n); val id = pack.getString("packId")
                checkCase("$id: " + if (phase == "save") "first activation saves actual in-app files" else "cold opening reads retained native files") {
                    open(id, if (n == 0) 0 else 1)
                    val title = pack.getString("title")
                    check(js("document.querySelector('[data-offline-reader] h1').textContent===${JSONObject.quote(title)}") == "true")
                    for (kind in listOf("plan", "guide", "slides")) {
                        val local = invoke("inspect", JSONObject().put("id", "pack:$id:en:$kind")) as JSONObject
                        check(local.getString("state") == "saved")
                    }
                }
                val exports = pack.getJSONArray("exports")
                checkCase("$id: original PDF and PowerPoint retained with exact bytes") {
                    for (j in 0 until exports.length()) {
                        val file = exports.getJSONObject(j); val kind = file.getString("kind")
                        val material = "pack:$id:en:file:$kind"
                        if (phase == "save") {
                            invoke("prepareFile", JSONObject().put("packId", id).put("language", "en").put("kind", kind))
                            check((invoke("start") as JSONObject).getString("state") == "saved")
                        }
                        val expression = "(async()=>{const b=await window.talaOffline.invoke('read',{id:${JSONObject.quote(material)},hash:${JSONObject.quote(file.getString("asset"))}});return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b))).map(x=>x.toString(16).padStart(2,'0')).join('')})()"
                        check(promise(expression) == file.getString("asset"))
                    }
                }
                if (phase == "cold") {
                    checkCase("$id: saved plans and guide render inside the real WebView") {
                        val data = invoke("open", JSONObject().put("id", "pack:$id:en:plan")) as JSONObject
                        val content = data.getJSONObject("detail").getJSONObject("content")
                        val days = content.getJSONArray("days")
                        js("Array.from(document.querySelectorAll('[data-offline-reader] nav button')).find(b=>b.textContent==='Lesson plans').click()")
                        until("!!document.querySelector('nav[aria-label=\"Choose a day\"]')")
                        for (d in 0 until days.length()) {
                            js("document.querySelectorAll('nav[aria-label=\"Choose a day\"] button')[$d].click()")
                            until("document.querySelector('[data-offline-reader]').textContent.includes(${JSONObject.quote(days.getJSONObject(d).getString("objective"))})")
                        }
                        js("Array.from(document.querySelectorAll('[data-offline-reader] nav button')).find(b=>b.textContent==='Teacher guide').click()")
                        val sections = content.getJSONObject("guide").getJSONArray("background")
                        for (s in 0 until sections.length()) {
                            val paragraphs = sections.getJSONObject(s).getJSONArray("paragraphs")
                            for (p in 0 until paragraphs.length()) until("document.querySelector('[data-offline-reader]').textContent.includes(${JSONObject.quote(paragraphs.getString(p))})")
                        }
                    }
                    checkCase("$id: every saved slide presents with decoded local images") {
                        val data = invoke("open", JSONObject().put("id", "pack:$id:en:slides")) as JSONObject
                        val slides = data.getJSONObject("detail").getJSONObject("content").getJSONArray("slides")
                        js("Array.from(document.querySelectorAll('[data-offline-reader] nav button')).find(b=>b.textContent==='Slides').click()")
                        until("Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Present saved slides')")
                        js("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Present saved slides').click()")
                        for (s in 0 until slides.length()) {
                            until("document.querySelector('dialog[open] [data-slide-id]')?.getAttribute('data-slide-id')===${JSONObject.quote(slides.getJSONObject(s).getString("id"))}")
                            check(promise("(async()=>{const imgs=[...document.querySelectorAll('dialog[open] [data-slide-id] img')];await Promise.all(imgs.map(i=>i.decode()));return imgs.every(i=>i.naturalWidth>0&&i.currentSrc.startsWith('blob:'))})()") == true)
                            if (s + 1 < slides.length()) js("document.querySelector('dialog[open]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))")
                        }
                        js("document.querySelector('dialog[open]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
                        until("!document.querySelector('dialog[open]')")
                    }
                }
                back()
            }
            checkCase("saved file counts and logical bytes reconcile with the actual synthetic inventory") {
                val summary = invoke("saved") as JSONObject; val unique = mutableMapOf<String, Int>()
                for (n in 0 until inventories.length()) {
                    val assets = inventories.getJSONObject(n).getJSONArray("assets")
                    for (a in 0 until assets.length()) { val file = assets.getJSONObject(a); unique[file.getString("sha256")] = file.getInt("bytes") }
                }
                check(summary.getInt("complete") == 2 && summary.getInt("partial") == 0)
                check(summary.getInt("files") == unique.size && summary.getLong("logicalBytes") == unique.values.sum().toLong())
                report.put("savedSummary", summary.put("materials", summary.getJSONArray("materials").length()))
                if (phase == "save") {
                    val assets = counts.filterKeys { it.contains("/assets/") }
                    val byHash = assets.entries.groupBy { it.key.substringAfter("/assets/").substringBefore('?') }
                    check(byHash.values.all { entries -> entries.sumOf { it.value.get() } == 1 }) { "Duplicate content-hash fetch across packs" }
                    check(byHash.size == unique.size)
                } else check(counts.isEmpty()) { "Cold phase sent synthetic network traffic" }
            }
            report.put("passed", true)
            if (phase == "save") receipt.writeText(report.toString())
        } catch (e: Throwable) {
            report.put("failure", JSONObject().put("check", step).put("type", e.javaClass.simpleName).put("message", e.message?.take(160)))
        } finally {
            activity?.let { test.runOnMainSync { it.finish() } }
            OfflineSession.current = null; OfflineSession.generation.incrementAndGet() // Retain encrypted restore binding for the cold process.
            report.put("nativeTransport", "Process-local synthetic HTTPS responder; cold phase refuses before reading any bytes; no sockets")
                .put("deniedAttempts", denied.get()).put("requestCounts", JSONObject(counts.mapValues { it.value.get() }))
                .put("sampledHighPssKiB", highPss).put("limitations", "Reader component, not Expo navigation or external Save UI. No physical storage-full claim.")
        }
        return report
    }
}
