package org.hiraia.tala.offline

import android.app.Instrumentation
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.webkit.WebView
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
    private fun geometry(expression: String): JSONObject {
        val query = """JSON.stringify((()=>{
          const e=($expression); if(!e) return {missing:true};
          const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
          const hit=document.elementFromPoint(x,y);
          return {x,y,width:r.width,height:r.height,viewportWidth:innerWidth,viewportHeight:innerHeight,
            inside:x>0&&y>0&&x<innerWidth&&y<innerHeight,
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
        val start = SystemClock.uptimeMillis()
        pointer(start, MotionEvent.ACTION_DOWN, x, from)
        for (n in 1..8) { SystemClock.sleep(16); pointer(start, MotionEvent.ACTION_MOVE, x, from + (to - from) * n / 8) }
        pointer(start, MotionEvent.ACTION_UP, x, to)
        test.waitForIdleSync(); SystemClock.sleep(80)
    }
    fun tap(expression: String, label: String, waitIdle: Boolean = true) {
        var swipes = 0
        repeat(100) {
            val g = geometry(expression)
            if (!g.optBoolean("missing") && g.optDouble("width") > 0 && g.optDouble("height") > 0 && !g.optBoolean("disabled")) {
                if (!g.getBoolean("inside")) {
                    check(++swipes <= 8) { "Real swipe limit: $label" }
                    scroll(g.getDouble("y") >= g.getDouble("viewportHeight"))
                } else {
                    check(g.getBoolean("hit")) { "Another element intercepts real input: $label" }
                    val d = dimensions(); val scale = d[2] / g.getDouble("viewportWidth")
                    val x = (d[0] + g.getDouble("x") * scale).toFloat()
                    val y = (d[1] + g.getDouble("y") * scale).toFloat()
                    check(x >= d[0] && x < d[0] + d[2] && y >= d[1] && y < d[1] + d[3]) { "Input outside reader: $label" }
                    val start = SystemClock.uptimeMillis()
                    pointer(start, MotionEvent.ACTION_DOWN, x, y)
                    pointer(start, MotionEvent.ACTION_UP, x, y)
                    record(JSONObject().put("input", "Instrumentation.sendPointerSync").put("label", label)
                        .put("hitInside", true).put("atUptimeMs", start).put("swipes", swipes))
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
