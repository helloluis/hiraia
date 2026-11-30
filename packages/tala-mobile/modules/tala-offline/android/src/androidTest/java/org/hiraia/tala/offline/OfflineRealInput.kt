package org.hiraia.tala.offline

import android.app.Instrumentation
import android.os.Build
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener

/** Disposable-test input only. JavaScript observes geometry; it never clicks,
 * scrolls, dispatches events or changes fullscreen. All gestures reach Android. */
internal class OfflineRealInput(
    private val test: Instrumentation,
    private val view: () -> WebView,
    private val read: (String) -> String,
    private val record: (JSONObject) -> Unit,
) {
    private var attempt = 0
    private data class Screen(val web: IntArray, val window: IntArray, val bars: IntArray,
        val cutout: IntArray, val insetsAvailable: Boolean, val insetSource: String,
        val nativeLayout: JSONObject)
    internal companion object {
        fun pointInsideInset(x: Float, y: Float, frame: IntArray, edges: IntArray): Boolean =
            x >= frame[0] && y >= frame[1] && x < frame[0] + frame[2] && y < frame[1] + frame[3] &&
                (x < frame[0] + edges[0] || y < frame[1] + edges[1] ||
                    x >= frame[0] + frame[2] - edges[2] || y >= frame[1] + frame[3] - edges[3])
    }
    @Suppress("DEPRECATION")
    private fun screen(): Screen {
        lateinit var result: Screen
        test.runOnMainSync {
            val web = view(); val root = web.rootView
            fun bounds(v: android.view.View): IntArray {
                val p = IntArray(2); v.getLocationOnScreen(p)
                return intArrayOf(p[0], p[1], v.width, v.height)
            }
            val insets = web.rootWindowInsets
            var bars = IntArray(4); var cutout = IntArray(4)
            if (insets != null) {
                if (Build.VERSION.SDK_INT >= 30) {
                    val b = insets.getInsets(WindowInsets.Type.systemBars())
                    val c = insets.getInsets(WindowInsets.Type.displayCutout())
                    bars = intArrayOf(b.left, b.top, b.right, b.bottom)
                    cutout = intArrayOf(c.left, c.top, c.right, c.bottom)
                } else {
                    bars = intArrayOf(insets.systemWindowInsetLeft, insets.systemWindowInsetTop,
                        insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
                    if (Build.VERSION.SDK_INT >= 28) insets.displayCutout?.let {
                        cutout = intArrayOf(it.safeInsetLeft, it.safeInsetTop, it.safeInsetRight, it.safeInsetBottom)
                    }
                }
            }
            result = Screen(bounds(web), bounds(root), bars, cutout, insets != null,
                if (Build.VERSION.SDK_INT >= 30) "typed systemBars and displayCutout" else "legacy systemWindow (may include IME) and displayCutout",
                JSONObject().put("coordinateSpace", "screen").put("host", viewLayout(web.parent as? View))
                    .put("webView", viewLayout(web)).put("insetHelper", helperDiagnostics(web)))
        }
        return result
    }
    private fun boundsJson(v: IntArray) = JSONObject().put("left", v[0]).put("top", v[1]).put("width", v[2]).put("height", v[3])
    private fun edgesJson(v: IntArray) = JSONObject().put("left", v[0]).put("top", v[1]).put("right", v[2]).put("bottom", v[3])
    private fun viewLayout(view: View?): Any {
        if (view == null) return JSONObject.NULL
        val at = IntArray(2); view.getLocationOnScreen(at)
        return JSONObject().put("bounds", boundsJson(intArrayOf(at[0], at[1], view.width, view.height)))
            .put("measuredWidth", view.measuredWidth).put("measuredHeight", view.measuredHeight)
            .put("padding", edgesJson(intArrayOf(view.paddingLeft, view.paddingTop, view.paddingRight, view.paddingBottom)))
            .put("isLayoutRequested", view.isLayoutRequested).put("isLaidOut", view.isLaidOut)
    }
    private fun helperDiagnostics(web: View): Any {
        val value = OfflineInsets.diagnostics(web) ?: return JSONObject.NULL
        fun edges(e: OfflineInsets.Edges?) = e?.let { edgesJson(intArrayOf(it.left, it.top, it.right, it.bottom)) } ?: JSONObject.NULL
        fun geometry(g: OfflineInsets.Geometry) = JSONObject()
            .put("bounds", boundsJson(intArrayOf(g.bounds.left, g.bounds.top, g.bounds.width, g.bounds.height)))
            .put("measuredWidth", g.measuredWidth).put("measuredHeight", g.measuredHeight)
            .put("padding", edges(g.padding)).put("isLayoutRequested", g.layoutRequested).put("isLaidOut", g.laidOut)
        val observations = JSONArray()
        value.observations.forEach {
            observations.put(JSONObject().put("atUptimeMs", it.atUptimeMs).put("event", it.event)
                .put("generation", it.generation).put("revision", it.revision).put("attached", it.attached)
                .put("inLayout", it.inLayout).put("host", geometry(it.host)).put("webView", geometry(it.web))
                .put("safeInsets", edges(it.safe)))
        }
        return JSONObject().put("coordinateSpace", "window").put("insetCallbacks", value.insetCallbacks)
            .put("layoutCallbacks", value.layoutCallbacks).put("corrections", value.corrections)
            .put("paddingWrites", value.paddingWrites).put("pending", value.pending)
            .put("lastAppliedPadding", edges(value.lastApplied)).put("observations", observations)
    }
    /** Observe only. Fail before the first input if the actual viewport still
     * overlaps native system UI; do not shift targets or wait for a repair. */
    fun assertSafeViewport(label: String) {
        val snapshot = screen(); val web = snapshot.web; val root = snapshot.window
        val safe = IntArray(4) { maxOf(snapshot.bars[it], snapshot.cutout[it]) }
        val inside = snapshot.insetsAvailable && web[2] > 0 && web[3] > 0 &&
            web[0] >= root[0] + safe[0] && web[1] >= root[1] + safe[1] &&
            web[0] + web[2] <= root[0] + root[2] - safe[2] &&
            web[1] + web[3] <= root[1] + root[3] - safe[3]
        val observation = JSONObject().put("input", "readonly native viewport assertion").put("phase", "viewport")
            .put("label", label).put("atUptimeMs", SystemClock.uptimeMillis()).put("safe", inside)
            .put("webViewBounds", boundsJson(web)).put("windowBounds", boundsJson(root))
            .put("rootInsetsAvailable", snapshot.insetsAvailable).put("safeInsets", edgesJson(safe))
            .put("nativeLayout", snapshot.nativeLayout)
        record(observation)
        check(inside) { "Reader viewport overlaps a system-bar/cutout inset or lacks native geometry: $observation" }
    }
    private fun geometry(expression: String): JSONObject {
        val query = """JSON.stringify((()=>{
          const e=($expression); if(!e) return {missing:true};
          const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
          const hit=document.elementFromPoint(x,y);
          const strip=e.closest('.strip');
          let reveal=null;
          if(strip && strip.scrollWidth>strip.clientWidth && y>0 && y<innerHeight) {
            const box=strip.getBoundingClientRect();
            let left=Math.max(0,box.left),right=Math.min(innerWidth,box.right);
            for(let parent=strip.parentElement;parent;parent=parent.parentElement) {
              if(getComputedStyle(parent).overflowX!=='visible') {
                const clip=parent.getBoundingClientRect(),start=clip.left+parent.clientLeft;
                left=Math.max(left,start);right=Math.min(right,start+parent.clientWidth);
              }
            }
            if(right>left && (x<=left || x>=right) && y>box.top && y<box.bottom) {
              const a=left+(right-left)*0.25,b=left+(right-left)*0.75;
              // Check every sampled point on the Android gesture path, including its endpoints.
              if(Array.from({length:9},(_,n)=>a+(b-a)*n/8)
                  .every(px=>strip.contains(document.elementFromPoint(px,y))))
                reveal={from:x>=right?b:a,to:x>=right?a:b,y};
            }
          }
          return {x,y,width:r.width,height:r.height,viewportWidth:innerWidth,viewportHeight:innerHeight,
            ...(reveal?{reveal}:{}),inside:x>0&&y>0&&x<innerWidth&&y<innerHeight,
            hit:!!hit&&(hit===e||e.contains(hit)),disabled:!!e.disabled};
        })())"""
        return JSONObject(JSONTokener(read(query)).nextValue() as String)
    }
    private fun dimensions(): IntArray {
        val result = IntArray(4)
        test.runOnMainSync {
            val location = IntArray(2); view().getLocationOnScreen(location)
            result[0] = location[0]; result[1] = location[1]
            result[2] = view().width; result[3] = view().height
        }
        check(result[2] > 0 && result[3] > 0)
        return result
    }
    private fun pointer(down: Long, action: Int, x: Float, y: Float) {
        val event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, y, 0)
        event.source = InputDevice.SOURCE_TOUCHSCREEN
        try { test.sendPointerSync(event) } finally { event.recycle() }
    }
    private fun scroll(downward: Boolean) {
        val d = dimensions(); val x = d[0] + d[2] * 0.5f
        val from = d[1] + d[3] * (if (downward) 0.78f else 0.28f)
        val to = d[1] + d[3] * (if (downward) 0.28f else 0.78f)
        swipe(x, from, x, to)
    }
    private fun revealStrip(g: JSONObject, reveal: JSONObject) {
        val snapshot = screen()
        val d = snapshot.web
        val scale = d[2] / g.getDouble("viewportWidth")
        val from = (d[0] + reveal.getDouble("from") * scale).toFloat()
        val to = (d[0] + reveal.getDouble("to") * scale).toFloat()
        val y = (d[1] + reveal.getDouble("y") * scale).toFloat()
        check(snapshot.insetsAvailable && y.isFinite() && y >= d[1] && y < d[1] + d[3])
        for (x in listOf(from, to)) {
            check(x.isFinite() && x >= d[0] && x < d[0] + d[2])
            check(!pointInsideInset(x, y, snapshot.window, snapshot.bars) &&
                !pointInsideInset(x, y, snapshot.window, snapshot.cutout))
        }
        swipe(from, y, to, y)
    }
    private fun swipe(x1: Float, y1: Float, x2: Float, y2: Float) {
        val start = SystemClock.uptimeMillis()
        pointer(start, MotionEvent.ACTION_DOWN, x1, y1)
        for (n in 1..8) {
            SystemClock.sleep(16)
            pointer(start, MotionEvent.ACTION_MOVE, x1 + (x2 - x1) * n / 8, y1 + (y2 - y1) * n / 8)
        }
        pointer(start, MotionEvent.ACTION_UP, x2, y2)
        test.waitForIdleSync(); SystemClock.sleep(80)
    }
    fun tap(expression: String, label: String, waitIdle: Boolean = true) {
        var swipes = 0
        repeat(100) {
            val g = geometry(expression)
            if (!g.optBoolean("missing") && g.optDouble("width") > 0 && g.optDouble("height") > 0 && !g.optBoolean("disabled")) {
                val reveal = g.optJSONObject("reveal")
                if (reveal != null) {
                    check(++swipes <= 8) { "Real swipe limit: $label" }
                    revealStrip(g, reveal)
                } else if (!g.getBoolean("inside")) {
                    val y = g.getDouble("y")
                    check(y <= 0 || y >= g.getDouble("viewportHeight")) { "No visible scroll strip for: $label" }
                    check(++swipes <= 8) { "Real swipe limit: $label" }
                    scroll(g.getDouble("y") >= g.getDouble("viewportHeight"))
                } else {
                    val snapshot = screen(); val d = snapshot.web
                    val scale = d[2] / g.getDouble("viewportWidth")
                    val x = (d[0] + g.getDouble("x") * scale).toFloat()
                    val y = (d[1] + g.getDouble("y") * scale).toFloat()
                    val start = SystemClock.uptimeMillis(); val id = ++attempt
                    val insideBars = pointInsideInset(x, y, snapshot.window, snapshot.bars)
                    val insideCutout = pointInsideInset(x, y, snapshot.window, snapshot.cutout)
                    // Persist the unchanged target before DOWN. A rejected UID
                    // injection must retain its exact intent and geometry too.
                    record(JSONObject().put("input", "Instrumentation.sendPointerSync").put("phase", "intent")
                        .put("attempt", id).put("label", label).put("atUptimeMs", start).put("swipes", swipes)
                        .put("css", g).put("screenPoint", JSONObject().put("x", x).put("y", y))
                        .put("cssToScreenScale", scale).put("webViewBounds", boundsJson(d))
                        .put("windowBounds", boundsJson(snapshot.window)).put("rootInsetsAvailable", snapshot.insetsAvailable)
                        .put("insetSource", snapshot.insetSource).put("systemBars", edgesJson(snapshot.bars))
                        .put("displayCutout", edgesJson(snapshot.cutout)).put("pointInsideSystemBarInset", insideBars)
                        .put("pointInsideDisplayCutoutInset", insideCutout).put("nativeLayout", snapshot.nativeLayout))
                    var downSent = false; var upSent = false
                    try {
                        check(g.getBoolean("hit")) { "Another element intercepts real input: $label" }
                        check(d[2] > 0 && d[3] > 0 && x.isFinite() && y.isFinite() &&
                            x >= d[0] && x < d[0] + d[2] && y >= d[1] && y < d[1] + d[3]) { "Input outside reader: $label" }
                        check(snapshot.insetsAvailable) { "Root window insets unavailable: $label" }
                        check(!insideBars) { "Point obscured by system bar (point inside a system-bar inset): $label" }
                        check(!insideCutout) { "Point inside a display-cutout inset: $label" }
                        pointer(start, MotionEvent.ACTION_DOWN, x, y); downSent = true
                        pointer(start, MotionEvent.ACTION_UP, x, y); upSent = true
                        record(JSONObject().put("input", "Instrumentation.sendPointerSync").put("phase", "outcome")
                            .put("attempt", id).put("label", label).put("outcome", "injected")
                            .put("downSent", true).put("upSent", true).put("atUptimeMs", SystemClock.uptimeMillis()))
                    } catch (error: Exception) {
                        record(JSONObject().put("input", "Instrumentation.sendPointerSync").put("phase", "outcome")
                            .put("attempt", id).put("label", label).put("outcome", "refused")
                            .put("downSent", downSent).put("upSent", upSent).put("atUptimeMs", SystemClock.uptimeMillis())
                            .put("errorType", error.javaClass.simpleName).put("message", error.message))
                        throw error // no retry, forced focus, coordinate adjustment or UID-guard bypass
                    }
                    if (waitIdle) test.waitForIdleSync()
                    return
                }
            } else SystemClock.sleep(50)
        }
        error("Real input target unavailable: $label")
    }
    fun key(code: Int, label: String) {
        test.sendKeyDownUpSync(code)
        record(JSONObject().put("input", "Instrumentation.sendKeyDownUpSync").put("label", label)
            .put("keyCode", code).put("atUptimeMs", SystemClock.uptimeMillis()))
    }
}
