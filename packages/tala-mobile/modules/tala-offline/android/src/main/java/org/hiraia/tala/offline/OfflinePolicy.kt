package org.hiraia.tala.offline

/** Pure boundary logic shared by the live bridge and JVM negative controls. */
internal object OfflinePolicy {
    private val account = Regex("[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}")
    fun accountScope(value: String?) = value?.takeIf { account.matches(it) }
    fun resumeScope(binding: String, previousBinding: String?, previousScope: String?) =
        if (binding.matches(Regex("[a-f0-9]{64}")) && binding == previousBinding) accountScope(previousScope) else null
    fun bundledAsset(method: String, url: String): String? = try {
        val uri = java.net.URI(url)
        val name = if (uri.rawPath == "/") "index.html" else uri.rawPath?.removePrefix("/")
        val names = setOf("index.html", "app.js", "app.css", "fraunces-semibold.woff2", "tala-slide-sans-regular.woff2", "tala-slide-sans-bold.woff2", "tala-slide-serif-bold.woff2")
        if (method == "GET" && uri.scheme == "https" && uri.rawAuthority == "offline.tala.invalid" &&
            uri.rawQuery == null && uri.rawFragment == null && name in names) name else null
    } catch (_: Exception) { null }
    fun key(scope: String, value: String): String {
        if (!value.startsWith(scope + "/") || value.length > 180 ||
            !value.removePrefix(scope + "/").matches(Regex("(chunks|complete|materials|pending|inventories|catalogues|jobs)/[A-Za-z0-9%._:/-]*"))) throw IllegalArgumentException("access_denied")
        return value
    }
    fun assetPath(value: String): String {
        val uri = java.net.URI(value)
        if (uri.isAbsolute || uri.rawFragment != null || uri.rawAuthority != null || uri.rawPath != uri.path) throw IllegalArgumentException("access_denied")
        val path = uri.path
        val pack = "(sci26|math26)-g(3|4|5|6|7|8|9|10)-t[1-3]-w[0-9]{2}"
        val asset = path.matches(Regex("/api/v1/packs/offline/$pack/assets/[a-f0-9]{64}"))
        val inventory = path.matches(Regex("/api/v1/packs/offline/$pack"))
        if (!asset && !inventory && path != "/api/v1/packs/index") throw IllegalArgumentException("access_denied")
        val pairs = (uri.rawQuery ?: "").split('&').map { it.split('=') }
        if (pairs.any { it.size != 2 } || pairs.map { it[0] }.toSet().size != pairs.size) throw IllegalArgumentException("access_denied")
        val query = pairs.associate { it[0] to it[1] }
        if (path.endsWith("/index")) { if (query.keys != setOf("subject") || query["subject"] !in listOf("science", "mathematics")) throw IllegalArgumentException("access_denied") }
        else {
            if (query["lang"] !in listOf("en", "fil") || query.keys.any { it !in if (asset) listOf("lang", "offset", "encoding") else listOf("lang") }) throw IllegalArgumentException("access_denied")
            if (query.containsKey("offset") && (query["offset"]?.toLongOrNull() ?: -1) !in 0..134217728L) throw IllegalArgumentException("access_denied")
            if (query["encoding"] == "gzip" && query.getOrDefault("offset", "0") != "0") throw IllegalArgumentException("access_denied")
            if (query.containsKey("encoding") && query["encoding"] !in listOf("gzip", "identity")) throw IllegalArgumentException("access_denied")
        }
        return value
    }
}
