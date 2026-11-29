package org.hiraia.tala.offline

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.webkit.*
import android.net.Uri
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/** The bridge never coexists with a remote document, iframe or arbitrary file URL. */
class OfflineActivity : Activity() {
    private lateinit var web: WebView
    private var bridge: OfflineBridge? = null
    private var save: CompletableFuture<Uri?>? = null
    private val origin = "https://offline.tala.invalid"
    private val types = mapOf("index.html" to "text/html", "app.js" to "application/javascript", "app.css" to "text/css",
        "fraunces-semibold.woff2" to "font/woff2", "tala-slide-sans-regular.woff2" to "font/woff2",
        "tala-slide-sans-bold.woff2" to "font/woff2", "tala-slide-serif-bold.woff2" to "font/woff2")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val access = OfflineSession.current ?: run { finish(); return }
        OfflineSession.valid(access); OfflineSession.activity = this
        cacheDir.listFiles()?.filter { it.name.startsWith("tala-export-") }?.forEach { it.delete() }
        web = WebView(this)
        web.settings.apply {
            javaScriptEnabled = true; domStorageEnabled = true
            allowFileAccess = false; allowContentAccess = false
            @Suppress("DEPRECATION") setAllowFileAccessFromFileURLs(false)
            @Suppress("DEPRECATION") setAllowUniversalAccessFromFileURLs(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptCanOpenWindowsAutomatically = false; setSupportMultipleWindows(false)
            cacheMode = WebSettings.LOAD_NO_CACHE; blockNetworkLoads = true
            mediaPlaybackRequiresUserGesture = true
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        bridge = OfflineBridge(this, access); web.addJavascriptInterface(bridge!!, "TalaNative")
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) { request.deny() }
            override fun onCreateWindow(view: WebView?, dialog: Boolean, gesture: Boolean, message: android.os.Message?) = false
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                val name = OfflinePolicy.bundledAsset(request.method, request.url.toString()) ?: return denied()
                return try {
                    WebResourceResponse(types.getValue(name), "UTF-8", 200, "OK", mapOf(
                        "Content-Security-Policy" to "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
                        "Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff"), assets.open("tala-offline/$name"))
                } catch (e: Exception) { denied() }
            }
            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: android.net.http.SslError) { handler.cancel() }
        }
        web.setDownloadListener { _, _, _, _, _ -> /* Only the explicit verified copy flow may export. */ }
        setContentView(OfflineInsets.container(this, web)); web.loadUrl("$origin/")
    }
    private fun denied() = WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(ByteArray(0)))
    internal fun reply(id: String, result: JSONObject) {
        if (!id.matches(Regex("[0-9]{1,12}"))) return
        runOnUiThread { if (!isFinishing && !isDestroyed) web.evaluateJavascript("window.__talaReply(${JSONObject.quote(id)},${result});", null) }
    }
    internal fun saveCopy(file: File, name: String, access: OfflineSession.Access): Boolean {
        val future = CompletableFuture<Uri?>(); if (save != null) fail("invalid_operation"); save = future
        runOnUiThread {
            startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = if (name.endsWith(".pdf")) "application/pdf" else "application/vnd.openxmlformats-officedocument.presentationml.presentation"
                putExtra(Intent.EXTRA_TITLE, name)
            }, 3107)
        }
        try {
            val uri = future.get(3, TimeUnit.MINUTES) ?: return false
            OfflineSession.valid(access)
            // CREATE_DOCUMENT creates a separate document; no existing-file picker or overwrite path.
            contentResolver.openOutputStream(uri, "w")?.use { target -> file.inputStream().use { source ->
                val chunk = ByteArray(65536)
                while (true) {
                    OfflineSession.valid(access)
                    val count = source.read(chunk); if (count < 0) break
                    target.write(chunk, 0, count)
                }
                target.flush()
            } } ?: fail("storage_unavailable")
            return true
        } finally { save = null }
    }
    @Deprecated("Android callback") override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        super.onActivityResult(request, result, data)
        if (request == 3107) save?.complete(if (result == RESULT_OK) data?.data else null)
    }
    override fun onDestroy() {
        save?.complete(null); bridge?.close(); bridge = null
        if (::web.isInitialized) { web.removeJavascriptInterface("TalaNative"); web.stopLoading(); web.destroy() }
        if (OfflineSession.activity === this) OfflineSession.activity = null
        super.onDestroy()
    }
}
