package org.hiraia.tala.offline

import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.Semaphore
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HttpsURLConnection

internal class OfflineBridge(private val activity: OfflineActivity, private val access: OfflineSession.Access) {
    private val files = EncryptedFiles(activity, access.scope)
    private val work = Executors.newFixedThreadPool(3)
    private val capacity = Semaphore(16)
    private val fetchSlots = Semaphore(4)
    private val exportSlot = Semaphore(1)
    private val hashSlots = Semaphore(8)
    private val closed = AtomicBoolean(false)
    private data class Stream(val connection: HttpsURLConnection, val input: InputStream, var bytes: Long = 0)
    private val streams = ConcurrentHashMap<String, Stream>()
    private data class Export(val file: File, val output: FileOutputStream, val bytes: Int, val hash: String,
        val name: String, val digest: MessageDigest = MessageDigest.getInstance("SHA-256"), var written: Int = 0)
    private val exports = ConcurrentHashMap<String, Export>()
    private data class HashState(val digest: MessageDigest = MessageDigest.getInstance("SHA-256"), var bytes: Long = 0)
    private val hashes = ConcurrentHashMap<String, HashState>()
    private fun active() { if (closed.get()) fail("cancelled"); OfflineSession.valid(access) }
    private fun key(value: String) = OfflinePolicy.key(access.scope, value)
    private fun assetPath(value: String) = OfflinePolicy.assetPath(value)
    @JavascriptInterface fun request(raw: String) {
        if (closed.get() || raw.length > 2_000_000 || !capacity.tryAcquire()) return
        try { work.execute {
            var id = ""
            try {
                active(); val value = JSONObject(raw); id = value.getString("id")
                if (!id.matches(Regex("[0-9]{1,12}"))) fail("invalid_operation")
                val result = call(value.getString("action"), value.optJSONObject("input") ?: JSONObject())
                active(); activity.reply(id, JSONObject().put("ok", true).put("value", result ?: JSONObject.NULL))
            } catch (e: Exception) {
                val allowed = setOf("access_denied", "storage_full", "storage_unavailable", "integrity_failed", "invalid_metadata", "invalid_operation", "network_failed", "cancelled")
                activity.reply(id, JSONObject().put("ok", false).put("code", if (e.message in allowed) e.message else "storage_unavailable"))
            } finally { capacity.release() }
        } } catch (_: RejectedExecutionException) { capacity.release() } // Activity closed while this call was queued.
    }
    private fun call(action: String, input: JSONObject): Any? {
        active()
        when (action) {
            "identity" -> return JSONObject().put("scope", access.scope).put("language", access.language)
            "key" -> synchronized(files) {
                var stored = files.read("reader-key")
                if (stored == null) { stored = b64(ByteArray(32).also { SecureRandom().nextBytes(it) }); files.write("reader-key", stored) }
                return stored
            }
            "get" -> return files.read(key(input.getString("key")))
            "set" -> { val k = key(input.getString("key")); val v = input.getString("value"); active(); files.write(k, v); active(); return null }
            "remove" -> { files.remove(key(input.getString("key"))); return null }
            "keys" -> return JSONArray(files.keys(key(input.getString("prefix"))))
            "available" -> return files.available()
            "hashBegin" -> {
                if (!hashSlots.tryAcquire()) fail("invalid_operation")
                val id = UUID.randomUUID().toString()
                try { synchronized(hashes) { active(); hashes[id] = HashState() }; return id }
                catch (e: Exception) { hashSlots.release(); throw e }
            }
            "hashUpdate" -> {
                val h = hashes[input.getString("id")] ?: fail("invalid_operation")
                val bytes = un64(input.getString("bytes"))
                synchronized(h) {
                    active()
                    if (bytes.size !in 1..65536 || h.bytes + bytes.size > 134217728L) fail("invalid_metadata")
                    h.digest.update(bytes); h.bytes += bytes.size
                }; return null
            }
            "hashFinish" -> {
                val id = input.getString("id"); val h = hashes[id] ?: fail("invalid_operation")
                try { synchronized(h) { active(); return h.digest.digest().joinToString("") { "%02x".format(it) } } }
                finally { closeHash(id) }
            }
            "hashClose" -> { closeHash(input.getString("id")); return null }
            "fetchOpen" -> {
                val path = assetPath(input.getString("path"))
                if (!fetchSlots.tryAcquire()) fail("network_failed")
                var handedOff = false
                var connection: HttpsURLConnection? = null
                try {
                    connection = OfflineSession.connection(path, access.token)
                    val status = connection.responseCode
                    if (status in 300..399 || connection.contentLengthLong > 134217728L) fail("network_failed")
                    val headers = JSONObject()
                    for (name in listOf("Content-Type", "Content-Encoding", "Content-Length", "Cache-Control")) connection.getHeaderField(name)?.let { headers.put(name, it) }
                    if (status !in 200..299) { connection.disconnect(); return JSONObject().put("status", status).put("headers", headers) }
                    val id = UUID.randomUUID().toString(); val stream = Stream(connection, connection.inputStream)
                    synchronized(streams) { active(); streams[id] = stream; handedOff = true }
                    return JSONObject().put("id", id).put("status", status).put("headers", headers)
                } catch (e: Exception) { connection?.disconnect(); fail("network_failed") }
                finally { if (!handedOff) fetchSlots.release() }
            }
            "fetchRead" -> {
                val id = input.getString("id"); val stream = streams[id] ?: fail("network_failed")
                synchronized(stream) {
                    val bytes = ByteArray(65536)
                    try {
                        val n = stream.input.read(bytes)
                        if (n < 0) { closeStream(id); return null }
                        stream.bytes += n; if (stream.bytes > 134217728L) fail("integrity_failed")
                        active(); return b64(bytes.copyOf(n))
                    } catch (e: Exception) { closeStream(id); throw e }
                }
            }
            "fetchClose" -> { closeStream(input.getString("id")); return null }
            "exportBegin" -> {
                val name = input.getString("name"); val bytes = input.getInt("bytes"); val hash = input.getString("hash")
                if (!name.matches(Regex("[A-Za-z0-9][A-Za-z0-9._-]{0,180}\\.(pdf|pptx)")) || bytes !in 1..134217728 || !hash.matches(Regex("[a-f0-9]{64}"))) fail("invalid_metadata")
                if (files.available() < bytes + 131072L) fail("storage_full")
                if (!exportSlot.tryAcquire()) fail("invalid_operation")
                val id = UUID.randomUUID().toString(); val file = File(activity.cacheDir, "tala-export-$id")
                var output: FileOutputStream? = null
                try {
                    output = FileOutputStream(file)
                    synchronized(exports) { active(); exports[id] = Export(file, output, bytes, hash, name) }
                    return id
                } catch (e: Exception) { output?.close(); file.delete(); exportSlot.release(); throw e }
            }
            "exportWrite" -> {
                val e = exports[input.getString("id")] ?: fail("invalid_operation")
                synchronized(e) {
                    val bytes = un64(input.getString("bytes"))
                    if (bytes.size !in 1..65536 || e.written + bytes.size > e.bytes) fail("integrity_failed")
                    e.output.write(bytes); e.digest.update(bytes); e.written += bytes.size
                }; return null
            }
            "exportFinish" -> {
                val id = input.getString("id"); val e = exports[id] ?: fail("invalid_operation")
                try {
                    synchronized(e) {
                        e.output.fd.sync(); e.output.close()
                        if (e.written != e.bytes || e.digest.digest().joinToString("") { "%02x".format(it) } != e.hash) fail("integrity_failed")
                    }
                    active(); return activity.saveCopy(e.file, e.name, access)
                } finally { closeExport(id) }
            }
            "exportCancel" -> { closeExport(input.getString("id")); return null }
            "close" -> { activity.runOnUiThread { activity.finish() }; return null }
            else -> fail("invalid_operation")
        }
    }
    private fun closeStream(id: String) { streams.remove(id)?.let { try { it.input.close() } finally { it.connection.disconnect(); fetchSlots.release() } } }
    private fun closeExport(id: String) { exports.remove(id)?.let { try { synchronized(it) { it.output.close(); it.file.delete() } } finally { exportSlot.release() } } }
    private fun closeHash(id: String) { hashes.remove(id)?.let { synchronized(it) { it.digest.reset() }; hashSlots.release() } }
    fun close() {
        if (!closed.compareAndSet(false, true)) return
        synchronized(streams) { streams.keys.toList() }.forEach { runCatching { closeStream(it) } }
        synchronized(exports) { exports.keys.toList() }.forEach { runCatching { closeExport(it) } }
        synchronized(hashes) { hashes.keys.toList() }.forEach { closeHash(it) }
        work.shutdownNow()
    }
}
