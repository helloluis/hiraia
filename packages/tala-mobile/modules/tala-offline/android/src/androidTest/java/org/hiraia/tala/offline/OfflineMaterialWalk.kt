package org.hiraia.tala.offline

import android.app.Activity
import android.app.Instrumentation
import android.content.Intent
import android.webkit.WebView
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.graphics.Rect
import android.util.TypedValue
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.URL
import java.net.URLStreamHandler
import java.security.Principal
import java.security.cert.Certificate
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.UUID
import java.util.zip.GZIPOutputStream
import javax.net.ssl.HttpsURLConnection

/** Two separate `am instrument` processes, with force-stop between them. Uses
 * real Keystore/files/WebView and the production reader. Transport is an explicit
 * in-process SYNTHETIC fake; it cannot create an HTTP socket. No Expo/app parity claim. */
internal class OfflineMaterialWalk(private val test: Instrumentation, private val phase: String) {
    private val context get() = test.targetContext
    private val results = JSONArray()
    private val counts = java.util.concurrent.ConcurrentHashMap<String, AtomicInteger>()
    private val denied = AtomicInteger()
    private var activity: Activity? = null
    private var web: WebView? = null
    private var step = "preflight"
    private var sequence = 0
    private var highPss = 0L
    private lateinit var fixture: JSONObject
    private lateinit var binding: JSONObject
    private lateinit var input: OfflineRealInput
    private val inputs = JSONArray()
    private val presentation = JSONArray()
    private val exportsWritten = JSONArray()
    private val backObservations = JSONArray()
    private val observationFailures = JSONArray()
    private var observationBytes = 0
    private var observationsDropped = 0
    private var observationFailuresDropped = 0
    private var observerInstalled = false
    private var backSequence = 0
    private val nativeObservations = JSONArray()
    private val nativeFailures = JSONArray()
    private var nativeBytes = 0
    private var nativeAttempted = 0
    private var nativeDropped = 0
    private var nativeFailuresDropped = 0
    private val token = "synthetic-offline-android-token-one" // authored test data, never valid on a server
    internal companion object {
        const val REPORT_UTF16_LIMIT = 262144
        private fun utf8(value: JSONObject) = value.toString().toByteArray(Charsets.UTF_8).size
        fun prettyUnits(value: JSONObject) = value.toString(2).length + 1 // finish() adds one newline

        /** Public API reads only, on the main thread. Rectangles describe
         * potential coverage, never dispatch order or the consuming view. */
        fun nativeDecorSnapshot(web: WebView, window: Window): JSONObject {
            val root = web.rootView
            fun frame(view: View): JSONObject {
                val xy = IntArray(2); view.getLocationOnScreen(xy)
                return JSONObject().put("x", xy[0]).put("y", xy[1]).put("width", view.width).put("height", view.height)
            }
            fun rect(value: Rect?) = value?.let { JSONObject().put("left", it.left).put("top", it.top)
                .put("right", it.right).put("bottom", it.bottom) } ?: JSONObject.NULL
            fun number(value: Float): Any = if (value.isFinite()) value else JSONObject.NULL
            fun category(view: View): String = when {
                view === web -> "reader-webview"
                view.javaClass.simpleName in setOf("DecorView", "ActionBarOverlayLayout", "ActionBarContainer", "Toolbar") -> view.javaClass.simpleName
                view is WebView -> "other-webview"
                view is android.widget.FrameLayout -> "frame-layout"
                view is android.widget.LinearLayout -> "linear-layout"
                view is ViewGroup -> "other-group"
                else -> "other-view"
            }
            val theme = JSONObject()
            val attrs = web.context.theme.obtainStyledAttributes(intArrayOf(android.R.attr.windowActionBar,
                android.R.attr.windowActionBarOverlay, android.R.attr.windowNoTitle))
            try {
                for ((i, name) in listOf("windowActionBar", "windowActionBarOverlay", "windowNoTitle").withIndex()) {
                    val type = attrs.peekValue(i)?.type
                    theme.put(name, JSONObject().put("present", attrs.hasValue(i)).put("type", type ?: JSONObject.NULL)
                        .put("value", if (type == TypedValue.TYPE_INT_BOOLEAN) attrs.getBoolean(i, false) else JSONObject.NULL))
                }
            } finally { attrs.recycle() }
            val nodes = JSONArray()
            val value = JSONObject().put("coordinates", "frames: screen; globalVisible: root coordinates; clipBounds: local")
                .put("rootFrame", frame(root)).put("webViewFrame", frame(web)).put("frameworkThemeAttributes", theme)
                .put("windowFeatures", JSONObject().put("actionBar", window.hasFeature(Window.FEATURE_ACTION_BAR))
                    .put("actionBarOverlay", window.hasFeature(Window.FEATURE_ACTION_BAR_OVERLAY))
                    .put("noTitle", window.hasFeature(Window.FEATURE_NO_TITLE))).put("nodes", nodes)
            var visited = 0; var omittedChildren = 0; var depthPruned = false; var bytesPruned = false
            fun visit(view: View, parent: Int, childIndex: Int, depth: Int) {
                if (visited >= 48 || bytesPruned) { omittedChildren++; return }
                visited++
                val visible = Rect(); val hasVisibleRect = view.getGlobalVisibleRect(visible)
                val row = JSONObject().put("index", nodes.length()).put("parent", parent).put("childIndex", childIndex)
                    .put("depth", depth).put("category", category(view)).put("id", view.id).put("frame", frame(view))
                    .put("measuredWidth", view.measuredWidth).put("measuredHeight", view.measuredHeight)
                    .put("visibility", view.visibility).put("shown", view.isShown).put("alpha", number(view.alpha))
                    .put("z", number(view.z)).put("translationX", number(view.translationX)).put("translationY", number(view.translationY))
                    .put("scaleX", number(view.scaleX)).put("scaleY", number(view.scaleY)).put("rotation", number(view.rotation))
                    .put("hasGlobalVisibleRect", hasVisibleRect).put("globalVisible", rect(if (hasVisibleRect) visible else null))
                    .put("clipBounds", rect(view.clipBounds)).put("laidOut", view.isLaidOut).put("layoutRequested", view.isLayoutRequested)
                val index = nodes.length(); nodes.put(row)
                // Reserve space for the final counters and the enclosing sample.
                if (utf8(value) > 14336) { nodes.remove(index); bytesPruned = true; return }
                if (view is ViewGroup) {
                    row.put("childCount", view.childCount).put("clipChildren", view.clipChildren).put("clipToPadding", view.clipToPadding)
                    if (depth == 12) { if (view.childCount > 0) depthPruned = true; omittedChildren += view.childCount }
                    else for (n in 0 until view.childCount) {
                        if (visited >= 48 || bytesPruned) { omittedChildren += view.childCount - n; break }
                        visit(view.getChildAt(n), index, n, depth + 1)
                    }
                }
            }
            visit(root, -1, 0, 0)
            return value.put("visited", visited).put("retainedNodes", nodes.length())
                .put("unvisitedDirectChildren", omittedChildren).put("depthPruned", depthPruned).put("bytesPruned", bytesPruned)
                .put("truncated", omittedChildren > 0 || depthPruned || bytesPruned)
                .put("limits", JSONObject().put("visitedNodes", 48).put("depth", 12).put("sampleBytes", 16384))
        }

        /** Output-only reduction for this finite, reviewed two-pack walk.
         * A source handoff requires every finite-case proof to fit. Arbitrarily
         * oversized protected input is outside that contract: never drop it or
         * replace an action failure with a sizing exception. */
        fun budgetReport(report: JSONObject): JSONObject {
            val budget = JSONObject().put("limitUtf16UnitsIncludingNewline", REPORT_UTF16_LIMIT)
                .put("domain", "reviewed finite two-pack save/cold walk")
                .put("withinFiniteWalkLimit", false)
                .put("originalUtf16UnitsIncludingNewline", prettyUnits(report)).put("reductions", JSONArray())
            report.put("reportBudget", budget)
            val reductions = budget.getJSONArray("reductions")
            fun measured(): Int {
                // Updating the size field can change its own digit count.
                repeat(3) { budget.put("finalUtf16UnitsIncludingNewline", prettyUnits(report)) }
                return prettyUnits(report)
            }
            fun marker(old: JSONObject, retained: Int, original: Int) = JSONObject().put("truncated", true)
                .put("reason", "whole-report UTF-16 budget").put("originalUtf16Units", old.toString(2).length)
                .put("originalRecords", original).put("retainedRecords", retained).put("droppedRecords", original - retained)
            if (measured() > REPORT_UTF16_LIMIT) {
                val before = measured()
                for (key in listOf("nativeDecorDiagnostics", "backDiagnostics")) report.optJSONObject(key)?.let { old ->
                    val count = old.optJSONArray("observations")?.length() ?: 0
                    report.put(key, marker(old, 0, count).put("priorDropped", old.optInt("observationsDropped"))
                        .put("priorFailures", old.optJSONArray("failures")?.length() ?: 0))
                }
                reductions.put(JSONObject().put("stage", "observation payloads").put("beforeUtf16Units", before))
                reductions.getJSONObject(reductions.length() - 1).put("afterUtf16Units", measured())
            }
            val records = report.optJSONArray("inputs") ?: JSONArray()
            if (measured() > REPORT_UTF16_LIMIT) {
                val before = measured(); var changed = 0; var dropped = 0
                for (i in 0 until records.length()) {
                    val helper = records.optJSONObject(i)?.optJSONObject("nativeLayout")?.optJSONObject("insetHelper") ?: continue
                    val history = helper.optJSONArray("observations") ?: continue
                    val count = history.length(); val last = JSONArray()
                    if (count > 0) last.put(history.get(count - 1))
                    helper.put("observations", last).put("reportHistoryReduction", JSONObject().put("truncated", count > last.length())
                        .put("originalRecords", count).put("retainedRecords", last.length()).put("droppedRecords", count - last.length()))
                    changed++; dropped += count - last.length()
                }
                reductions.put(JSONObject().put("stage", "repeated inset histories").put("beforeUtf16Units", before)
                    .put("inputRecords", changed).put("observationsDropped", dropped))
                reductions.getJSONObject(reductions.length() - 1).put("afterUtf16Units", measured())
            }
            if (measured() > REPORT_UTF16_LIMIT) {
                val before = measured(); var changed = 0
                for (i in 0 until records.length()) records.optJSONObject(i)?.let { row -> row.optJSONObject("nativeLayout")?.let { old ->
                    val helper = old.optJSONObject("insetHelper")
                    val history = helper?.optJSONObject("reportHistoryReduction")?.optInt("originalRecords")
                        ?: (helper?.optJSONArray("observations")?.length() ?: 0)
                    row.put("nativeLayout", marker(old, 0, history).put("diagnosticSubtreeRemoved", true)); changed++
                } }
                reductions.put(JSONObject().put("stage", "verbose nativeLayout subtrees").put("beforeUtf16Units", before)
                    .put("inputRecords", changed))
                reductions.getJSONObject(reductions.length() - 1).put("afterUtf16Units", measured())
            }
            budget.put("withinFiniteWalkLimit", measured() <= REPORT_UTF16_LIMIT)
            measured() // Exact final measure after all markers, including the boolean.
            return report
        }

        // Emitted verbatim for the external browser controls. Test-owned,
        // passive observation only: no client, bridge, storage or input calls.
        fun backObserverSource(): String = """
          (()=>{
            const key='__talaBackObservation1';
            if(Object.prototype.hasOwnProperty.call(window,key)) throw new Error('observer collision');
            const listeners=[];
            let stopped=false,observerFaults=0;
            const capCount=n=>Math.min(1000000000,n+1);
            const number=v=>Number.isFinite(v)?Math.max(-1e15,Math.min(1e15,v)):null;
            const buffer=cap=>{
              const rows=[];let total=0,dropped=0,taken=0;
              return {add(row){total=capCount(total);if(rows.length===cap){rows.shift();dropped=capCount(dropped);}rows.push(row);},
                take(){const records=rows.splice(0);taken=Math.min(1000000000,taken+records.length);
                  return {cap,total,dropped,taken,truncated:dropped>0,records};}};
            };
            const events=buffer(96),scrolls=buffer(128),errors=buffer(8);
            const category=target=>{
              if(target===window)return 'window';if(target===document)return 'document';
              const e=target instanceof Element?target:null;if(!e)return 'other';
              if(e.closest('[data-verified-offline-open] > button'))return 'back';
              const file=e.closest('[data-offline-export]');
              if(file){const kind=file.getAttribute('data-offline-export');return ['plans','guide','slides'].includes(kind)?'export-'+kind:'export-other';}
              for(const [selector,name] of [['[data-offline-counts]','counts'],['[data-offline-edition]','edition'],
                ['[data-offline-reader]','reader'],['[data-verified-offline-open]','open-saved'],['[data-offline-materials]','catalogue']])
                if(e.closest(selector))return name;
              return e===document.documentElement?'html':e===document.body?'body':'other-element';
            };
            const stamp=e=>({eventTimeStamp:number(e.timeStamp),observedAtMs:number(performance.now()),
              isTrusted:e.isTrusted,phase:'capture',eventPhase:e.eventPhase,defaultPreventedAtCapture:e.defaultPrevented});
            const positions=()=>({scrollingElementLeft:number(document.scrollingElement?.scrollLeft),
              scrollingElementTop:number(document.scrollingElement?.scrollTop),windowX:number(window.scrollX),windowY:number(window.scrollY)});
            const listen=(target,type,fn)=>{
              const handler=e=>{if(stopped)return;try{fn(e);}catch(_){observerFaults=capCount(observerFaults);}};
              target.addEventListener(type,handler,{capture:true,passive:true});listeners.push([target,type,handler]);
            };
            const stop=()=>{stopped=true;for(const [target,type,handler] of listeners)target.removeEventListener(type,handler,true);listeners.length=0;};
            const errorName=value=>{
              const name=value&&typeof value==='object'?value.name:null;
              return ['Error','TypeError','SyntaxError','ReferenceError','RangeError','EvalError','URIError','AggregateError',
                'DOMException','AbortError','SecurityError','InvalidStateError','QuotaExceededError'].includes(name)?name:'other';
            };
            const snapshot=()=>{
              const states={};for(const name of ['online-only','downloading','saved','failed','partial','paused','cancelled','update-available'])
                states[name]=document.querySelectorAll('[data-local-state="'+name+'"]').length;
              return {observedAtMs:number(performance.now()),performanceTimeOrigin:number(performance.timeOrigin),readyState:document.readyState,
                reader:!!document.querySelector('[data-verified-offline-open]'),catalogue:!!document.querySelector('[data-offline-materials]'),
                counts:!!document.querySelector('[data-offline-counts]'),localStates:states,
                rootChildCount:document.getElementById('app')?.childElementCount??null,activeTarget:category(document.activeElement),
                viewport:{width:innerWidth,height:innerHeight},scroll:positions(),
                openDialogs:document.querySelectorAll('dialog[open]').length,modalDialogs:document.querySelectorAll('dialog:modal').length,
                fullscreen:!!document.fullscreenElement,events:events.take(),scrolls:scrolls.take(),errors:errors.take(),observerFaults};
            };
            try{
              for(const type of ['pointerdown','pointerup','pointercancel','touchstart','touchend','touchcancel','click'])listen(document,type,e=>{
                const touch=e.changedTouches?.[0];
                events.add({...stamp(e),type,target:category(e.target),pointerType:['mouse','touch','pen'].includes(e.pointerType)?e.pointerType:null,
                  x:number(touch?touch.clientX:e.clientX),y:number(touch?touch.clientY:e.clientY)});
              });
              const scrolled=source=>e=>scrolls.add({...stamp(e),source,target:category(e.target),...positions()});
              listen(window,'scroll',scrolled('window'));
              if(document.scrollingElement)listen(document.scrollingElement,'scroll',scrolled('scrolling-element'));
              listen(window,'error',e=>errors.add({...stamp(e),kind:'error',name:errorName(e.error),
                line:number(e.lineno),column:number(e.colno),hasMessage:typeof e.message==='string'&&e.message.length>0}));
              listen(window,'unhandledrejection',e=>errors.add({...stamp(e),kind:'unhandledrejection',name:errorName(e.reason),reasonType:typeof e.reason}));
              window[key]=Object.freeze({take:snapshot,finish(){try{return snapshot();}finally{stop();delete window[key];}}});
              return true;
            }catch(error){stop();throw error;}
          })()
        """.trimIndent()
    }
    /** Diagnostics cannot substitute their exception for the action's failure. */
    private fun observationOnly(label: String, operation: () -> Unit) {
        try { operation() } catch (error: Throwable) {
            try {
                if (observationFailures.length() < 8) observationFailures.put(JSONObject()
                    .put("label", label.take(32)).put("type", error.javaClass.simpleName.take(80)))
                else observationFailuresDropped++
            } catch (_: Throwable) { observationFailuresDropped++ }
        }
    }
    private fun observeBack(label: String, finish: Boolean = false) {
        if (!observerInstalled) return
        observationOnly(label) {
            val before = android.os.SystemClock.uptimeMillis()
            val raw = js(if (finish) "JSON.stringify(window.__talaBackObservation1.finish())"
                else "JSON.stringify(window.__talaBackObservation1.take())")
            val after = android.os.SystemClock.uptimeMillis()
            if (raw.length > 131072) { observationsDropped++; return@observationOnly }
            val value = JSONTokener(raw).nextValue() as String
            if (value.toByteArray(Charsets.UTF_8).size > 65536) { observationsDropped++; return@observationOnly }
            val row = JSONObject().put("label", label).put("backSequence", backSequence)
                .put("inputRecordsBeforeSnapshot", inputs.length()).put("nativeUptimeBeforeMs", before)
                .put("nativeUptimeAfterMs", after).put("dom", JSONObject(value))
            val bytes = row.toString().toByteArray(Charsets.UTF_8).size
            if (backObservations.length() < 8 && observationBytes + bytes <= 122880) {
                backObservations.put(row); observationBytes += bytes
            } else observationsDropped++
        }
        if (finish) observerInstalled = false
    }
    private fun backDiagnosticReport(): JSONObject {
        val value = JSONObject().put("schema", 1).put("observations", backObservations)
            .put("failures", observationFailures).put("observationsDropped", observationsDropped)
            .put("failuresDropped", observationFailuresDropped).put("recordedObservationBytes", observationBytes)
            .put("truncated", observationsDropped > 0 || observationFailuresDropped > 0)
            .put("limits", JSONObject().put("events", 96).put("scrolls", 128).put("errors", 8)
                .put("snapshots", 8).put("responseChars", 131072).put("snapshotBytes", 65536).put("reportBytes", 131072))
        // A malformed/oversized diagnostic can only lose diagnostics, never the
        // original native exception or completed result entries.
        return if (value.toString().toByteArray(Charsets.UTF_8).size <= 131072) value
            else JSONObject().put("schema", 1).put("reportTruncated", true)
                .put("observationsDropped", backObservations.length() + observationsDropped)
    }
    private fun observeNative(label: String) {
        // Deliberately independent of observerInstalled, and never called from
        // the input record callback. Queue delay is measured, not bounded here.
        try {
            if (nativeAttempted >= 8) { nativeDropped++; return }
            nativeAttempted++
            val before = android.os.SystemClock.uptimeMillis()
            var value: JSONObject? = null
            var fault: Throwable? = null
            test.runOnMainSync { try { value = nativeDecorSnapshot(web!!, activity!!.window) } catch (error: Throwable) { fault = error } }
            fault?.let { throw it }
            val after = android.os.SystemClock.uptimeMillis()
            val row = JSONObject().put("label", label).put("backSequence", backSequence)
                .put("inputRecordsBeforeSnapshot", inputs.length()).put("nativeUptimeBeforeMs", before)
                .put("nativeUptimeAfterMs", after).put("decor", value)
            val bytes = utf8(row)
            if (bytes <= 16384 && nativeBytes + bytes <= 30720) { nativeObservations.put(row); nativeBytes += bytes }
            else nativeDropped++
        } catch (error: Throwable) {
            try {
                if (nativeFailures.length() < 8) nativeFailures.put(JSONObject().put("label", label.take(32))
                    .put("type", error.javaClass.simpleName.take(80))) else nativeFailuresDropped++
            } catch (_: Throwable) { nativeFailuresDropped++ }
        }
    }
    private fun nativeDiagnosticReport(): JSONObject {
        val value = JSONObject().put("schema", 1).put("observations", nativeObservations).put("failures", nativeFailures)
            .put("samplesAttempted", nativeAttempted)
            .put("observationsDropped", nativeDropped).put("failuresDropped", nativeFailuresDropped)
            .put("recordedObservationBytes", nativeBytes).put("truncated", nativeDropped > 0 || nativeFailuresDropped > 0)
            .put("limits", JSONObject().put("samples", 8).put("nodes", 48).put("depth", 12)
                .put("sampleBytes", 16384).put("reportBytes", 32768))
        return if (utf8(value) <= 32768) value else JSONObject().put("schema", 1).put("reportTruncated", true)
            .put("observationsDropped", nativeObservations.length() + nativeDropped).put("failuresDropped", nativeFailures.length() + nativeFailuresDropped)
    }
    private fun js(source: String): String {
        val latch = CountDownLatch(1); var value = ""
        test.runOnMainSync { web!!.evaluateJavascript(source) { value = it; latch.countDown() } }
        check(latch.await(15, TimeUnit.SECONDS)) { "WebView callback timeout" }; return value
    }
    private fun until(source: String) {
        repeat(600) { if (js(source) == "true") return; Thread.sleep(100) }
        error("WebView state timeout")
    }
    private fun promise(expression: String): Any? {
        val key = "__offlineWalk" + (++sequence)
        js("Promise.resolve().then(()=>($expression)).then(v=>window.$key={ok:true,value:v},e=>window.$key={ok:false,error:e?.code||e?.name||'failed'});")
        until("!!window.$key")
        val value = JSONObject(JSONTokener(js("JSON.stringify(window.$key)")).nextValue() as String)
        js("delete window.$key")
        check(value.getBoolean("ok")) { value.optString("error") }
        return value.opt("value")
    }
    private fun invoke(action: String, input: JSONObject = JSONObject()) =
        promise("window.talaOffline.invoke(${JSONObject.quote(action)},$input)")
    private fun checkCase(name: String, block: () -> Unit) {
        step = name; block(); highPss = maxOf(highPss, android.os.Debug.getPss())
        results.put(JSONObject().put("name", name).put("status", "passed"))
    }
    private fun launch() {
        activity = test.startActivitySync(Intent(context, OfflineActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        val field = OfflineActivity::class.java.getDeclaredField("web").apply { isAccessible = true }
        web = field.get(activity) as WebView
        input = OfflineRealInput(test, { web!! }, ::js) { inputs.put(it) }
        until("!!window.talaOffline && !!document.querySelector('[data-offline-counts]')")
        checkCase("reader viewport is inside native system-bar and cutout safe area before input") {
            input.assertSafeViewport("reader loaded before first tap")
        }
        observeNative("loaded-reader")
        observationOnly("install") { check(js(backObserverSource()) == "true"); observerInstalled = true }
    }
    private fun button(text: String, scope: String = "document") =
        "Array.from($scope.querySelectorAll('button')).find(b=>b.textContent===${JSONObject.quote(text)})"
    private fun back() {
        step = "back to saved catalogue"
        backSequence++
        // One declared observation evaluation, not a wait/readiness gate. Its
        // clock bracket is separate from the unchanged input's uptime records.
        observeBack("before-back")
        observeNative("before-back")
        input.tap("document.querySelector('[data-verified-offline-open] > button')", "back to saved catalogue")
        observeNative("after-input")
        observeBack("after-input")
        until("!!document.querySelector('[data-offline-counts]')")
        observeBack("predicate-success")
    }
    private fun open(id: String, kind: Int) {
        val selector = "[data-offline-edition='$id:en'] button"
        until("document.querySelectorAll(${JSONObject.quote(selector)}).length===3")
        input.tap("document.querySelectorAll(${JSONObject.quote(selector)})[$kind]", "open saved edition $id")
        until("!!document.querySelector('[data-offline-reader]')")
    }
    private fun tab(label: String) = input.tap(button(label, "document.querySelector('[data-offline-reader] nav')"), "reader tab $label")
    private fun restoredControls() {
        until("!document.fullscreenElement&&!document.querySelector('dialog[open]')&&!document.querySelector('dialog:modal')")
        tab("Lesson plans"); until("!!document.querySelector('nav[aria-label=\"Choose a day\"]')")
        tab("Slides"); until("!!document.querySelector('[data-slide-id]')")
    }
    private fun verifyBinding(report: JSONObject) {
        binding = JSONObject(test.context.assets.open("offline-runtime-binding.json").bufferedReader().use { it.readText() })
        check(binding.getInt("schema") == 2)
        check(binding.getString("runtimeSourceCommit") == "e70c6a91bee54e7f42e95fc685c5743947fc7201")
        check(binding.getJSONArray("runtimeSources").length() == 11)
        check(binding.getString("testSourceCommit").matches(Regex("[0-9a-f]{40}")))
        check(binding.getString("testSourceTree").matches(Regex("[0-9a-f]{40}")))
        check(fixture.getString("sourceCommit") == binding.getString("testSourceCommit"))
        val reader = binding.getJSONObject("reader")
        check(reader.getString("sourceCommit") == "e3efe2a83811587a3c2941f274b34c23c4b6cacd")
        check(reader.getString("apkSha256") == "05b2447a79a959b1022d1fa02b6e29374cc039473c9af4619a79ecb73fa27b11")
        val assets = reader.getJSONArray("assets"); check(assets.length() == 8)
        for (n in 0 until assets.length()) {
            val asset = assets.getJSONObject(n); val name = asset.getString("path")
            check(name.matches(Regex("assets/tala-offline/[a-z0-9.-]+")))
            val bytes = context.assets.open(name.removePrefix("assets/")).use { it.readBytes() }
            check(bytes.size == asset.getInt("bytes") && sha(bytes) == asset.getString("sha256"))
        }
        report.put("runtimeBinding", binding).put("readerAssetsVerified", 8)
            .put("runtimeSourceCommit", binding.getString("runtimeSourceCommit"))
            .put("readerSourceCommit", reader.getString("sourceCommit")).put("readerApkSha256", reader.getString("apkSha256"))
            .put("testSourceCommit", binding.getString("testSourceCommit")).put("testSourceTree", binding.getString("testSourceTree"))
        test.runOnMainSync { report.put("webViewPackage", WebView.getCurrentWebViewPackage()?.versionName) }
    }
    private fun exportThroughChooser(packId: String, file: JSONObject, bytes: Int) {
        val id = UUID.randomUUID().toString(); val kind = file.getString("kind")
        val extension = if (kind == "slides") "pptx" else "pdf"
        val request = JSONObject().put("id", id).put("pid", android.os.Process.myPid())
            .put("runtimeSourceCommit", binding.getString("runtimeSourceCommit"))
            .put("readerSourceCommit", binding.getJSONObject("reader").getString("sourceCommit"))
            .put("readerApkSha256", binding.getJSONObject("reader").getString("apkSha256"))
            .put("testSourceCommit", binding.getString("testSourceCommit"))
            .put("packId", packId).put("kind", kind).put("sha256", file.getString("asset")).put("bytes", bytes)
            .put("filename", "tala-module-$id.$extension")
        val marker = File(context.filesDir, "offline-native-export-request.json")
        val temporary = File(context.filesDir, "offline-native-export-request.tmp")
        val ack = File(context.filesDir, "offline-native-export-$id.json")
        check(!marker.exists() && !temporary.exists() && !ack.exists()) { "Unreconciled prior export; no replay" }
        temporary.writeText(request.toString()); check(temporary.renameTo(marker))
        input.tap(button("Save a copy to files", "document.querySelector('[data-offline-export=\"$kind\"]')"), "export $packId $kind after presentation")
        // The reviewed host driver uses real DocumentsUI (UiAutomator XML and
        // shell input), then hashes the actual file it pulls from Downloads.
        // It never supplies an activity result or redirects the app's writer.
        var result: JSONObject? = null
        for (n in 0 until 900) {
            if (ack.exists()) { result = JSONObject(ack.readText()); break }
            Thread.sleep(100)
        }
        val proof = result ?: error("No verified system-chooser export acknowledgement")
        check(proof.getString("id") == id && proof.getBoolean("verified"))
        check(proof.getString("sha256") == file.getString("asset") && proof.getInt("bytes") == bytes)
        check(proof.getString("method") == "DocumentsUI via UiAutomator; real input; adb pull SHA-256")
        exportsWritten.put(proof)
        check(marker.delete()); check(ack.delete()) // disposable test control files only
        restoredControls()
    }
    private fun installTransport() {
        URL.setURLStreamHandlerFactory { protocol ->
            if (protocol != "https" && protocol != "http") null else object : URLStreamHandler() {
                override fun openConnection(url: URL) = object : HttpsURLConnection(url) {
                    private var body: ByteArray? = null
                    private var status = 200
                    private var mime = "application/json"
                    private fun response() {
                        if (body != null) return
                        if (phase == "cold") { denied.incrementAndGet(); throw IOException("SYNTHETIC network disabled before session restore") }
                        check(url.protocol == "https" && url.host == "tala.hiraia.org" && url.port == -1) { "Unexpected synthetic origin" }
                        check(getRequestProperty("Authorization") == "Bearer $token") { "Synthetic auth binding required" }
                        val uri = url.toURI(); val query = (uri.rawQuery ?: "").split('&').filter { it.isNotEmpty() }.associate {
                            val pair = it.split('='); check(pair.size == 2); pair[0] to pair[1]
                        }
                        val key = uri.path + if (uri.path.endsWith("/index")) "?subject=" + query["subject"] else if (uri.path == "/api/v1/auth/me") "" else "?lang=" + query["lang"]
                        counts.computeIfAbsent(key) { AtomicInteger() }.incrementAndGet()
                        if (key == "/api/v1/auth/me") {
                            body = JSONObject().put("user", JSONObject().put("id", fixture.getJSONArray("accounts").getString(0))).toString().toByteArray(); return
                        }
                        val route = fixture.getJSONObject("routes").optJSONObject(key)
                        if (route == null) { status = 404; body = ByteArray(0); return }
                        val original = test.context.assets.open("offline-fixture/blobs/" + route.getString("file")).use { it.readBytes() }
                        check(original.size == route.getInt("bytes") && sha(original) == route.getString("file"))
                        val offset = query["offset"]?.toInt() ?: 0
                        check(offset in 0 until original.size); mime = route.getString("type")
                        body = if (query["encoding"] == "gzip") {
                            check(offset == 0 && mime == "application/json"); mime = "application/gzip"
                            ByteArrayOutputStream().also { out -> GZIPOutputStream(out).use { it.write(original) } }.toByteArray()
                        } else original.copyOfRange(offset, original.size)
                    }
                    override fun connect() = response()
                    override fun disconnect() = Unit
                    override fun usingProxy() = false
                    override fun getResponseCode(): Int { response(); return status }
                    override fun getInputStream(): java.io.InputStream { response(); return ByteArrayInputStream(body!!) }
                    override fun getContentLengthLong(): Long { response(); return body!!.size.toLong() }
                    override fun getHeaderField(name: String): String? { response(); return when (name.lowercase()) {
                        "content-type" -> mime; "content-length" -> body!!.size.toString(); "cache-control" -> "private, max-age=0"; else -> null
                    } }
                    override fun getCipherSuite() = "SYNTHETIC-NO-SOCKET"
                    override fun getLocalCertificates(): Array<Certificate>? = null
                    override fun getServerCertificates(): Array<Certificate> = emptyArray()
                    override fun getPeerPrincipal(): Principal? = null
                    override fun getLocalPrincipal(): Principal? = null
                }
            }
        }
    }
    fun run(): JSONObject {
        val report = JSONObject().put("kind", "disposable module evidence, not signed-candidate acceptance")
            .put("phase", phase).put("pid", android.os.Process.myPid()).put("results", results).put("passed", false)
            .put("inputs", inputs).put("presentation", presentation).put("exportsWritten", exportsWritten)
        try {
            check(phase in listOf("save", "cold")); check(context.packageName == "org.hiraia.tala.offline.test")
            check(android.os.Build.FINGERPRINT.contains("generic") || android.os.Build.MODEL.contains("Emulator") || android.os.Build.PRODUCT.contains("sdk"))
            fixture = JSONObject(test.context.assets.open("offline-fixture/fixture.json").bufferedReader().use { it.readText() })
            check(fixture.getBoolean("synthetic")); report.put("fixtureSourceCommit", fixture.getString("sourceCommit"))
            verifyBinding(report)
            installTransport() // Before auth or WebView creation, including on the cold phase.
            val receipt = File(context.noBackupFilesDir, "offline-synthetic-save-receipt.json")
            if (phase == "save") check(!receipt.exists()) { "Fresh disposable test install required; no implicit replay" }
            else {
                val saved = JSONObject(receipt.readText())
                check(saved.getInt("pid") != android.os.Process.myPid()) { "Cold phase requires a new process" }
                check(saved.getString("runtimeSourceCommit") == binding.getString("runtimeSourceCommit"))
                check(saved.getString("testSourceCommit") == binding.getString("testSourceCommit"))
                check(saved.getString("readerApkSha256") == binding.getJSONObject("reader").getString("apkSha256"))
                check(saved.getString("fixtureSourceCommit") == fixture.getString("sourceCommit"))
                check(saved.getBoolean("passed"))
            }
            checkCase("same-account native session, or cold encrypted binding restore") {
                val access = OfflineSession.establish(context, token, "en")
                check(access.scope == fixture.getJSONArray("accounts").getString(0))
                if (phase == "cold") check(denied.get() == 1)
            }
            launch()
            val inventories = fixture.getJSONArray("inventories")
            for (n in 0 until inventories.length()) {
                val pack = inventories.getJSONObject(n); val id = pack.getString("packId")
                checkCase("$id: " + if (phase == "save") "first activation saves actual in-app files" else "cold opening reads retained native files") {
                    open(id, if (n == 0) 0 else 1)
                    val title = pack.getString("title")
                    check(js("document.querySelector('[data-offline-reader] h1').textContent===${JSONObject.quote(title)}") == "true")
                    for (kind in listOf("plan", "guide", "slides")) {
                        val local = invoke("inspect", JSONObject().put("id", "pack:$id:en:$kind")) as JSONObject
                        check(local.getString("state") == "saved")
                    }
                }
                val exports = pack.getJSONArray("exports")
                checkCase("$id: original PDF and PowerPoint retained with exact bytes") {
                    for (j in 0 until exports.length()) {
                        val file = exports.getJSONObject(j); val kind = file.getString("kind")
                        val material = "pack:$id:en:file:$kind"
                        if (phase == "save") {
                            input.tap(button(if (kind == "slides") "Download PowerPoint" else "Download PDF",
                                "document.querySelector('[data-offline-export=\"$kind\"]')"), "download original $id $kind")
                            until("!!document.querySelector('[data-offline-export=\"$kind\"] [data-local-state=saved]')")
                        }
                        val expression = "(async()=>{const b=await window.talaOffline.invoke('read',{id:${JSONObject.quote(material)},hash:${JSONObject.quote(file.getString("asset"))}});return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b))).map(x=>x.toString(16).padStart(2,'0')).join('')})()"
                        check(promise(expression) == file.getString("asset"))
                    }
                }
                if (phase == "cold") {
                    checkCase("$id: saved plans and guide render inside the real WebView") {
                        val data = invoke("open", JSONObject().put("id", "pack:$id:en:plan")) as JSONObject
                        val content = data.getJSONObject("detail").getJSONObject("content")
                        val days = content.getJSONArray("days")
                        tab("Lesson plans")
                        until("!!document.querySelector('nav[aria-label=\"Choose a day\"]')")
                        for (d in 0 until days.length()) {
                            input.tap("document.querySelectorAll('nav[aria-label=\"Choose a day\"] button')[$d]", "saved lesson day $d")
                            until("document.querySelector('[data-offline-reader]').textContent.includes(${JSONObject.quote(days.getJSONObject(d).getString("objective"))})")
                        }
                        tab("Teacher guide")
                        val sections = content.getJSONObject("guide").getJSONArray("background")
                        for (s in 0 until sections.length()) {
                            val paragraphs = sections.getJSONObject(s).getJSONArray("paragraphs")
                            for (p in 0 until paragraphs.length()) until("document.querySelector('[data-offline-reader]').textContent.includes(${JSONObject.quote(paragraphs.getString(p))})")
                        }
                    }
                    checkCase("$id: every saved slide presents with decoded local images") {
                        val data = invoke("open", JSONObject().put("id", "pack:$id:en:slides")) as JSONObject
                        val slides = data.getJSONObject("detail").getJSONObject("content").getJSONArray("slides")
                        tab("Slides")
                        until("Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Present saved slides')")
                        input.tap(button("Present saved slides"), "present saved $id")
                        until("!!document.querySelector('dialog[open] [data-slide-id]')")
                        val full = js("!!document.fullscreenElement") == "true"
                        for (s in 0 until slides.length()) {
                            until("document.querySelector('dialog[open] [data-slide-id]')?.getAttribute('data-slide-id')===${JSONObject.quote(slides.getJSONObject(s).getString("id"))}")
                            check(promise("(async()=>{const imgs=[...document.querySelectorAll('dialog[open] [data-slide-id] img')];await Promise.all(imgs.map(i=>i.decode()));return imgs.every(i=>i.naturalWidth>0&&i.currentSrc.startsWith('blob:'))})()") == true)
                            if (s + 1 < slides.length()) input.key(KeyEvent.KEYCODE_DPAD_RIGHT, "next saved slide")
                        }
                        input.key(KeyEvent.KEYCODE_ESCAPE, "ordinary presenter exit")
                        restoredControls()
                        presentation.put(JSONObject().put("packId", id).put("mode", "ordinary")
                            .put("fullscreenObserved", full).put("residualFullscreen", false).put("residualModal", false).put("readerTabsTappable", true))
                        repeat(2) { attempt ->
                            input.tap(button("Present saved slides"), "rapid saved presentation", waitIdle = false)
                            input.key(KeyEvent.KEYCODE_ESCAPE, "rapid exit immediately after real tap")
                            restoredControls()
                            presentation.put(JSONObject().put("packId", id).put("mode", "rapid $attempt")
                                .put("residualFullscreen", false).put("residualModal", false).put("readerTabsTappable", true))
                        }
                    }
                    checkCase("$id: actual system document chooser writes original PDF and PowerPoint after presentation") {
                        val assets = pack.getJSONArray("assets")
                        for (j in 0 until exports.length()) {
                            val file = exports.getJSONObject(j)
                            val matches = (0 until assets.length()).map { assets.getJSONObject(it) }
                                .filter { it.getString("sha256") == file.getString("asset") }
                            check(matches.size == 1)
                            exportThroughChooser(id, file, matches.single().getInt("bytes"))
                        }
                    }
                }
                back()
            }
            checkCase("saved file counts and logical bytes reconcile with the actual synthetic inventory") {
                val summary = invoke("saved") as JSONObject; val unique = mutableMapOf<String, Int>()
                for (n in 0 until inventories.length()) {
                    val assets = inventories.getJSONObject(n).getJSONArray("assets")
                    for (a in 0 until assets.length()) { val file = assets.getJSONObject(a); unique[file.getString("sha256")] = file.getInt("bytes") }
                }
                check(summary.getInt("complete") == 2 && summary.getInt("partial") == 0)
                check(summary.getInt("files") == unique.size && summary.getLong("logicalBytes") == unique.values.sum().toLong())
                report.put("savedSummary", summary.put("materials", summary.getJSONArray("materials").length()))
                if (phase == "save") {
                    val assets = counts.filterKeys { it.contains("/assets/") }
                    val byHash = assets.entries.groupBy { it.key.substringAfter("/assets/").substringBefore('?') }
                    check(byHash.values.all { entries -> entries.sumOf { it.value.get() } == 1 }) { "Duplicate content-hash fetch across packs" }
                    check(byHash.size == unique.size)
                } else check(counts.isEmpty()) { "Cold phase sent synthetic network traffic" }
            }
            report.put("passed", true)
            if (phase == "save") receipt.writeText(report.toString())
        } catch (e: Throwable) {
            report.put("failure", JSONObject().put("check", step).put("type", e.javaClass.simpleName).put("message", e.message?.take(160)))
            observeBack("failure")
        } finally {
            observeBack("final", finish = true)
            observationOnly("report") { report.put("backDiagnostics", backDiagnosticReport()) }
            observationOnly("native-report") { report.put("nativeDecorDiagnostics", nativeDiagnosticReport()) }
            activity?.let { test.runOnMainSync { it.finish() } }
            OfflineSession.current = null; OfflineSession.generation.incrementAndGet() // Retain encrypted restore binding for the cold process.
            report.put("nativeTransport", "Process-local synthetic HTTPS responder; cold phase refuses before reading any bytes; no sockets")
                .put("deniedAttempts", denied.get()).put("requestCounts", JSONObject(counts.mapValues { it.value.get() }))
                .put("sampledHighPssKiB", highPss).put("limitations", "Disposable reader module, not signed-candidate or Expo navigation acceptance. Synthetic fake transport. FullscreenObserved distinguishes real fullscreen from the supported dialog fallback. No physical-device/storage-full claim. ABI/translation evidence is supplied by the host driver.")
        }
        return budgetReport(report)
    }
}
