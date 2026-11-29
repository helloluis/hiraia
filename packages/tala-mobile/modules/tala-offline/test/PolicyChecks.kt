package org.hiraia.tala.offline
fun main() {
    var checked=0
    fun allows(s:String) { check(OfflinePolicy.assetPath(s)==s);checked++ }
    fun denies(s:String) { check(runCatching { OfflinePolicy.assetPath(s) }.isFailure) { "Accepted hostile path" };checked++ }
    val pack="/api/v1/packs/offline/sci26-g5-t2-w10"
    val asset="$pack/assets/${"a".repeat(64)}?lang=en"
    allows("/api/v1/packs/index?subject=science");allows("$pack?lang=fil");allows(asset);allows("$asset&encoding=gzip");allows("$asset&offset=65536")
    for(s in listOf("https://tala.hiraia.org$asset","//host$asset","file:///secret","javascript:alert(1)","/api/v1/auth/me","/api/v1/sync/pull","$asset#hash","$asset&lang=fil","$asset&offset=-1","$asset&offset=999999999","$asset&encoding=br","$asset&encoding=gzip&offset=1","$pack?lang=en&token=private","/api/v1/packs/index?subject=science&url=https://evil.invalid","/api/v1/packs/offline/%2e%2e?lang=en"))denies(s)
    check(OfflinePolicy.key("alice","alice/chunks/abc/0")=="alice/chunks/abc/0");checked++
    for(k in listOf("bob/chunks/abc/0","alice/../../secret","/etc/passwd","alice/credentials/token","alice/materials/"+"a".repeat(180))){check(runCatching { OfflinePolicy.key("alice",k) }.isFailure);checked++}
    val local="https://offline.tala.invalid"
    for (p in listOf("/", "/index.html", "/app.js", "/app.css", "/tala-slide-sans-bold.woff2")) {
        check(OfflinePolicy.bundledAsset("GET",local+p)!=null); checked++
    }
    for (url in listOf("https://tala.hiraia.org/", "http://offline.tala.invalid/", "file:///android_asset/tala-offline/index.html", "content://secret", "$local:443/", "$local.evil.invalid/", "https://user@offline.tala.invalid/", "$local/app.js?x=1", "$local/#x", "$local/../app.js", "$local/%61pp.js", "$local/private.bin", "javascript:alert(1)")) {
        check(OfflinePolicy.bundledAsset("GET",url)==null); checked++
    }
    check(OfflinePolicy.bundledAsset("POST",local+"/")==null);checked++
    val who="00000000-0000-4000-8000-000000000001"; val binding="a".repeat(64)
    check(OfflinePolicy.resumeScope(binding,binding,who)==who);checked++
    for ((prior,user) in listOf(null to who, "b".repeat(64) to who, binding to "public", binding to "../other", binding to null)) {
        check(OfflinePolicy.resumeScope(binding,prior,user)==null);checked++
    }
    println("PASS $checked Android bridge boundary cases (JVM only)")
}
