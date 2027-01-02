package com.elivo.autofill.probe

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.text.InputType
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import com.elivo.autofill.AutofillFieldMatcher
import java.lang.ref.WeakReference

/**
 * TEMPORARY, DIAGNOSTIC-ONLY AccessibilityService for inspecting Google Forms
 * accessibility trees inside Chrome (com.android.chrome).
 *
 * Strictly read-only and privacy-bounded:
 * - Restricted to com.android.chrome only (OS config + runtime check).
 * - Never reads or logs text entered into editable or password fields.
 * - Never clicks, fills, modifies, uploads, or stores any form data.
 * - Local Logcat output only under tag "ElivoAccessibilityProbe".
 */
class ElivoAccessibilityProbeService : AccessibilityService() {
  companion object {
    private const val LOG_TAG = "ElivoAccessibilityProbe"
    private const val TARGET_PACKAGE = "com.android.chrome"
    private const val MAX_NODES = 500
    private const val MAX_DEPTH = 40
    private const val MAX_TEXT_LENGTH = 100
    private const val FOCUS_THROTTLE_MS = 800L
    private const val CONTENT_THROTTLE_MS = 2500L
    private const val PENDING_FILL_TTL_MS = 4000L
    private const val PENDING_FILL_RETRY_INTERVAL_MS = 250L
    private const val SUMMARY_CHANNEL_ID = "elivo-assisted-fill-summary"
    private const val SUMMARY_NOTIFICATION_ID = 41088

    @Volatile
    private var activeRef: WeakReference<ElivoAccessibilityProbeService>? = null
    private val activeRefLock = Any()

    fun getActiveInstance(): ElivoAccessibilityProbeService? =
      synchronized(activeRefLock) { activeRef?.get() }

    private fun registerActiveInstance(instance: ElivoAccessibilityProbeService) {
      synchronized(activeRefLock) {
        activeRef = WeakReference(instance)
      }
    }

    private fun unregisterActiveInstance(instance: ElivoAccessibilityProbeService): Boolean {
      return synchronized(activeRefLock) {
        if (activeRef?.get() === instance) {
          activeRef = null
          true
        } else {
          false
        }
      }
    }

    /**
     * Checks Android's actual enabled-accessibility-services state (for status
     * messaging only; never authorizes a direct fill without an active instance).
     */
    fun isEnabledInSystemSettings(context: Context): Boolean {
      val expectedComponent = ComponentName(context, ElivoAccessibilityProbeService::class.java)
      try {
        val manager = context.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager
        val enabledList = manager?.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
        if (enabledList != null) {
          val found = enabledList.any { info ->
            val serviceInfo = info.resolveInfo?.serviceInfo ?: return@any false
            serviceInfo.packageName == expectedComponent.packageName &&
              serviceInfo.name == expectedComponent.className
          }
          if (found) return true
        }
      } catch (_: Exception) {
        // Fall through to Settings.Secure check.
      }
      return try {
        val raw = Settings.Secure.getString(
          context.contentResolver,
          Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
        ) ?: return false
        raw.split(':').any { entry ->
          ComponentName.unflattenFromString(entry) == expectedComponent
        }
      } catch (_: Exception) {
        false
      }
    }
  }

  /**
   * Thread-safe, one-shot state machine for a pending user-initiated direct fill.
   * Ensures each tile tap executes at most once, survives failed shade dismissal
   * until the TTL expires, and prevents stale callbacks from consuming newer requests.
   */
  internal class PendingDirectFillTracker {
    private var expiresAtMs: Long = 0L
    private var token: Long = 0L

    @Synchronized
    fun arm(nowMs: Long, ttlMs: Long = PENDING_FILL_TTL_MS): Long {
      token += 1L
      expiresAtMs = nowMs + ttlMs
      return token
    }

    @Synchronized
    fun isExpired(nowMs: Long): Boolean {
      return expiresAtMs > 0L && nowMs > expiresAtMs
    }

    @Synchronized
    fun isActive(nowMs: Long, expectedToken: Long? = null): Boolean {
      if (expiresAtMs == 0L) return false
      if (nowMs > expiresAtMs) return false
      if (expectedToken != null && token != expectedToken) return false
      return true
    }

    @Synchronized
    fun tryConsume(nowMs: Long, expectedToken: Long? = null): Boolean {
      if (!isActive(nowMs, expectedToken)) return false
      expiresAtMs = 0L
      return true
    }

    @Synchronized
    fun cancel() {
      expiresAtMs = 0L
    }
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private val pendingFillTracker = PendingDirectFillTracker()
  private var pendingRetryRunnable: Runnable? = null
  private var lastObservedActivePkg: String? = null
  private var activeAutoScrollRun: AssistedFillCoordinator.AutoScrollRun? = null
  private var autoScrollRunnable: Runnable? = null

  internal data class CapturedMappedField(
    val inputId: Int,
    val label: String,
    val supportsSetText: Boolean,
    val boundsTop: Int = 0,
  )

  internal data class ChromeFormCapture(
    val mappedFields: List<CapturedMappedField>,
    val nonEditableWebViewTexts: List<String>,
    val liveNodesByInputId: Map<Int, AccessibilityNodeInfo>,
    val urlBarCheck: AutofillFieldMatcher.GoogleFormsUrlCheck =
      AutofillFieldMatcher.GoogleFormsUrlCheck.UNKNOWN,
    val visibleEditablePositions: List<Pair<Int, Int>> = emptyList(),
    val visibleTextsWithTop: List<Pair<String, Int>> = emptyList(),
  )

  private var dumpCounter = 0
  private var lastDumpElapsedMs = 0L

  private class ProbeStats {
    var totalNodes = 0
    var maxDepth = 0
    var editableCount = 0
    var nonEditableTextCount = 0
    var labeledByCount = 0
    var contentDescCount = 0
    var truncated = false
    val snapshots = mutableListOf<ProbeNodeSnapshot>()
  }

  internal data class ProbeNodeSnapshot(
    val nodeId: Int,
    val parentId: Int,
    val childIndex: Int,
    val depth: Int,
    val className: String,
    val viewId: String,
    val isEditable: Boolean,
    val isPassword: Boolean,
    val isVisible: Boolean,
    val insideWebView: Boolean,
    val left: Int,
    val top: Int,
    val right: Int,
    val bottom: Int,
    val safeText: String,
  ) {
    val hasPositiveArea: Boolean
      get() = right > left && bottom > top
  }

  internal data class LabelInputMapping(
    val label: String,
    val labelId: Int,
    val inputId: Int,
    val confidence: String,
  )

  internal sealed class MappingDecision {
    data class Mapped(val mapping: LabelInputMapping) : MappingDecision()
    data class Unmapped(val inputId: Int, val reason: String) : MappingDecision()
  }

  /**
   * Maps visible, non-password WebView EditText nodes to an immediately preceding
   * meaningful TextView sibling sharing the same parent and valid vertical bounds,
   * with a narrow fallback when a single standalone required marker ("*") sits
   * between the label and the input.
   *
   * Strictly avoids global positional indexing, browser UI nodes, invisible or
   * zero-area nodes, boilerplate/account/footer text, and ambiguous pairings.
   */
  internal object GoogleFormsLabelMapper {
    private const val MIN_LABEL_LENGTH = 2
    private const val MAX_LABEL_LENGTH = 80
    private const val REQUIRED_MARKER_TEXT = "*"
    private const val VERTICAL_OVERLAP_TOLERANCE_PX = 8
    private const val MIN_MAX_VERTICAL_GAP_PX = 350
    private const val MAX_GAP_INPUT_HEIGHT_MULTIPLIER = 4
    private const val AMBIGUOUS_PRECEDING_GAP_PX = 160
    private const val MAX_MARKER_HORIZONTAL_GAP_PX = 100
    private const val MAX_MARKER_WRAPPED_VERTICAL_GAP_PX = 48
    private const val CHROME_VIEW_ID_PREFIX = "com.android.chrome:id/"

    private val LETTER_REGEX = Regex("[A-Za-z]")
    private val EMAIL_REGEX = Regex("""\S+@\S+\.\S+""")
    private val EXCLUDED_LABELS = setOf(
      "your answer",
      "required",
      "not shared",
      "draft saved",
      "switch account",
      "clear form",
      "submit",
      "contact form owner",
      "terms of service",
      "privacy policy",
      "report",
      "forms",
      "never submit passwords through google forms.",
      "does this form look suspicious?",
      "this content is neither created nor endorsed by google.",
      "this content is neither created nor endorsed by google. -",
    )

    fun evaluate(snapshots: List<ProbeNodeSnapshot>): List<MappingDecision> {
      val byParent = snapshots.groupBy { it.parentId }
      val usedLabelIds = mutableSetOf<Int>()
      val decisions = mutableListOf<MappingDecision>()

      for (node in snapshots) {
        if (!isCandidateEditableInput(node)) continue

        val siblings = byParent[node.parentId].orEmpty()
        val prevMatches = siblings.filter { it.childIndex == node.childIndex - 1 }
        if (prevMatches.size != 1) {
          decisions.add(
            MappingDecision.Unmapped(
              node.nodeId,
              if (prevMatches.isEmpty()) "no_preceding_sibling" else "ambiguous_sibling_index",
            ),
          )
          continue
        }

        val prev = prevMatches[0]
        val candidateLabel: ProbeNodeSnapshot
        val requiredMarker: ProbeNodeSnapshot?

        if (isCandidateLabelTextView(prev)) {
          candidateLabel = prev
          requiredMarker = null
        } else if (isCandidateRequiredMarker(prev)) {
          val labelMatches = siblings.filter { it.childIndex == node.childIndex - 2 }
          if (labelMatches.size != 1) {
            decisions.add(
              MappingDecision.Unmapped(
                node.nodeId,
                if (labelMatches.isEmpty()) "no_preceding_label_before_marker" else "ambiguous_sibling_index",
              ),
            )
            continue
          }
          candidateLabel = labelMatches[0]
          if (!isCandidateLabelTextView(candidateLabel)) {
            decisions.add(MappingDecision.Unmapped(node.nodeId, "preceding_sibling_not_label"))
            continue
          }
          requiredMarker = prev
        } else {
          decisions.add(MappingDecision.Unmapped(node.nodeId, "preceding_sibling_not_label"))
          continue
        }

        if (candidateLabel.nodeId in usedLabelIds) {
          decisions.add(MappingDecision.Unmapped(node.nodeId, "label_already_used"))
          continue
        }
        if (!hasValidLabelAboveInputBounds(candidateLabel, node)) {
          decisions.add(MappingDecision.Unmapped(node.nodeId, "invalid_relative_bounds"))
          continue
        }
        if (requiredMarker != null && (
            !hasValidLabelAboveInputBounds(requiredMarker, node) ||
              !isMarkerAssociatedWithLabel(requiredMarker, candidateLabel)
            )
        ) {
          decisions.add(MappingDecision.Unmapped(node.nodeId, "invalid_marker_bounds"))
          continue
        }
        if (hasAmbiguousPrecedingLabel(candidateLabel, siblings, node)) {
          decisions.add(MappingDecision.Unmapped(node.nodeId, "ambiguous_multiple_labels"))
          continue
        }

        usedLabelIds.add(candidateLabel.nodeId)
        decisions.add(
          MappingDecision.Mapped(
            LabelInputMapping(
              label = candidateLabel.safeText,
              labelId = candidateLabel.nodeId,
              inputId = node.nodeId,
              confidence = "high",
            ),
          ),
        )
      }
      return decisions
    }

    private fun isCandidateEditableInput(node: ProbeNodeSnapshot): Boolean {
      if (!node.insideWebView) return false
      if (!node.isEditable || node.isPassword) return false
      if (!node.className.contains("EditText")) return false
      if (node.viewId.startsWith(CHROME_VIEW_ID_PREFIX)) return false
      if (!node.isVisible || !node.hasPositiveArea) return false
      return true
    }

    private fun isValidWebViewTextView(node: ProbeNodeSnapshot): Boolean {
      if (!node.insideWebView) return false
      if (node.isEditable || node.isPassword) return false
      if (node.className != "android.widget.TextView") return false
      if (node.viewId.startsWith(CHROME_VIEW_ID_PREFIX)) return false
      if (!node.isVisible || !node.hasPositiveArea) return false
      return true
    }

    private fun isCandidateLabelTextView(node: ProbeNodeSnapshot): Boolean {
      if (!isValidWebViewTextView(node)) return false
      return isMeaningfulLabelText(node.safeText)
    }

    private fun isCandidateRequiredMarker(node: ProbeNodeSnapshot): Boolean {
      if (!isValidWebViewTextView(node)) return false
      return node.safeText.trim() == REQUIRED_MARKER_TEXT
    }

    private fun isMarkerAssociatedWithLabel(
      marker: ProbeNodeSnapshot,
      label: ProbeNodeSnapshot,
    ): Boolean {
      val labelHeight = label.bottom - label.top
      val hasVerticalOverlap = minOf(marker.bottom, label.bottom) > maxOf(marker.top, label.top)
      if (hasVerticalOverlap) {
        val maxHorizontalGap = maxOf(MAX_MARKER_HORIZONTAL_GAP_PX, labelHeight * 2)
        val gapAfterLabel = marker.left - label.right
        return gapAfterLabel >= -VERTICAL_OVERLAP_TOLERANCE_PX && gapAfterLabel <= maxHorizontalGap
      }
      val wrappedGap = marker.top - label.bottom
      val maxWrappedGap = maxOf(MAX_MARKER_WRAPPED_VERTICAL_GAP_PX, labelHeight)
      val hasHorizontalOverlap = minOf(marker.right, label.right) > maxOf(marker.left, label.left)
      return wrappedGap >= -VERTICAL_OVERLAP_TOLERANCE_PX &&
        wrappedGap <= maxWrappedGap &&
        hasHorizontalOverlap
    }

    private fun isMeaningfulLabelText(raw: String): Boolean {
      val text = raw.trim()
      if (text.length !in MIN_LABEL_LENGTH..MAX_LABEL_LENGTH) return false
      if (!LETTER_REGEX.containsMatchIn(text)) return false
      if (EMAIL_REGEX.containsMatchIn(text)) return false
      val lower = text.lowercase()
      if (lower in EXCLUDED_LABELS) return false
      // Reject sentence-like descriptions / disclaimers (6+ words ending with a period).
      if (text.endsWith('.') && text.split(Regex("\\s+")).size >= 6) return false
      return true
    }

    private fun hasValidLabelAboveInputBounds(
      label: ProbeNodeSnapshot,
      input: ProbeNodeSnapshot,
    ): Boolean {
      if (label.top >= input.top) return false
      if (label.bottom > input.top + VERTICAL_OVERLAP_TOLERANCE_PX) return false
      val inputHeight = input.bottom - input.top
      val maxGap = maxOf(MIN_MAX_VERTICAL_GAP_PX, inputHeight * MAX_GAP_INPUT_HEIGHT_MULTIPLIER)
      if (input.top - label.bottom > maxGap) return false
      val hasHorizontalOverlap = minOf(label.right, input.right) > maxOf(label.left, input.left)
      return hasHorizontalOverlap
    }

    private fun hasAmbiguousPrecedingLabel(
      label: ProbeNodeSnapshot,
      siblings: List<ProbeNodeSnapshot>,
      input: ProbeNodeSnapshot,
    ): Boolean {
      val before = siblings.firstOrNull { it.childIndex == label.childIndex - 1 } ?: return false
      if (!isCandidateLabelTextView(before)) return false
      if (before.top >= label.top) return false
      if (before.bottom > label.top + VERTICAL_OVERLAP_TOLERANCE_PX) return false
      if (label.top - before.bottom > AMBIGUOUS_PRECEDING_GAP_PX) return false
      return minOf(before.right, input.right) > maxOf(before.left, input.left)
    }
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    registerActiveInstance(this)
    Log.i(
      LOG_TAG,
      "Probe connected (id=${System.identityHashCode(this)}, target=$TARGET_PACKAGE)",
    )
  }

  override fun onUnbind(intent: Intent?): Boolean {
    clearPendingDirectFill()
    cancelActiveAutoScroll(appContext = applicationContext, reason = "service_unbound")
    val wasActive = unregisterActiveInstance(this)
    if (wasActive) {
      AssistedFillCoordinator.clearSession()
    }
    Log.i(
      LOG_TAG,
      "Probe unbound (id=${System.identityHashCode(this)}, wasActive=$wasActive)",
    )
    return super.onUnbind(intent)
  }

  override fun onDestroy() {
    clearPendingDirectFill()
    cancelActiveAutoScroll(appContext = applicationContext, reason = "service_destroyed")
    val wasActive = unregisterActiveInstance(this)
    if (wasActive) {
      AssistedFillCoordinator.clearSession()
    }
    Log.i(
      LOG_TAG,
      "Probe destroyed (id=${System.identityHashCode(this)}, wasActive=$wasActive)",
    )
    super.onDestroy()
  }

  /**
   * Queues a one-shot user-initiated direct fill triggered by the Quick Settings tile,
   * attempts to dismiss the notification shade (best-effort; HyperOS Control Center
   * may return false), and waits asynchronously within the 4s TTL for Chrome to
   * become the active window before executing direct fill at most once.
   */
  internal fun requestDirectFillFromTile(appContext: Context): Boolean {
    clearPendingDirectFill()
    val token = pendingFillTracker.arm(SystemClock.elapsedRealtime(), PENDING_FILL_TTL_MS)
    Log.i(LOG_TAG, "directFill: queued one-shot request (token=$token ttl=${PENDING_FILL_TTL_MS}ms)")

    val dismissed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      try {
        performGlobalAction(GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE)
      } catch (error: Exception) {
        Log.e(LOG_TAG, "directFill: failed to dismiss notification shade", error)
        false
      }
    } else {
      false
    }
    Log.i(LOG_TAG, "directFill: dismissShade=$dismissed sdk=${Build.VERSION.SDK_INT}")

    if (!dismissed) {
      Log.i(LOG_TAG, "directFill: waiting asynchronously for Chrome to become active (ttl=${PENDING_FILL_TTL_MS}ms)")
    }
    schedulePendingFillRetry(appContext, token, PENDING_FILL_RETRY_INTERVAL_MS)
    return dismissed
  }

  private fun schedulePendingFillRetry(appContext: Context, token: Long, delayMs: Long) {
    pendingRetryRunnable?.let { mainHandler.removeCallbacks(it) }
    val runnable = Runnable {
      handlePendingFillRetryTick(appContext, token)
    }
    pendingRetryRunnable = runnable
    mainHandler.postDelayed(runnable, delayMs)
  }

  private fun clearPendingDirectFill() {
    pendingFillTracker.cancel()
    pendingRetryRunnable?.let { mainHandler.removeCallbacks(it) }
    pendingRetryRunnable = null
    lastObservedActivePkg = null
  }

  private fun hasActivePendingDirectFill(): Boolean {
    val now = SystemClock.elapsedRealtime()
    if (pendingFillTracker.isExpired(now)) {
      clearPendingDirectFill()
      Log.w(LOG_TAG, "directFill: pending request expired")
      return false
    }
    return pendingFillTracker.isActive(now)
  }

  private fun handlePendingFillRetryTick(appContext: Context, token: Long) {
    val now = SystemClock.elapsedRealtime()
    if (pendingFillTracker.isExpired(now)) {
      val lastPkg = lastObservedActivePkg ?: "none"
      clearPendingDirectFill()
      Log.w(
        LOG_TAG,
        "directFill: pending request expired while waiting for Chrome (token=$token lastActivePkg=$lastPkg)",
      )
      notifyDirectFillMessage(
        appContext,
        "Elivo Assisted Autofill",
        "Could not return to Chrome in time. Open the Google Form and tap Fill with Elivo again.",
        logContext = "pending_expired",
      )
      return
    }
    if (!pendingFillTracker.isActive(now, token)) {
      // Already consumed, cancelled, or superseded by a newer request.
      return
    }

    val activeRoot = rootInActiveWindow
    val activePkg = activeRoot?.packageName?.toString()
    activeRoot?.let { safeRecycle(it) }
    lastObservedActivePkg = activePkg

    when {
      activePkg == TARGET_PACKAGE -> {
        consumePendingDirectFill(appContext, trigger = "retry_chrome_active", expectedToken = token)
      }
      activePkg == null || activePkg == "com.android.systemui" || activePkg == packageName -> {
        // Quick Settings shade / HyperOS Control Center is still closing; keep waiting within TTL.
        schedulePendingFillRetry(appContext, token, PENDING_FILL_RETRY_INTERVAL_MS)
      }
      else -> {
        clearPendingDirectFill()
        Log.w(LOG_TAG, "directFill: cancelled while waiting (reason=other_app_active pkg=$activePkg)")
      }
    }
  }

  private fun consumePendingDirectFill(
    appContext: Context,
    trigger: String,
    expectedToken: Long? = null,
  ) {
    val now = SystemClock.elapsedRealtime()
    if (pendingFillTracker.isExpired(now)) {
      clearPendingDirectFill()
      Log.w(LOG_TAG, "directFill: pending request expired before execution (trigger=$trigger)")
      return
    }
    if (!pendingFillTracker.tryConsume(now, expectedToken)) {
      return
    }
    pendingRetryRunnable?.let { mainHandler.removeCallbacks(it) }
    pendingRetryRunnable = null

    // Never fill Chrome in the background if another app took the active window.
    val activeRoot = rootInActiveWindow
    val activePkg = activeRoot?.packageName?.toString()
    activeRoot?.let { safeRecycle(it) }
    if (activePkg != null && activePkg != TARGET_PACKAGE && activePkg != "com.android.systemui" && activePkg != packageName) {
      Log.w(LOG_TAG, "directFill: aborted (trigger=$trigger reason=other_app_active pkg=$activePkg)")
      return
    }

    when (val result = AssistedFillCoordinator.captureSession(appContext, this)) {
      is AssistedFillCoordinator.SessionCaptureResult.Created -> {
        val run = AssistedFillCoordinator.beginAutoScrollRun(
          sessionId = result.preview.sessionId,
          userSkippedLabels = emptySet(),
          unlockedSensitiveValues = emptyMap(),
        )
        if (run != null && startAutoScrollTraversal(appContext, run, initialDelayMs = 50L)) {
          Log.i(
            LOG_TAG,
            "directFill: started automatic fill+scroll trigger=$trigger items=${result.preview.items.size}",
          )
        } else {
          AssistedFillCoordinator.clearSession()
          Log.w(LOG_TAG, "directFill: aborted (trigger=$trigger reason=could_not_start_auto_scroll)")
          notifyDirectFillMessage(
            appContext,
            "Elivo Assisted Autofill",
            "Could not start automatic filling (session expired). Please try again.",
            logContext = "auto_scroll_start_failed",
          )
        }
      }
      AssistedFillCoordinator.SessionCaptureResult.UrlBarUnavailable -> {
        Log.w(LOG_TAG, "directFill: aborted (trigger=$trigger reason=url_bar_unavailable)")
        notifyDirectFillMessage(
          appContext,
          "Elivo Assisted Autofill",
          ElivoFormFillTileService.MSG_URL_BAR_HIDDEN,
          logContext = "url_bar_notice",
        )
      }
      AssistedFillCoordinator.SessionCaptureResult.NotGoogleFormsPage -> {
        Log.w(LOG_TAG, "directFill: aborted (trigger=$trigger reason=not_google_forms)")
        notifyDirectFillMessage(
          appContext,
          "Elivo Assisted Autofill",
          ElivoFormFillTileService.MSG_NOT_GOOGLE_FORMS,
          logContext = "non_forms_notice",
        )
      }
      AssistedFillCoordinator.SessionCaptureResult.NoChromeWindow -> {
        Log.w(LOG_TAG, "directFill: aborted (trigger=$trigger reason=no_chrome_window)")
        notifyDirectFillMessage(
          appContext,
          "Elivo Assisted Autofill",
          ElivoFormFillTileService.MSG_NO_CHROME_FORM,
          logContext = "no_chrome_notice",
        )
      }
    }
  }

  private fun notifyDirectFillMessage(
    appContext: Context,
    title: String,
    message: String,
    logContext: String,
  ) {
    val noticeIntent = Intent(appContext, AssistedFillActivity::class.java).apply {
      setPackage(appContext.packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      putExtra(AssistedFillActivity.EXTRA_SUMMARY_TITLE, title)
      putExtra(AssistedFillActivity.EXTRA_ERROR_MESSAGE, message)
    }
    val launched = launchAssistedActivity(appContext, noticeIntent, logContext = logContext)
    postSummaryNotificationFallback(appContext, noticeIntent, title, message, launched)
  }

  private fun launchAssistedActivity(appContext: Context, intent: Intent, logContext: String): Boolean {
    return try {
      appContext.startActivity(intent)
      true
    } catch (error: Exception) {
      Log.e(LOG_TAG, "assistedFill: startActivity failed (context=$logContext)", error)
      false
    }
  }

  private fun findChromeRootWindow(): Pair<AccessibilityNodeInfo, String>? {
    val activeRoot = rootInActiveWindow
    if (activeRoot != null) {
      val activePkg = activeRoot.packageName?.toString() ?: ""
      if (activePkg == TARGET_PACKAGE) {
        return activeRoot to "rootInActiveWindow"
      }
      Log.i(LOG_TAG, "capture: rootInActiveWindow pkg='$activePkg', scanning interactive windows for $TARGET_PACKAGE")
      safeRecycle(activeRoot)
    } else {
      Log.i(LOG_TAG, "capture: rootInActiveWindow=null, scanning interactive windows for $TARGET_PACKAGE")
    }

    val allWindows = windows
    if (allWindows.isNullOrEmpty()) {
      Log.w(LOG_TAG, "capture: interactive windows list empty")
      return null
    }
    Log.i(LOG_TAG, "capture: inspecting ${allWindows.size} interactive window(s)")
    var bestRoot: AccessibilityNodeInfo? = null
    var bestScore = Int.MIN_VALUE
    var bestDesc = ""
    for (window in allWindows) {
      try {
        if (window.type != AccessibilityWindowInfo.TYPE_APPLICATION) continue
        val candidate = window.root ?: continue
        val pkg = candidate.packageName?.toString() ?: ""
        if (pkg != TARGET_PACKAGE) {
          safeRecycle(candidate)
          continue
        }
        val score = (if (window.isActive) 1000 else 0) + (if (window.isFocused) 500 else 0) + window.layer
        if (score > bestScore) {
          bestRoot?.let { safeRecycle(it) }
          bestRoot = candidate
          bestScore = score
          bestDesc = "windows[id=${window.id},layer=${window.layer},active=${window.isActive},focused=${window.isFocused}]"
        } else {
          safeRecycle(candidate)
        }
      } finally {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
          @Suppress("DEPRECATION")
          window.recycle()
        }
      }
    }
    if (bestRoot == null) {
      Log.w(LOG_TAG, "capture: no $TARGET_PACKAGE application window found")
      return null
    }
    return bestRoot to bestDesc
  }

  /**
   * User-initiated capture of the active Chrome form for AssistedFillActivity preview.
   * Scans interactive windows when Quick Settings shade (com.android.systemui) owns
   * rootInActiveWindow. Does NOT read editable/password values or perform filling.
   */
  internal fun captureActiveChromeForm(): ChromeFormCapture? {
    val (root, source) = findChromeRootWindow() ?: return null
    val rawNodesById = mutableMapOf<Int, AccessibilityNodeInfo>()
    val stats = ProbeStats()
    val keepNodeIds = mutableSetOf<Int>()
    try {
      Log.i(LOG_TAG, "capture: using Chrome window from $source")
      collectCaptureNodes(
        node = root,
        parentId = -1,
        childIndex = 0,
        depth = 0,
        ancestorIsWebView = false,
        stats = stats,
        rawNodesById = rawNodesById,
      )

      val decisions = GoogleFormsLabelMapper.evaluate(stats.snapshots)
      val snapshotById = stats.snapshots.associateBy { it.nodeId }
      val mappedFields = mutableListOf<CapturedMappedField>()
      val liveNodes = mutableMapOf<Int, AccessibilityNodeInfo>()
      for (decision in decisions) {
        if (decision !is MappingDecision.Mapped) continue
        val m = decision.mapping
        val inputNode = rawNodesById[m.inputId] ?: continue
        val supportsSetText = inputNode.actionList.any { it.id == AccessibilityNodeInfo.ACTION_SET_TEXT }
        val boundsTop = snapshotById[m.inputId]?.top ?: 0
        mappedFields.add(CapturedMappedField(m.inputId, m.label, supportsSetText, boundsTop))
        liveNodes[m.inputId] = inputNode
        keepNodeIds.add(m.inputId)
      }

      val nonEditableWebViewTexts = stats.snapshots
        .filter { it.insideWebView && !it.isEditable && !it.isPassword && it.safeText.isNotEmpty() }
        .map { it.safeText }
      val visibleEditablePositions = stats.snapshots
        .filter {
          it.insideWebView &&
            it.isEditable &&
            !it.isPassword &&
            it.isVisible &&
            it.hasPositiveArea &&
            !it.viewId.startsWith("com.android.chrome:id/")
        }
        .map { it.childIndex to it.top }
      val visibleTextsWithTop = stats.snapshots
        .filter {
          it.insideWebView &&
            !it.isEditable &&
            !it.isPassword &&
            it.isVisible &&
            it.hasPositiveArea &&
            it.safeText.isNotEmpty() &&
            !it.viewId.startsWith("com.android.chrome:id/")
        }
        .map { it.safeText to it.top }

      val urlBarCheck = inspectChromeUrlBar(root)
      Log.i(
        LOG_TAG,
        "capture: nodes=${stats.totalNodes} visibleEditables=${visibleEditablePositions.size} " +
          "visibleTexts=${visibleTextsWithTop.size} mappedFields=${mappedFields.size} " +
          "urlCheck=$urlBarCheck source=$source",
      )
      return ChromeFormCapture(
        mappedFields = mappedFields,
        nonEditableWebViewTexts = nonEditableWebViewTexts,
        liveNodesByInputId = liveNodes,
        urlBarCheck = urlBarCheck,
        visibleEditablePositions = visibleEditablePositions,
        visibleTextsWithTop = visibleTextsWithTop,
      )
    } finally {
      for ((id, node) in rawNodesById) {
        if (id !in keepNodeIds) safeRecycle(node)
      }
      // root is stored inside rawNodesById[0] when traversed; recycle only if absent.
      if (!rawNodesById.containsKey(0)) safeRecycle(root)
    }
  }

  /**
   * Classifies Chrome's non-focused address bar (com.android.chrome:id/url_bar)
   * outside any WebView to verify an actual Google Forms URL on
   * docs.google.com/forms/... (excluding Docs, Sheets, Slides, Drawings, and
   * other sites). Never logs or stores the URL or path.
   */
  private fun inspectChromeUrlBar(root: AccessibilityNodeInfo): AutofillFieldMatcher.GoogleFormsUrlCheck {
    var visited = 0
    fun walk(node: AccessibilityNodeInfo, isRoot: Boolean, depth: Int): AutofillFieldMatcher.GoogleFormsUrlCheck? {
      if (visited >= MAX_NODES || depth > MAX_DEPTH) {
        if (!isRoot) safeRecycle(node)
        return null
      }
      visited++
      val cls = node.className?.toString() ?: ""
      if (cls == "android.webkit.WebView") {
        if (!isRoot) safeRecycle(node)
        return null
      }
      val viewId = node.viewIdResourceName ?: ""
      if (viewId == "com.android.chrome:id/url_bar") {
        val result = if (!node.isFocused && !node.isPassword) {
          AutofillFieldMatcher.classifyChromeUrlBar(node.text?.toString())
        } else {
          AutofillFieldMatcher.GoogleFormsUrlCheck.UNKNOWN
        }
        if (!isRoot) safeRecycle(node)
        return result
      }
      var found: AutofillFieldMatcher.GoogleFormsUrlCheck? = null
      val childCount = node.childCount
      for (i in 0 until childCount) {
        if (visited >= MAX_NODES) break
        val child = node.getChild(i) ?: continue
        val candidate = walk(child, isRoot = false, depth = depth + 1)
        if (candidate != null) {
          found = candidate
          break
        }
      }
      if (!isRoot) safeRecycle(node)
      return found
    }
    return walk(root, isRoot = true, depth = 0) ?: AutofillFieldMatcher.GoogleFormsUrlCheck.UNKNOWN
  }

  private fun collectCaptureNodes(
    node: AccessibilityNodeInfo,
    parentId: Int,
    childIndex: Int,
    depth: Int,
    ancestorIsWebView: Boolean,
    stats: ProbeStats,
    rawNodesById: MutableMap<Int, AccessibilityNodeInfo>,
  ) {
    if (stats.totalNodes >= MAX_NODES || depth > MAX_DEPTH) {
      stats.truncated = true
      return
    }
    val nodeId = stats.totalNodes++
    rawNodesById[nodeId] = node

    val cls = sanitize(node.className) ?: ""
    val viewId = sanitize(node.viewIdResourceName) ?: ""
    val isEditable = isSensitiveOrEditable(node)
    val isPassword = node.isPassword
    val visible = node.isVisibleToUser
    val rect = Rect()
    node.getBoundsInScreen(rect)
    val safeText = if (isEditable) "" else (sanitize(node.text) ?: "")

    stats.snapshots.add(
      ProbeNodeSnapshot(
        nodeId = nodeId,
        parentId = parentId,
        childIndex = childIndex,
        depth = depth,
        className = cls,
        viewId = viewId,
        isEditable = isEditable,
        isPassword = isPassword,
        isVisible = visible,
        insideWebView = ancestorIsWebView,
        left = rect.left,
        top = rect.top,
        right = rect.right,
        bottom = rect.bottom,
        safeText = safeText,
      ),
    )

    val nextAncestorIsWebView = ancestorIsWebView || cls == "android.webkit.WebView"
    val childCount = node.childCount
    for (i in 0 until childCount) {
      if (stats.totalNodes >= MAX_NODES) {
        stats.truncated = true
        break
      }
      val child = node.getChild(i) ?: continue
      collectCaptureNodes(child, nodeId, i, depth + 1, nextAncestorIsWebView, stats, rawNodesById)
    }
  }

  /**
   * Inserts a user-confirmed value into a single editable non-password node using
   * ACTION_SET_TEXT. Never logs the value. Fails gracefully per field.
   */
  internal fun fillSingleNodeWithSetText(node: AccessibilityNodeInfo?, value: String): FieldFillOutcome {
    if (node == null) return FieldFillOutcome.NODE_STALE
    if (value.isBlank()) return FieldFillOutcome.MISSING_VALUE
    return try {
      if (!node.refresh()) return FieldFillOutcome.NODE_STALE
      if (!node.isEditable || node.isPassword || isPasswordInputType(node) || !node.isVisibleToUser || !node.isEnabled) {
        return FieldFillOutcome.NON_EDITABLE_OR_PASSWORD
      }
      val supportsSetText = node.actionList.any { it.id == AccessibilityNodeInfo.ACTION_SET_TEXT }
      if (!supportsSetText) return FieldFillOutcome.UNSUPPORTED_ACTION
      val args = Bundle().apply {
        putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value)
      }
      var ok = node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
      if (!ok && !node.isFocused) {
        // Some Chrome WebView inputs require focus before accepting ACTION_SET_TEXT.
        node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        if (node.refresh()) {
          ok = node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        }
      }
      if (ok) FieldFillOutcome.FILLED else FieldFillOutcome.FAILED
    } catch (_: Exception) {
      FieldFillOutcome.FAILED
    }
  }

  /**
   * Starts automatic forward-scrolling traversal after the user explicitly
   * approves filling in AssistedFillActivity. Runs asynchronously via
   * mainHandler, deduplicates fields, verifies scroll progress, and clears all
   * session secrets upon completion, expiry, cancellation, or app switch.
   */
  internal fun startAutoScrollTraversal(
    appContext: Context,
    run: AssistedFillCoordinator.AutoScrollRun,
    initialDelayMs: Long = AutoScrollProgressPolicy.SCROLL_INITIAL_DELAY_MS,
  ): Boolean {
    cancelActiveAutoScroll()
    if (!AssistedFillCoordinator.isSessionValidForAutoScroll(run.sessionId)) {
      run.clearSecrets()
      return false
    }
    activeAutoScrollRun = run
    Log.i(LOG_TAG, "autoScroll: started (token=${run.runToken} initialDelayMs=$initialDelayMs)")
    scheduleAutoScrollStep(appContext, run, initialDelayMs, waitTicks = 0)
    return true
  }

  private fun scheduleAutoScrollStep(
    appContext: Context,
    run: AssistedFillCoordinator.AutoScrollRun,
    delayMs: Long,
    waitTicks: Int,
  ) {
    autoScrollRunnable?.let { mainHandler.removeCallbacks(it) }
    val runnable = Runnable {
      handleAutoScrollStep(appContext, run, waitTicks)
    }
    autoScrollRunnable = runnable
    mainHandler.postDelayed(runnable, delayMs)
  }

  private fun cancelActiveAutoScroll(appContext: Context? = null, reason: String = "cancelled") {
    autoScrollRunnable?.let { mainHandler.removeCallbacks(it) }
    autoScrollRunnable = null
    val previous = activeAutoScrollRun
    activeAutoScrollRun = null
    if (previous != null) {
      previous.waitingForScrollSettle = false
      previous.cancelled = true
      previous.clearSecrets()
      Log.w(
        LOG_TAG,
        "autoScroll: cancelled reason=$reason steps=${previous.scrollSteps} " +
          "filled=${previous.filled} skipped=${previous.skipped} failed=${previous.failed}",
      )
      if (appContext != null) {
        val summary = previous.toSummary(reason)
        val intent = Intent(appContext, AssistedFillActivity::class.java).apply {
          setPackage(appContext.packageName)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
          putExtra(AssistedFillActivity.EXTRA_SUMMARY_TITLE, "Elivo Autofill Stopped")
          putExtra(AssistedFillActivity.EXTRA_ERROR_MESSAGE, summary.formatUserMessage())
        }
        postSummaryNotificationFallback(
          appContext,
          intent,
          "Elivo Autofill Stopped",
          summary.formatUserMessage(),
          launchedActivity = false,
        )
      }
    }
  }

  private fun handleAutoScrollStep(
    appContext: Context,
    run: AssistedFillCoordinator.AutoScrollRun,
    waitTicks: Int,
  ) {
    if (activeAutoScrollRun !== run || run.cancelled) return
    run.waitingForScrollSettle = false
    if (!AssistedFillCoordinator.isSessionValidForAutoScroll(run.sessionId)) {
      finishAutoScroll(appContext, run, "session_expired")
      return
    }

    val activeRoot = rootInActiveWindow
    val activePkg = activeRoot?.packageName?.toString()
    activeRoot?.let { safeRecycle(it) }

    if (activePkg == null || activePkg == packageName || activePkg == "com.android.systemui") {
      if (waitTicks < 8) {
        scheduleAutoScrollStep(appContext, run, 250L, waitTicks + 1)
      } else {
        finishAutoScroll(appContext, run, "other_app_active")
      }
      return
    }
    if (activePkg != TARGET_PACKAGE) {
      finishAutoScroll(appContext, run, "other_app_active")
      return
    }

    val capture = captureActiveChromeForm()
    if (capture == null) {
      finishAutoScroll(appContext, run, "other_app_active")
      return
    }

    val stopReasonFromProcess: String?
    val currentSignature: String
    try {
      stopReasonFromProcess = AssistedFillCoordinator.processAutoScrollViewport(
        context = appContext,
        service = this,
        run = run,
        capture = capture,
      )
      currentSignature = AutoScrollProgressPolicy.computeViewportSignature(
        visibleEditablePositions = capture.visibleEditablePositions,
        visibleTextsWithTop = capture.visibleTextsWithTop,
      )
    } finally {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
        @Suppress("DEPRECATION")
        capture.liveNodesByInputId.values.forEach { runCatching { it.recycle() } }
      }
    }

    if (stopReasonFromProcess != null) {
      finishAutoScroll(appContext, run, stopReasonFromProcess)
      return
    }
    val targets = run.targetSensitiveFieldKeys
    if (targets != null && targets.all { it in run.processedFieldKeys }) {
      finishAutoScroll(appContext, run, "sensitive_complete")
      return
    }

    when (AutoScrollProgressPolicy.evaluateProgress(run.lastViewportSignature, currentSignature, run.noProgressCount)) {
      ScrollProgressDecision.STOP_NO_PROGRESS -> {
        finishAutoScroll(appContext, run, "end_of_form")
        return
      }
      ScrollProgressDecision.NO_PROGRESS_RETRY -> {
        run.noProgressCount++
      }
      ScrollProgressDecision.PROGRESSED -> {
        run.noProgressCount = 0
      }
    }
    run.lastViewportSignature = currentSignature

    if (run.scrollSteps >= AutoScrollProgressPolicy.MAX_AUTO_SCROLL_STEPS) {
      finishAutoScroll(appContext, run, "max_steps")
      return
    }

    val scrollResult = scrollChromeForm(forward = run.scrollForward)
    if (scrollResult == null) {
      finishAutoScroll(appContext, run, "no_scrollable_container")
      return
    }
    if (!scrollResult) {
      finishAutoScroll(appContext, run, "scroll_action_false")
      return
    }

    run.scrollSteps++
    run.waitingForScrollSettle = true
    Log.i(
      LOG_TAG,
      "autoScroll: step=${run.scrollSteps} forward=${run.scrollForward} filled=${run.filled} " +
        "skipped=${run.skipped} failed=${run.failed} noProgress=${run.noProgressCount}",
    )
    // Bounded timeout fallback in case Chrome does not emit TYPE_VIEW_SCROLLED.
    scheduleAutoScrollStep(appContext, run, AutoScrollProgressPolicy.SCROLL_EVENT_TIMEOUT_MS, waitTicks = 0)
  }

  /**
   * Selects the best scrollable node belonging to Chrome's WebView (never
   * Chrome's toolbar/omnibox or unrelated UI):
   *   tier 4: visible positive-area scrollable descendant inside WebView
   *   tier 3: visible positive-area WebView
   *   tier 2: visible positive-area non-Chrome-UI node inside WebView supporting the scroll action
   *   tier 1: refreshed WebView fallback when Chrome transiently reports vis=false / zero bounds
   */
  private fun scrollChromeForm(forward: Boolean = true): Boolean? {
    val root = rootInActiveWindow ?: return null
    if (root.packageName?.toString() != TARGET_PACKAGE) {
      safeRecycle(root)
      return null
    }
    val scrollActionId = if (forward) {
      AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
    } else {
      AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
    }
    var bestNode: AccessibilityNodeInfo? = null
    var bestTier = -1
    var bestArea = -1L
    var bestMeta = ""
    val toRecycle = mutableListOf<AccessibilityNodeInfo>()

    fun walk(node: AccessibilityNodeInfo, insideWebView: Boolean, depth: Int) {
      if (depth > MAX_DEPTH || toRecycle.size >= MAX_NODES) {
        safeRecycle(node)
        return
      }
      val cls = node.className?.toString() ?: ""
      val viewId = node.viewIdResourceName ?: ""
      val isWebView = cls == "android.webkit.WebView"
      val inWeb = insideWebView || isWebView
      val isChromeUi = viewId.startsWith("com.android.chrome:id/")
      var keep = false

      if (inWeb && !isChromeUi) {
        val supportsScroll = node.actionList.any { it.id == scrollActionId }
        if (supportsScroll) {
          val rect = Rect()
          node.getBoundsInScreen(rect)
          val width = (rect.right - rect.left).coerceAtLeast(0).toLong()
          val height = (rect.bottom - rect.top).coerceAtLeast(0).toLong()
          val area = width * height
          val visiblePositive = node.isVisibleToUser && area > 0L
          val tier = when {
            visiblePositive && !isWebView && node.isScrollable -> 4
            visiblePositive && isWebView -> 3
            visiblePositive -> 2
            isWebView -> 1
            else -> 0
          }
          if (tier > bestTier || (tier > 0 && tier == bestTier && area > bestArea)) {
            bestNode?.let { safeRecycle(it) }
            bestNode = node
            bestTier = tier
            bestArea = area
            bestMeta = "cls=$cls tier=$tier forward=$forward isWebView=$isWebView isScrollable=${node.isScrollable} vis=${node.isVisibleToUser} area=$area"
            keep = true
          }
        }
      }

      val childCount = node.childCount
      for (i in 0 until childCount) {
        if (toRecycle.size >= MAX_NODES) break
        val child = node.getChild(i) ?: continue
        walk(child, inWeb, depth + 1)
      }
      if (!keep) {
        toRecycle.add(node)
      }
    }

    return try {
      walk(root, insideWebView = false, depth = 0)
      val target = bestNode
      if (target == null || bestTier <= 0) {
        Log.w(LOG_TAG, "autoScroll: no scrollable WebView node found (forward=$forward)")
        return null
      }
      if (bestTier == 1) {
        // Revalidate transient vis=false/zero-bounds WebView before scrolling.
        if (!target.refresh()) {
          Log.w(LOG_TAG, "autoScroll: transient WebView refresh failed")
          return null
        }
        val stillSupports = target.actionList.any { it.id == scrollActionId }
        if (!stillSupports) {
          Log.w(LOG_TAG, "autoScroll: refreshed WebView no longer supports scroll action (forward=$forward)")
          return false
        }
      }
      val ok = target.performAction(scrollActionId)
      Log.i(LOG_TAG, "autoScroll: scroll attempt $bestMeta scrollOk=$ok")
      ok
    } catch (_: Exception) {
      false
    } finally {
      bestNode?.let { safeRecycle(it) }
      toRecycle.forEach { safeRecycle(it) }
    }
  }

  private fun finishAutoScroll(
    appContext: Context,
    run: AssistedFillCoordinator.AutoScrollRun,
    stopReason: String,
  ) {
    if (activeAutoScrollRun === run) {
      autoScrollRunnable?.let { mainHandler.removeCallbacks(it) }
      autoScrollRunnable = null
      activeAutoScrollRun = null
    }
    run.waitingForScrollSettle = false
    run.cancelled = true
    run.clearSecrets()

    // If pass 1 encountered enabled protected identity fields while locked,
    // request BiometricPrompt directly (no ordinary-field preview screen!).
    if (
      !run.isSensitiveFollowUp &&
      run.lockedSensitiveFieldKeys.isNotEmpty() &&
      stopReason != "session_expired" &&
      stopReason != "opt_out_blocked" &&
      stopReason != "cancelled" &&
      stopReason != "other_app_active" &&
      AssistedFillCoordinator.storePendingSensitiveFollowUp(run.sessionId, run)
    ) {
      val authCount = run.lockedSensitiveFieldKeys.size
      Log.i(
        LOG_TAG,
        "autoScroll: pass 1 complete; requesting biometric auth for $authCount protected field(s)",
      )
      val authIntent = Intent(appContext, AssistedFillActivity::class.java).apply {
        setPackage(appContext.packageName)
        addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_MULTIPLE_TASK or
            Intent.FLAG_ACTIVITY_NO_ANIMATION,
        )
        putExtra(AssistedFillActivity.EXTRA_SESSION_ID, run.sessionId)
        putExtra(AssistedFillActivity.EXTRA_AUTH_ONLY, true)
      }
      val launched = launchAssistedActivity(appContext, authIntent, logContext = "auth_only")
      if (!launched) {
        postSummaryNotificationFallback(
          appContext,
          authIntent,
          "Protected Fields Require Unlock",
          "Tap to authenticate and fill $authCount protected identity field(s).",
          launchedActivity = false,
        )
      }
      return
    }

    AssistedFillCoordinator.clearSession()

    val summary = run.toSummary(stopReason)
    val summaryText = summary.formatUserMessage()
    Log.i(
      LOG_TAG,
      "autoScroll: complete reason=$stopReason steps=${summary.scrollSteps} " +
        "filled=${summary.filled} skipped=${summary.skipped} failed=${summary.failed} " +
        "sensitiveSkipped=${summary.sensitiveSkipped}",
    )

    val summaryIntent = Intent(appContext, AssistedFillActivity::class.java).apply {
      setPackage(appContext.packageName)
      addFlags(
        Intent.FLAG_ACTIVITY_NEW_TASK or
          Intent.FLAG_ACTIVITY_MULTIPLE_TASK or
          Intent.FLAG_ACTIVITY_NO_ANIMATION,
      )
      putExtra(AssistedFillActivity.EXTRA_SUMMARY_TITLE, "Elivo Autofill Summary")
      putExtra(AssistedFillActivity.EXTRA_ERROR_MESSAGE, summaryText)
    }
    val launchedActivity = launchAssistedActivity(appContext, summaryIntent, logContext = "summary")
    postSummaryNotificationFallback(
      appContext,
      summaryIntent,
      "Elivo Autofill Summary",
      summaryText,
      launchedActivity,
    )
  }

  /**
   * Posts a lightweight local summary notification so Android 16 / HyperOS
   * background activity launch restrictions never hide the final result.
   * Contains counts and stop reason only (never profile values or URLs).
   */
  private fun postSummaryNotificationFallback(
    appContext: Context,
    tapIntent: Intent,
    title: String,
    bodyText: String,
    launchedActivity: Boolean,
  ) {
    try {
      val manager = appContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      if (!manager.areNotificationsEnabled()) return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val channel = NotificationChannel(
          SUMMARY_CHANNEL_ID,
          "Elivo Assisted Fill Summary",
          NotificationManager.IMPORTANCE_LOW,
        )
        manager.createNotificationChannel(channel)
      }
      val pending = PendingIntent.getActivity(
        appContext,
        SUMMARY_NOTIFICATION_ID,
        tapIntent,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(appContext, SUMMARY_CHANNEL_ID)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(appContext)
      }
      val notification = builder
        .setSmallIcon(com.elivo.autofill.R.drawable.elivo_qs_tile_icon)
        .setContentTitle(title)
        .setContentText(bodyText.lineSequence().firstOrNull() ?: "Auto-scroll finished.")
        .setStyle(Notification.BigTextStyle().bigText(bodyText))
        .setContentIntent(pending)
        .setAutoCancel(true)
        .build()
      manager.notify(SUMMARY_NOTIFICATION_ID, notification)
      Log.i(LOG_TAG, "autoScroll: notification posted (activityLaunched=$launchedActivity)")
    } catch (error: Exception) {
      Log.w(LOG_TAG, "autoScroll: notification skipped", error)
    }
  }

  override fun onInterrupt() {
    Log.i(LOG_TAG, "Probe interrupted")
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (event == null) return
    val eventPkg = event.packageName?.toString() ?: return
    if (eventPkg == TARGET_PACKAGE && event.eventType == AccessibilityEvent.TYPE_VIEW_SCROLLED) {
      val run = activeAutoScrollRun
      if (run != null && !run.cancelled && run.waitingForScrollSettle) {
        run.waitingForScrollSettle = false
        scheduleAutoScrollStep(
          applicationContext,
          run,
          AutoScrollProgressPolicy.SCROLL_AFTER_EVENT_SETTLE_MS,
          waitTicks = 0,
        )
        return
      }
    }
    if (hasActivePendingDirectFill()) {
      if (eventPkg == TARGET_PACKAGE) {
        val activeRoot = rootInActiveWindow
        val isChromeActive = activeRoot?.packageName?.toString() == TARGET_PACKAGE
        activeRoot?.let { safeRecycle(it) }
        if (isChromeActive) {
          consumePendingDirectFill(applicationContext, trigger = "chrome_active_event")
          return
        }
      } else if (eventPkg != "com.android.systemui" && eventPkg != packageName) {
        clearPendingDirectFill()
        Log.i(LOG_TAG, "directFill: cancelled because another app became active ($eventPkg)")
      }
    }
    if (eventPkg != TARGET_PACKAGE) return

    val now = SystemClock.elapsedRealtime()
    val throttleMs = if (event.eventType == AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) {
      CONTENT_THROTTLE_MS
    } else {
      FOCUS_THROTTLE_MS
    }
    if (now - lastDumpElapsedMs < throttleMs) return

    val root = rootInActiveWindow ?: return
    try {
      val rootPkg = root.packageName?.toString() ?: ""
      if (rootPkg != TARGET_PACKAGE) return

      lastDumpElapsedMs = now
      val dumpId = ++dumpCounter
      val stats = ProbeStats()
      val eventName = AccessibilityEvent.eventTypeToString(event.eventType)
      Log.i(LOG_TAG, "=== DUMP #$dumpId START event=$eventName rootPkg=$rootPkg ===")
      traverseNode(
        dumpId = dumpId,
        node = root,
        parentId = -1,
        childIndex = 0,
        depth = 0,
        ancestorIsWebView = false,
        stats = stats,
      )
      val decisions = GoogleFormsLabelMapper.evaluate(stats.snapshots)
      var mappedCount = 0
      for (decision in decisions) {
        when (decision) {
          is MappingDecision.Mapped -> {
            mappedCount++
            val m = decision.mapping
            Log.i(
              LOG_TAG,
              "LABEL_INPUT_MAPPING label=\"${escapeLogValue(m.label)}\" " +
                "inputId=${m.inputId} confidence=${m.confidence}",
            )
          }
          is MappingDecision.Unmapped -> {
            Log.i(
              LOG_TAG,
              "LABEL_INPUT_UNMAPPED inputId=${decision.inputId} reason=${decision.reason}",
            )
          }
        }
      }
      Log.i(
        LOG_TAG,
        "=== DUMP #$dumpId SUMMARY nodes=${stats.totalNodes} maxDepth=${stats.maxDepth} " +
          "editable=${stats.editableCount} nonEditableText=${stats.nonEditableTextCount} " +
          "contentDesc=${stats.contentDescCount} labeledBy=${stats.labeledByCount} " +
          "mapped=$mappedCount truncated=${stats.truncated} ===",
      )
    } finally {
      safeRecycle(root)
    }
  }

  private fun traverseNode(
    dumpId: Int,
    node: AccessibilityNodeInfo,
    parentId: Int,
    childIndex: Int,
    depth: Int,
    ancestorIsWebView: Boolean,
    stats: ProbeStats,
  ) {
    if (stats.totalNodes >= MAX_NODES || depth > MAX_DEPTH) {
      stats.truncated = true
      return
    }

    val nodeId = stats.totalNodes++
    if (depth > stats.maxDepth) stats.maxDepth = depth

    val cls = sanitize(node.className) ?: ""
    val pkg = sanitize(node.packageName) ?: ""
    val viewId = sanitize(node.viewIdResourceName) ?: ""
    val isEditable = isSensitiveOrEditable(node)
    val isPassword = node.isPassword
    val visible = node.isVisibleToUser
    val heading = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) node.isHeading else false

    val rect = Rect()
    node.getBoundsInScreen(rect)
    val bounds = "[${rect.left},${rect.top},${rect.right},${rect.bottom}]"

    val contentDesc = if (isPassword) {
      "<skipped_password>"
    } else {
      sanitize(node.contentDescription) ?: ""
    }
    if (!isPassword && contentDesc.isNotEmpty()) stats.contentDescCount++

    val safeNonEditableText: String
    val textPart = if (isEditable) {
      stats.editableCount++
      safeNonEditableText = ""
      "text=<skipped_editable>"
    } else {
      val safeText = sanitize(node.text) ?: ""
      if (safeText.isNotEmpty()) stats.nonEditableTextCount++
      safeNonEditableText = safeText
      "text='$safeText'"
    }

    stats.snapshots.add(
      ProbeNodeSnapshot(
        nodeId = nodeId,
        parentId = parentId,
        childIndex = childIndex,
        depth = depth,
        className = cls,
        viewId = viewId,
        isEditable = isEditable,
        isPassword = isPassword,
        isVisible = visible,
        insideWebView = ancestorIsWebView,
        left = rect.left,
        top = rect.top,
        right = rect.right,
        bottom = rect.bottom,
        safeText = safeNonEditableText,
      ),
    )

    val hintPart = if (isPassword) {
      "hint=<skipped_password>"
    } else {
      "hint='${sanitize(node.hintText) ?: ""}'"
    }

    val labeledBySummary = inspectLabeledBy(node)
    if (labeledBySummary != null) stats.labeledByCount++

    val childCount = node.childCount
    val labelPart = if (labeledBySummary != null) " labeledBy={$labeledBySummary}" else ""
    val headingPart = if (heading) " heading=true" else ""
    val hasInterestingMeta = isEditable ||
      contentDesc.isNotEmpty() ||
      labeledBySummary != null ||
      heading ||
      viewId.isNotEmpty() ||
      (!isEditable && !node.text.isNullOrBlank())

    if (hasInterestingMeta || depth <= 4 || childCount > 0) {
      Log.i(
        LOG_TAG,
        "Node[d=$dumpId id=$nodeId p=$parentId idx=$childIndex depth=$depth] " +
          "cls=$cls pkg=$pkg viewId='$viewId' editable=$isEditable pwd=$isPassword " +
          "vis=$visible$headingPart children=$childCount bounds=$bounds " +
          "desc='$contentDesc' $hintPart $textPart$labelPart",
      )
    }

    if (isEditable) {
      Log.i(
        LOG_TAG,
        "Editable[d=$dumpId id=$nodeId p=$parentId idx=$childIndex depth=$depth] " +
          "cls=$cls viewId='$viewId' inputType=0x${node.inputType.toString(16)} " +
          "pwd=$isPassword vis=$visible bounds=$bounds desc='$contentDesc' " +
          "$hintPart$labelPart text=<skipped_editable>",
      )
    }

    val nextAncestorIsWebView = ancestorIsWebView || cls == "android.webkit.WebView"
    for (i in 0 until childCount) {
      if (stats.totalNodes >= MAX_NODES) {
        stats.truncated = true
        break
      }
      val child = node.getChild(i) ?: continue
      try {
        traverseNode(dumpId, child, nodeId, i, depth + 1, nextAncestorIsWebView, stats)
      } finally {
        safeRecycle(child)
      }
    }
  }

  private fun inspectLabeledBy(node: AccessibilityNodeInfo): String? {
    val labelNode = node.labeledBy ?: return null
    return try {
      val labelCls = sanitize(labelNode.className) ?: ""
      val labelViewId = sanitize(labelNode.viewIdResourceName) ?: ""
      val labelDesc = if (labelNode.isPassword) "<skipped_password>" else (sanitize(labelNode.contentDescription) ?: "")
      val labelText = if (isSensitiveOrEditable(labelNode)) {
        "<skipped_editable>"
      } else {
        sanitize(labelNode.text) ?: ""
      }
      "cls=$labelCls viewId='$labelViewId' desc='$labelDesc' text='$labelText'"
    } finally {
      safeRecycle(labelNode)
    }
  }

  private fun isPasswordInputType(node: AccessibilityNodeInfo): Boolean {
    val inputType = node.inputType
    val klass = inputType and InputType.TYPE_MASK_CLASS
    val variation = inputType and InputType.TYPE_MASK_VARIATION
    if (klass == InputType.TYPE_CLASS_TEXT && (
        variation == InputType.TYPE_TEXT_VARIATION_PASSWORD ||
          variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD ||
          variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
        )
    ) {
      return true
    }
    return klass == InputType.TYPE_CLASS_NUMBER && variation == InputType.TYPE_NUMBER_VARIATION_PASSWORD
  }

  private fun isSensitiveOrEditable(node: AccessibilityNodeInfo): Boolean {
    if (node.isEditable || node.isPassword || isPasswordInputType(node)) return true
    val cls = node.className?.toString()?.lowercase() ?: ""
    return cls.contains("edittext") || cls.contains("textinput")
  }

  private fun escapeLogValue(raw: String): String {
    return raw.replace("\\", "\\\\").replace("\"", "\\\"")
  }

  private fun sanitize(raw: CharSequence?): String? {
    val cleaned = raw?.toString()?.replace(Regex("\\s+"), " ")?.trim()
    if (cleaned.isNullOrEmpty()) return null
    return cleaned.take(MAX_TEXT_LENGTH)
  }

  @Suppress("DEPRECATION")
  private fun safeRecycle(node: AccessibilityNodeInfo) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      node.recycle()
    }
  }
}
