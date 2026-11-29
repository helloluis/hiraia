package expo.modules.hiraiamanagedconfig

import android.app.Activity
import android.app.Application
import android.os.Bundle

/** A process-local choice, not a stored login. Internal JS reloads retain it. */
internal object ProfileSession : Application.ActivityLifecycleCallbacks {
    @Volatile private var selected: String? = null
    private var registered = false

    @Synchronized fun register(application: Application) {
        if (!registered) {
            application.registerActivityLifecycleCallbacks(this)
            registered = true
        }
    }
    fun selectedProfile(): String? = selected
    fun confirm(id: String) { selected = id }
    override fun onActivityDestroyed(activity: Activity) {
        // Recents dismissal/Back can finish the task without killing its process.
        // Permission screens, rotations, Home and ordinary app switches are not closes.
        if (activity.javaClass.simpleName == "MainActivity" && activity.isFinishing && !activity.isChangingConfigurations) {
            selected = null
        }
    }
    override fun onActivityCreated(activity: Activity, state: Bundle?) {}
    override fun onActivityStarted(activity: Activity) {}
    override fun onActivityResumed(activity: Activity) {}
    override fun onActivityPaused(activity: Activity) {}
    override fun onActivityStopped(activity: Activity) {}
    override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) {}
}
