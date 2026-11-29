package org.hiraia.tala.offline

import android.app.Activity
import android.graphics.Insets
import android.os.Build
import android.view.View
import android.view.WindowInsets
import android.widget.FrameLayout

/** Keep the entire WebView viewport outside native bars/cutouts. This does not
 * depend on the installed WebView's CSS safe-area support or hide system UI. */
internal object OfflineInsets {
    internal data class Edges(val left: Int, val top: Int, val right: Int, val bottom: Int)
    internal data class Bounds(val left: Int, val top: Int, val width: Int, val height: Int)
    private data class Layout(val window: Bounds, val host: Bounds, val safe: Edges, val revision: Long)
    private data class Update(val remaining: WindowInsets, val layout: Layout)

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

    /** Zero only dimensions handled by the native safe viewport. Forward a new
     * update even when all handled dimensions become zero; never use CONSUMED.
     * Typed IME/gesture/other inset data remains unchanged on API 30+.
     * Before API 30, systemWindow combines bars and IME: the native padding
     * handles that combined overlap, so no unhandled combined overlap remains. */
    @Suppress("DEPRECATION")
    internal fun forWebView(insets: WindowInsets): WindowInsets {
        if (Build.VERSION.SDK_INT >= 30) {
            val handled = WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()
            return WindowInsets.Builder(insets).setInsets(handled, Insets.NONE)
                .setInsetsIgnoringVisibility(handled, Insets.NONE).setDisplayCutout(null).build()
        }
        if (Build.VERSION.SDK_INT >= 29) return WindowInsets.Builder(insets)
            .setSystemWindowInsets(Insets.NONE).setStableInsets(Insets.NONE).setDisplayCutout(null).build()
        // API 24-28 have no Builder or typed IME. Replace combined dimensions,
        // preserving the system-window dispatch flag, roundness and other data.
        val remaining = insets.replaceSystemWindowInsets(0, 0, 0, 0).consumeStableInsets()
        return if (Build.VERSION.SDK_INT >= 28) remaining.consumeDisplayCutout() else remaining
    }

    fun container(activity: Activity, web: View): FrameLayout {
        val host = FrameLayout(activity)
        host.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        var delivered: WindowInsets? = null
        var revision = 0L
        var forwarded: Layout? = null
        fun applyInsets(): Update? {
            val root = host.rootView
            // Root insets are the original window insets, even when legacy
            // decor has consumed some before dispatching to this container.
            val insets = host.rootWindowInsets ?: delivered ?: return null
            if (root.width <= 0 || root.height <= 0 || host.width <= 0 || host.height <= 0) return null
            val rootAt = IntArray(2); root.getLocationInWindow(rootAt)
            val hostAt = IntArray(2); host.getLocationInWindow(hostAt)
            val layout = Layout(Bounds(rootAt[0], rootAt[1], root.width, root.height),
                Bounds(hostAt[0], hostAt[1], host.width, host.height), safeInsets(insets), revision)
            val edges = padding(layout.window, layout.host, layout.safe)
            if (host.paddingLeft != edges.left || host.paddingTop != edges.top ||
                host.paddingRight != edges.right || host.paddingBottom != edges.bottom) {
                host.setPadding(edges.left, edges.top, edges.right, edges.bottom)
            }
            return Update(forWebView(insets), layout)
        }
        host.setOnApplyWindowInsetsListener { _, insets ->
            delivered = insets
            revision++
            // Before the first layout, defer zeroing until padding is applied.
            val update = applyInsets()
            forwarded = update?.layout
            update?.remaining ?: insets
        }
        host.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            // Covers initial layout, rotation and a decor-fit change. Deliver
            // zero/removal updates as well so the WebView cannot keep old gaps.
            applyInsets()?.let {
                // A child may request layout while applying insets. Avoid a
                // redispatch loop when neither geometry nor dispatch changed.
                if (forwarded != it.layout) {
                    forwarded = it.layout
                    web.dispatchApplyWindowInsets(it.remaining)
                }
            }
        }
        host.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(view: View) { view.requestApplyInsets() }
            override fun onViewDetachedFromWindow(view: View) { delivered = null; forwarded = null }
        })
        return host
    }
}
