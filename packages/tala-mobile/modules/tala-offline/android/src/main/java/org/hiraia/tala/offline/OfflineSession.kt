package org.hiraia.tala.offline

import android.content.Context
import org.json.JSONObject
import java.io.IOException
import java.net.URL
import java.util.concurrent.atomic.AtomicLong
import javax.net.ssl.HttpsURLConnection

internal object OfflineSession {
    const val ORIGIN = "https://tala.hiraia.org"
    val generation = AtomicLong(0)
    @Volatile var current: Access? = null
    @Volatile var activity: OfflineActivity? = null
    data class Access(val scope: String, val token: String?, val language: String, val generation: Long)
    fun valid(access: Access) { if (current !== access || generation.get() != access.generation) fail("access_denied") }
    fun connection(path: String, token: String?): HttpsURLConnection {
        return (URL(ORIGIN + path).openConnection() as HttpsURLConnection).apply {
            instanceFollowRedirects = false; connectTimeout = 10000; readTimeout = 20000
            requestMethod = "GET"; setRequestProperty("Accept-Encoding", "identity")
            setRequestProperty("Cache-Control", "no-store")
            setRequestProperty("User-Agent", "Tala-Android-offline/1")
            if (token != null) setRequestProperty("Authorization", "Bearer $token")
        }
    }
    fun establish(context: Context, token: String?, language: String): Access {
        val revision = generation.incrementAndGet(); current = null
        activity?.runOnUiThread { activity?.finish() }
        if (language !in listOf("en", "fil") || token != null && (token.length !in 16..4096 || token.any { it.code < 33 })) fail("access_denied")
        val control = EncryptedFiles(context, "control")
        if (token == null) return Access("public", null, language, revision).also { if (generation.get() != revision) fail("access_denied"); current = it }
        val binding = sha(token.toByteArray())
        val prior = control.read("active")?.let { JSONObject(it) }
        var scope: String? = null
        var networkFailure = false
        val connection = connection("/api/v1/auth/me", token)
        try {
            val status = connection.responseCode
            if (status == 200) {
                val bytes = connection.inputStream.use { stream ->
                    val output = java.io.ByteArrayOutputStream(); val buffer = ByteArray(4096)
                    while (output.size() <= 65536) { val n = stream.read(buffer); if (n < 0) break; output.write(buffer, 0, n) }; output.toByteArray()
                }
                if (bytes.size > 65536) fail("access_denied")
                scope = OfflinePolicy.accountScope(JSONObject(bytes.toString(Charsets.UTF_8)).getJSONObject("user").getString("id"))
                if (scope == null) fail("access_denied")
            } else if (status >= 500) networkFailure = true
            else { control.remove("active"); fail("access_denied") }
        } catch (e: IOException) { networkFailure = true }
        finally { connection.disconnect() }
        if (networkFailure) scope = OfflinePolicy.resumeScope(binding, prior?.optString("binding"), prior?.optString("scope"))
        if (scope == null) fail("access_denied")
        synchronized(this) {
            if (generation.get() != revision) fail("access_denied")
            control.write("active", JSONObject().put("binding", binding).put("scope", scope).toString())
            return Access(scope, token, language, revision).also { current = it }
        }
    }
    fun lock(context: Context) {
        synchronized(this) { generation.incrementAndGet(); current = null; try { EncryptedFiles(context, "control").remove("active") } catch (_: Exception) { /* In-memory access is already revoked; logout removes SecureStore token. */ } }
        activity?.runOnUiThread { activity?.finish() }
    }
}
