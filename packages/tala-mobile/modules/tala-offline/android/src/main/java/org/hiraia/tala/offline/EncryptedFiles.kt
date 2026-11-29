package org.hiraia.tala.offline

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.system.Os
import android.system.OsConstants
import android.util.Base64
import java.io.File
import java.io.FileOutputStream
import java.security.KeyStore
import java.security.MessageDigest
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal fun fail(code: String): Nothing = throw IllegalStateException(code)
internal fun sha(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
internal fun b64(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)
internal fun un64(value: String) = Base64.decode(value, Base64.NO_WRAP)

/** No WebView cache, expiry or LRU. Each replace is checked, fsynced and atomic. */
internal class EncryptedFiles(context: Context, scope: String) {
    private val folder = File(context.noBackupFilesDir, "offline-materials/" + sha(scope.toByteArray())).apply {
        if (!isDirectory && !mkdirs()) fail("storage_unavailable")
    }
    private val alias = "tala-offline-" + sha(scope.toByteArray())
    private val key: SecretKey by lazy {
        synchronized(EncryptedFiles::class.java) {
            val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            (ks.getKey(alias, null) as? SecretKey) ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
                init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
                generateKey()
            }
        }
    }
    private fun name(key: String): File {
        if (key.toByteArray().size !in 1..180 || key.any { it.code < 32 }) fail("access_denied")
        return File(folder, Base64.encodeToString(key.toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING) + ".bin")
    }
    @Synchronized fun read(id: String): String? {
        val file = name(id); if (!file.exists()) return null
        if (!file.isFile || file.length() !in 29..2_000_000) fail("integrity_failed")
        val bytes = file.readBytes()
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
            cipher.updateAAD(id.toByteArray()); cipher.doFinal(bytes.copyOfRange(12, bytes.size)).toString(Charsets.UTF_8)
        } catch (e: Exception) { fail("integrity_failed") }
    }
    @Synchronized fun write(id: String, value: String) {
        val target = name(id); val bytes = value.toByteArray()
        if (bytes.size > 1_500_000) fail("invalid_metadata")
        if (folder.usableSpace < bytes.size + 131072L) fail("storage_full")
        val cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key)
        cipher.updateAAD(id.toByteArray()); val encrypted = cipher.iv + cipher.doFinal(bytes)
        val temp = File(folder, ".write-" + UUID.randomUUID())
        try {
            FileOutputStream(temp).use { it.write(encrypted); it.fd.sync() }
            Os.rename(temp.absolutePath, target.absolutePath)
            val directory = Os.open(folder.absolutePath, OsConstants.O_RDONLY, 0)
            try { Os.fsync(directory) } finally { Os.close(directory) }
        } catch (e: Exception) {
            if (folder.usableSpace < bytes.size + 131072L) fail("storage_full")
            fail("storage_unavailable")
        } finally { temp.delete() }
    }
    @Synchronized fun remove(id: String) { val file = name(id); if (file.exists() && !file.delete()) fail("storage_unavailable") }
    @Synchronized fun keys(prefix: String): List<String> = folder.listFiles().orEmpty().filter { it.name.endsWith(".bin") }.map {
        try { Base64.decode(it.name.removeSuffix(".bin"), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING).toString(Charsets.UTF_8) }
        catch (e: Exception) { fail("integrity_failed") }
    }.filter { it.startsWith(prefix) }
    fun available() = folder.usableSpace
}
