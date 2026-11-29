package org.hiraia.tala.offline

import android.app.Activity
import android.os.Build
import android.view.View
import android.view.WindowInsets
import android.widget.FrameLayout

/** Keep the entire WebView viewport outside native bars/cutouts. This does not
 * depend on the installed WebView's CSS safe-area support or hide system UI. */
internal object OfflineInsets {
    internal data class Edges(val left: Int, val top: Int, val right: Int, val bottom: Int)
    internal data class Bounds(val left: Int, val top: Int, val width: Int, val height: Int)

    internal fun union(a: Edges, b: Edges) = Edges(
        maxOf(a.left, b.left), maxOf(a.top, b.top), maxOf(a.right, b.right), maxOf(a.bottom, b.bottom))

    /** Insets and bounds are in the same window coordinate space. On older
     * hosts the decor may already fit content inside a bar: subtract that fit
     * instead of padding a second time. Never add to the previous padding. */
    internal fun padding(window: Bounds, host: Bounds, safe: Edges): Edges {
        val left = (window.left + safe.left - host.left).coerceIn(0, host.width)
        val top = (window.top + safe.top - host.top).coerceIn(0, host.height)
        return Edges(left, top,
            (host.left + host.width - (window.left + window.width - safe.right)).coerceIn(0, host.width - left),
            (host.top + host.height - (window.top + window.height - safe.bottom)).coerceIn(0, host.height - top))
    }

    @Suppress("DEPRECATION")
    private fun safeInsets(insets: WindowInsets): Edges {
        if (Build.VERSION.SDK_INT >= 30) {
            val value = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            return Edges(value.left, value.top, value.right, value.bottom)
        }
        val bars = Edges(insets.systemWindowInsetLeft, insets.systemWindowInsetTop,
            insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
        if (Build.VERSION.SDK_INT < 28) return bars
        val cutout = insets.displayCutout ?: return bars
        return union(bars, Edges(cutout.safeInsetLeft, cutout.safeInsetTop, cutout.safeInsetRight, cutout.safeInsetBottom))
    }

    fun container(activity: Activity, web: View): FrameLayout {
        val host = FrameLayout(activity)
        host.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        var delivered: WindowInsets? = null
        fun applyInsets() {
            val root = host.rootView
            // Root insets are the original window insets, even when legacy
            // decor has consumed some before dispatching to this container.
            val insets = host.rootWindowInsets ?: delivered ?: return
            if (root.width <= 0 || root.height <= 0 || host.width <= 0 || host.height <= 0) return
            val rootAt = IntArray(2); root.getLocationInWindow(rootAt)
            val hostAt = IntArray(2); host.getLocationInWindow(hostAt)
            val edges = padding(Bounds(rootAt[0], rootAt[1], root.width, root.height),
                Bounds(hostAt[0], hostAt[1], host.width, host.height), safeInsets(insets))
            if (host.paddingLeft != edges.left || host.paddingTop != edges.top ||
                host.paddingRight != edges.right || host.paddingBottom != edges.bottom) {
                host.setPadding(edges.left, edges.top, edges.right, edges.bottom)
            }
        }
        host.setOnApplyWindowInsetsListener { _, insets ->
            delivered = insets
            applyInsets()
            // Preserve IME/other insets for the WebView. Its native bounds now
            // exclude the bars; no CSS padding or second overlay is introduced.
            insets
        }
        host.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> applyInsets() }
        host.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(view: View) { view.requestApplyInsets() }
            override fun onViewDetachedFromWindow(view: View) { delivered = null }
        })
        return host
    }
}
