package expo.modules.hiraiavoice

import android.content.ContentProvider
import android.content.ContentValues
import android.content.res.AssetFileDescriptor
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.system.Os
import android.system.StructPollfd
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.io.RandomAccessFile
import kotlin.concurrent.thread

/** Supplies the contiguous PCM produced by the QVAC worker to the platform media player. */
class ProgressiveVoiceProvider : ContentProvider() {
    override fun onCreate() = true
    override fun getType(uri: Uri) = "audio/wav"

    override fun openAssetFile(uri: Uri, mode: String): AssetFileDescriptor {
        val id = uri.pathSegments.singleOrNull()
        if (mode != "r" || id == null || !ID.matches(id)) throw FileNotFoundException()
        val base = context?.cacheDir ?: throw FileNotFoundException()
        val completed = File(base, "qvac-speech/$id.wav")
        val partial = File(completed.path + ".part")
        val input = try {
            RandomAccessFile(partial, "r")
        } catch (_: FileNotFoundException) {
            RandomAccessFile(completed, "r")
        }
        try {
            val header = ByteArray(44)
            input.readFully(header)
            require(String(header, 0, 4, Charsets.US_ASCII) == "RIFF")
            require(String(header, 36, 4, Charsets.US_ASCII) == "data")
            var size = 0L
            for (i in 0..3) size = size or ((header[40 + i].toLong() and 255L) shl (8 * i))
            require(size in 2L..(22050L * 2 * 190))
            input.seek(0)
            val length = 44L + size
            val pipe = ParcelFileDescriptor.createReliablePipe()
            thread(name = "HiraiaVoiceRead", isDaemon = true) {
                try {
                    input.use { source ->
                        val sink = ParcelFileDescriptor.AutoCloseOutputStream(pipe[1])
                        val peer = arrayOf(StructPollfd().apply { fd = pipe[1].fileDescriptor })
                        val buffer = ByteArray(8192)
                        var sent = 0L
                        while (sent < length) {
                            val n = source.read(buffer, 0, minOf(buffer.size.toLong(), length - sent).toInt())
                            if (n > 0) {
                                sink.write(buffer, 0, n)
                                sent += n
                            } else {
                                // The completed file retains this inode after the atomic rename.
                                if (!partial.exists() && source.length() < length) throw IOException("Incomplete QVAC audio")
                                // POLLERR/HUP is reported even with an empty interest mask.
                                // A slow producer can continue until Stop closes the reader.
                                if (Os.poll(peer, 16) > 0) throw IOException("Voice player closed")
                            }
                        }
                        sink.close()
                    }
                } catch (e: Exception) {
                    // Closing the player mid-utterance closes the read end and wakes a blocked writer.
                    try { pipe[1].closeWithError(e.message ?: "Voice stream closed") } catch (_: IOException) {}
                }
            }
            // Media3 can obtain the declared length without seeking the pipe. It reads only
            // bytes delivered by the writer, including at decoder tile boundaries.
            return AssetFileDescriptor(pipe[0], 0, length)
        } catch (e: Exception) {
            input.close()
            throw e
        }
    }

    override fun openFile(uri: Uri, mode: String) = openAssetFile(uri, mode).parcelFileDescriptor
    override fun query(uri: Uri, projection: Array<out String>?, selection: String?,
                       selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = throw UnsupportedOperationException()
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = throw UnsupportedOperationException()
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) = throw UnsupportedOperationException()

    private companion object {
        val ID = Regex("[a-zA-Z0-9_-]{1,128}")
    }
}
