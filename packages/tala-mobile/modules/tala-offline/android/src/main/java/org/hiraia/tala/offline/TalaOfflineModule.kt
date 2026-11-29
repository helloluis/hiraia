package org.hiraia.tala.offline

import android.content.Intent
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.Executors

class TalaOfflineModule : Module() {
    private val work = Executors.newSingleThreadExecutor()
    override fun definition() = ModuleDefinition {
        Name("TalaOffline")
        AsyncFunction("open") { token: String?, language: String, promise: Promise ->
            val context = appContext.reactContext
            val activity = appContext.currentActivity
            if (context == null || activity == null) promise.reject("storage_unavailable", "storage_unavailable", null)
            else work.execute {
                try {
                    OfflineSession.establish(context, token, language)
                    activity.runOnUiThread {
                        activity.startActivity(Intent(activity, OfflineActivity::class.java))
                        promise.resolve(null)
                    }
                } catch (error: Exception) {
                    val code = if (error.message in setOf("access_denied", "storage_full", "storage_unavailable", "network_failed")) error.message!! else "storage_unavailable"
                    promise.reject(code, code, null)
                }
            }
        }
        Function("lock") { appContext.reactContext?.let { OfflineSession.lock(it) } }
        OnDestroy { work.shutdownNow() }
    }
}
