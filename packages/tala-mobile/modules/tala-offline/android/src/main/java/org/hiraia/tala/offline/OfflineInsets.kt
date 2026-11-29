package org.hiraia.tala.offline

import android.app.Activity
import android.graphics.Insets
import android.os.Build
import android.os.SystemClock
import android.view.View
import android.view.WindowInsets
import android.widget.FrameLayout

/** Keep the entire WebView viewport outside native bars/cutouts. This does not
 * depend on the installed WebView's CSS safe-area support or hide system UI. */
internal object OfflineInsets {
    internal data class Edges(val left: Int, val top: Int, val right: Int, val bottom: Int)
    internal data class Bounds(val left: Int, val top: Int, val width: Int, val height: Int)
    private data class Layout(val window: Bounds, val host: Bounds, val safe: Edges, val revision: Long)
    private data class Update(val original: WindowInsets, val layout: Layout)
    internal data class Geometry(val bounds: Bounds, val measuredWidth: Int, val measuredHeight: Int,
        val padding: Edges, val layoutRequested: Boolean, val laidOut: Boolean)
    internal data class Observation(val atUptimeMs: Long, val event: String, val generation: Long,
        val revision: Long, val attached: Boolean, val inLayout: Boolean,
        val host: Geometry, val web: Geometry, val safe: Edges?)
    internal data class Diagnostics(val insetCallbacks: Long, val layoutCallbacks: Long,
        val corrections: Long, val paddingWrites: Long, val pending: Boolean,
        val lastApplied: Edges?, val observations: List<Observation>)
    private class Host(activity: Activity) : FrameLayout(activity) {
        var inspect: (() -> Diagnostics)? = null
    }

    /** Test-side native observation only: no renderer bridge or content data. */
    internal fun diagnostics(web: View): Diagnostics? = (web.parent as? Host)?.inspect?.invoke()

    private fun geometry(view: View): Geometry {
        val at = IntArray(2); view.getLocationInWindow(at)
        return Geometry(Bounds(at[0], at[1], view.width, view.height),
            view.measuredWidth, view.measuredHeight,
            Edges(view.paddingLeft, view.paddingTop, view.paddingRight, view.paddingBottom),
            view.isLayoutRequested, view.isLaidOut)
    }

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
        val host = Host(activity)
        host.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        var delivered: WindowInsets? = null
        var revision = 0L
        var forwarded: Layout? = null
        var generation = 0L
        var pending: Runnable? = null
        var postedTarget: Layout? = null
        var insetCallbacks = 0L; var layoutCallbacks = 0L
        var corrections = 0L; var paddingWrites = 0L
        var lastApplied: Edges? = null
        val observations = ArrayDeque<Observation>()
        fun readInsets(): Update? {
            val root = host.rootView
            // Root insets are the original window insets, even when legacy
            // decor has consumed some before dispatching to this container.
            val insets = host.rootWindowInsets ?: delivered ?: return null
            if (root.width <= 0 || root.height <= 0 || host.width <= 0 || host.height <= 0) return null
            val rootAt = IntArray(2); root.getLocationInWindow(rootAt)
            val hostAt = IntArray(2); host.getLocationInWindow(hostAt)
            val layout = Layout(Bounds(rootAt[0], rootAt[1], root.width, root.height),
                Bounds(hostAt[0], hostAt[1], host.width, host.height), safeInsets(insets), revision)
            return Update(insets, layout)
        }
        fun record(event: String, update: Update? = null) {
            if (observations.size == 16) observations.removeFirst()
            observations.addLast(Observation(SystemClock.uptimeMillis(), event, generation, revision,
                host.isAttachedToWindow, host.isInLayout, geometry(host), geometry(web), update?.layout?.safe))
        }
        host.inspect = { Diagnostics(insetCallbacks, layoutCallbacks, corrections, paddingWrites,
            pending != null, lastApplied, observations.toList()) }
        fun fits(update: Update): Boolean {
            val edges = padding(update.layout.window, update.layout.host, update.layout.safe)
            val width = host.width - edges.left - edges.right
            val height = host.height - edges.top - edges.bottom
            return host.paddingLeft == edges.left && host.paddingTop == edges.top &&
                host.paddingRight == edges.right && host.paddingBottom == edges.bottom &&
                web.left == edges.left && web.top == edges.top && web.width == width && web.height == height &&
                web.measuredWidth == width && web.measuredHeight == height
        }
        fun applyOutsideLayout(update: Update) {
            check(!host.isInLayout)
            val edges = padding(update.layout.window, update.layout.host, update.layout.safe)
            if (host.paddingLeft != edges.left || host.paddingTop != edges.top ||
                host.paddingRight != edges.right || host.paddingBottom != edges.bottom) {
                host.setPadding(edges.left, edges.top, edges.right, edges.bottom)
                paddingWrites++
            }
            lastApplied = edges
            // A previous padding write may already equal the target while the
            // child still has its old measurement/frame. Do not let that no-op
            // setter strand the required ordinary measure/layout traversal.
            if (!fits(update)) { web.requestLayout(); host.requestLayout() }
            record("applied-outside-layout", update)
        }
        fun forwardIfReady(update: Update): Boolean {
            if (!fits(update)) return false
            postedTarget = null
            if (forwarded != update.layout) {
                forwarded = update.layout
                web.dispatchApplyWindowInsets(forWebView(update.original))
            }
            return true
        }
        fun postCorrection(update: Update) {
            // Only a real geometry mismatch may schedule work. Repeated
            // callbacks for an unchanged unsuccessful target do not self-loop.
            val target = update.layout.copy(revision = 0)
            if (!host.isAttachedToWindow || fits(update) || pending != null || postedTarget == target) return
            val epoch = generation
            val task = object : Runnable {
                override fun run() {
                    if (pending !== this) return
                    pending = null
                    if (epoch != generation || !host.isAttachedToWindow) return
                    val latest = readInsets() ?: return
                    if (host.isInLayout) { record("still-in-layout", latest); return }
                    if (!fits(latest)) {
                        postedTarget = latest.layout.copy(revision = 0)
                        corrections++
                        applyOutsideLayout(latest)
                    }
                    forwardIfReady(latest)
                    record("posted-correction", latest)
                }
            }
            pending = task
            if (!host.post(task)) pending = null
        }
        host.setOnApplyWindowInsetsListener { _, insets ->
            delivered = insets
            revision++
            insetCallbacks++
            val update = readInsets()
            if (update != null && host.isAttachedToWindow) {
                // Normal inset dispatch precedes measure/layout. If dispatch
                // occurs during layout, use the same outside-layout fallback.
                if (!host.isInLayout) applyOutsideLayout(update) else postCorrection(update)
            }
            record("insets-dispatch", update)
            if (update != null && fits(update)) {
                forwarded = update.layout
                forWebView(update.original)
            } else {
                // Do not tell WebView that overlap is handled before its
                // actual viewport has been measured and placed safely.
                forwarded = null
                insets
            }
        }
        host.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            layoutCallbacks++
            readInsets()?.let {
                // View.layout clears FORCE_LAYOUT after this listener. An
                // inline padding/requestLayout here can therefore be lost.
                // Observe only; perform any correction in a later callback.
                if (!forwardIfReady(it)) postCorrection(it)
                record("layout-observed", it)
            }
        }
        host.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(view: View) {
                generation++; postedTarget = null
                view.requestApplyInsets()
                readInsets()?.let { postCorrection(it) }
                record("attached")
            }
            override fun onViewDetachedFromWindow(view: View) {
                generation++
                pending?.let { view.removeCallbacks(it) }; pending = null
                delivered = null; forwarded = null; postedTarget = null
                record("detached")
            }
        })
        return host
    }
}
