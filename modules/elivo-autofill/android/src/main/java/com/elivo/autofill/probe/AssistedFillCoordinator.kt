package com.elivo.autofill.probe

import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import com.elivo.autofill.AutofillCryptoStore
import com.elivo.autofill.AutofillFieldMatcher
import java.util.UUID

/**
 * Coordinates a single user-initiated Assisted Autofill preview session.
 *
 * - Reuses AutofillCryptoStore metadata & Keystore-encrypted snapshots directly
 *   (zero duplicated profile storage or permission logic).
 * - Never decrypts sensitive identity fields prior to BiometricPrompt success.
 * - Keeps AccessibilityNodeInfo references strictly in memory with a short TTL,
 *   and clears them immediately on cancel, finish, fill, or timeout.
 * - Never persists third-party form labels or entered values.
 */
object AssistedFillCoordinator {
  private const val SESSION_TTL_MS = 120_000L

  private class ActiveSession(
    var preview: AssistedFillPreview,
    val createdElapsedMs: Long,
    val nodesByInputId: MutableMap<Int, AccessibilityNodeInfo>,
    val verifiedGoogleFormsPage: Boolean = false,
    val manualOverridesByLabel: MutableMap<String, String?> = mutableMapOf(),
    var pendingSensitiveFollowUp: PendingSensitiveFollowUp? = null,
  )

  internal data class PendingSensitiveFollowUp(
    val lockedSensitiveFieldKeys: Set<String>,
    val carriedFilled: Int,
    val carriedSkipped: Int,
    val carriedFailed: Int,
    val carriedSensitiveSkipped: Int,
    val carriedScrollSteps: Int,
  )

  internal sealed class SessionCaptureResult {
    data class Created(val preview: AssistedFillPreview) : SessionCaptureResult()
    object NoChromeWindow : SessionCaptureResult()
    object UrlBarUnavailable : SessionCaptureResult()
    object NotGoogleFormsPage : SessionCaptureResult()
  }

  internal class AutoScrollRun(
    val sessionId: String,
    val runToken: Long,
    val processedFieldKeys: MutableSet<String>,
    val userSkippedFieldKeys: Set<String>,
    val staleRetryCounts: MutableMap<String, Int> = mutableMapOf(),
    val outcomesByFieldKey: MutableMap<String, FieldFillOutcome> = mutableMapOf(),
    val lockedSensitiveFieldKeys: MutableSet<String> = mutableSetOf(),
    val targetSensitiveFieldKeys: Set<String>? = null,
    val scrollForward: Boolean = true,
    val manualOverridesByLabel: Map<String, String?>,
    val unlockedSensitiveValues: MutableMap<String, Pair<String, String>>,
    var filled: Int = 0,
    var skipped: Int = 0,
    var failed: Int = 0,
    var sensitiveSkipped: Int = 0,
    var scrollSteps: Int = 0,
    var noProgressCount: Int = 0,
    var lastViewportSignature: String? = null,
    @Volatile var waitingForScrollSettle: Boolean = false,
    @Volatile var cancelled: Boolean = false,
  ) {
    val isSensitiveFollowUp: Boolean
      get() = targetSensitiveFieldKeys != null

    fun clearSecrets() {
      unlockedSensitiveValues.clear()
    }

    fun toSummary(stopReason: String): AutoScrollSummary {
      return AutoScrollSummary(
        filled = filled,
        skipped = skipped,
        failed = failed,
        sensitiveSkipped = sensitiveSkipped,
        scrollSteps = scrollSteps,
        stopReason = stopReason,
      )
    }
  }

  @Volatile
  private var activeSession: ActiveSession? = null
  private var autoScrollTokenCounter: Long = 0L

  @Synchronized
  internal fun captureSession(context: Context, service: ElivoAccessibilityProbeService): SessionCaptureResult {
    clearSession()
    val capture = service.captureActiveChromeForm() ?: return SessionCaptureResult.NoChromeWindow

    // Require verified Google Forms URL/path BEFORE creating any fill session.
    when (capture.urlBarCheck) {
      AutofillFieldMatcher.GoogleFormsUrlCheck.UNKNOWN -> {
        recycleCaptureNodes(capture)
        return SessionCaptureResult.UrlBarUnavailable
      }
      AutofillFieldMatcher.GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST -> {
        recycleCaptureNodes(capture)
        return SessionCaptureResult.NotGoogleFormsPage
      }
      AutofillFieldMatcher.GoogleFormsUrlCheck.GOOGLE_FORMS -> Unit
    }

    val metadata = AutofillCryptoStore.readMetadata(context)
    val ordinarySnapshot = if (metadata != null) {
      AutofillCryptoStore.loadOrdinarySnapshot(context)
    } else {
      null
    }

    val ordinaryByCanonical = mutableMapOf<String, Pair<String, String>>()
    if (ordinarySnapshot != null) {
      for (record in ordinarySnapshot.fields) {
        ordinaryByCanonical.putIfAbsent(record.canonicalField, record.label to record.value)
      }
    }
    val enabledSensitive = metadata?.sensitiveCanonicalFields?.toSet().orEmpty()
    val optOutStatus = AssistedFillPolicy.detectOptOutStatus(
      nonEditableWebViewTexts = capture.nonEditableWebViewTexts,
      explicitAutofillAllowed = false,
      isVerifiedGoogleFormsPage = true,
    )

    val items = capture.mappedFields.map { field ->
      val match = FormLabelToProfileMapper.mapLabel(field.label)
      AssistedFillPolicy.classifyCandidate(
        inputId = field.inputId,
        detectedLabel = field.label,
        match = match,
        supportsSetText = field.supportsSetText,
        ordinaryValues = ordinaryByCanonical,
        enabledSensitiveFields = enabledSensitive,
        hasProfileSnapshot = metadata != null,
      )
    }

    val preview = AssistedFillPreview(
      sessionId = UUID.randomUUID().toString(),
      optOutStatus = optOutStatus,
      optOutMessage = AssistedFillPolicy.optOutMessage(optOutStatus),
      expectedUserId = metadata?.userId,
      items = items,
    )
    activeSession = ActiveSession(
      preview = preview,
      createdElapsedMs = SystemClock.elapsedRealtime(),
      nodesByInputId = capture.liveNodesByInputId.toMutableMap(),
      verifiedGoogleFormsPage = true,
    )
    return SessionCaptureResult.Created(preview)
  }

  private fun recycleCaptureNodes(capture: ElivoAccessibilityProbeService.ChromeFormCapture) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      @Suppress("DEPRECATION")
      capture.liveNodesByInputId.values.forEach { runCatching { it.recycle() } }
    }
  }

  @Synchronized
  fun getActivePreview(sessionId: String): AssistedFillPreview? {
    val session = activeSession ?: return null
    if (session.preview.sessionId != sessionId) return null
    if (SystemClock.elapsedRealtime() - session.createdElapsedMs > SESSION_TTL_MS) {
      clearSession()
      return null
    }
    return session.preview
  }

  /**
   * Applies a session-only manual mapping correction (or skip when
   * newCanonicalField is null), strictly revalidating forbidden rules,
   * supported canonical keys, sensitive-field locking, and current
   * AutofillCryptoStore permissions/values.
   *
   * Returns null if the session is invalid/expired or the override is disallowed.
   */
  @Synchronized
  fun applyManualMappingOverride(
    context: Context,
    sessionId: String,
    inputId: Int,
    newCanonicalField: String?,
  ): AssistedFillPreview? {
    val session = activeSession ?: return null
    if (session.preview.sessionId != sessionId) return null
    if (SystemClock.elapsedRealtime() - session.createdElapsedMs > SESSION_TTL_MS) {
      clearSession()
      return null
    }
    val idx = session.preview.items.indexOfFirst { it.inputId == inputId }
    if (idx < 0) return null
    val existing = session.preview.items[idx]

    // Forbidden fields (password, OTP, CVV, card, bank, login PIN) can never be overridden.
    if (
      existing.status == CandidateStatus.FORBIDDEN ||
      FormLabelToProfileMapper.mapLabel(existing.detectedLabel) is CanonicalFieldMatch.Forbidden
    ) {
      return null
    }

    val updatedItem: AssistedPreviewItem = if (newCanonicalField == null) {
      AssistedPreviewItem(
        inputId = existing.inputId,
        detectedLabel = existing.detectedLabel,
        canonicalField = null,
        profileLabel = null,
        ordinaryPreviewValue = null,
        isSensitive = false,
        supportsSetText = existing.supportsSetText,
        status = CandidateStatus.SKIPPED_BY_USER,
        reason = "skipped_by_user",
        isManuallyOverridden = true,
      )
    } else {
      if (!FormLabelToProfileMapper.isSupportedCanonicalField(newCanonicalField)) {
        return null
      }
      val metadata = AutofillCryptoStore.readMetadata(context)
      val ordinarySnapshot = if (metadata != null) {
        AutofillCryptoStore.loadOrdinarySnapshot(context)
      } else {
        null
      }
      val ordinaryByCanonical = mutableMapOf<String, Pair<String, String>>()
      if (ordinarySnapshot != null) {
        for (record in ordinarySnapshot.fields) {
          ordinaryByCanonical.putIfAbsent(record.canonicalField, record.label to record.value)
        }
      }
      val enabledSensitive = metadata?.sensitiveCanonicalFields?.toSet().orEmpty()
      val isSensitive = AutofillCryptoStore.isSensitiveCanonicalField(newCanonicalField)
      AssistedFillPolicy.classifyCandidate(
        inputId = existing.inputId,
        detectedLabel = existing.detectedLabel,
        match = CanonicalFieldMatch.Matched(newCanonicalField, isSensitive),
        supportsSetText = existing.supportsSetText,
        ordinaryValues = ordinaryByCanonical,
        enabledSensitiveFields = enabledSensitive,
        hasProfileSnapshot = metadata != null,
        isManuallyOverridden = true,
      )
    }

    val fieldKey = FormLabelToProfileMapper.normalizeFieldKey(existing.detectedLabel)
    if (fieldKey.isNotEmpty()) {
      session.manualOverridesByLabel[fieldKey] = newCanonicalField
    }

    val newItems = session.preview.items.toMutableList()
    newItems[idx] = updatedItem
    val updatedPreview = session.preview.copy(items = newItems)
    session.preview = updatedPreview
    return updatedPreview
  }

  /**
   * Begins an automatic-scrolling traversal run tied to an already-approved,
   * non-expired session whose optOutStatus is ALLOWED.
   */
  @Synchronized
  internal fun beginAutoScrollRun(
    sessionId: String,
    userSkippedLabels: Set<String>,
    unlockedSensitiveValues: Map<String, Pair<String, String>>,
  ): AutoScrollRun? {
    val session = activeSession ?: return null
    if (session.preview.sessionId != sessionId) return null
    if (SystemClock.elapsedRealtime() - session.createdElapsedMs > SESSION_TTL_MS) {
      clearSession()
      return null
    }
    if (session.preview.optOutStatus != OptOutStatus.ALLOWED || !session.verifiedGoogleFormsPage) {
      return null
    }
    autoScrollTokenCounter += 1L
    val normalizedSkipped = userSkippedLabels
      .map { FormLabelToProfileMapper.normalizeFieldKey(it) }
      .filter { it.isNotEmpty() }
      .toSet()
    return AutoScrollRun(
      sessionId = sessionId,
      runToken = autoScrollTokenCounter,
      processedFieldKeys = mutableSetOf(),
      userSkippedFieldKeys = normalizedSkipped,
      manualOverridesByLabel = session.manualOverridesByLabel.toMap(),
      unlockedSensitiveValues = unlockedSensitiveValues.toMutableMap(),
    )
  }

  @Synchronized
  internal fun storePendingSensitiveFollowUp(
    sessionId: String,
    run: AutoScrollRun,
  ): Boolean {
    val session = activeSession ?: return false
    if (session.preview.sessionId != sessionId) return false
    if (SystemClock.elapsedRealtime() - session.createdElapsedMs > SESSION_TTL_MS) {
      clearSession()
      return false
    }
    if (run.lockedSensitiveFieldKeys.isEmpty()) return false
    session.pendingSensitiveFollowUp = PendingSensitiveFollowUp(
      lockedSensitiveFieldKeys = run.lockedSensitiveFieldKeys.toSet(),
      carriedFilled = run.filled,
      carriedSkipped = run.skipped,
      carriedFailed = run.failed,
      carriedSensitiveSkipped = run.sensitiveSkipped,
      carriedScrollSteps = run.scrollSteps,
    )
    return true
  }

  @Synchronized
  internal fun getPendingSensitiveFollowUp(sessionId: String): PendingSensitiveFollowUp? {
    val session = activeSession ?: return null
    if (session.preview.sessionId != sessionId) return null
    if (SystemClock.elapsedRealtime() - session.createdElapsedMs > SESSION_TTL_MS) {
      clearSession()
      return null
    }
    return session.pendingSensitiveFollowUp
  }

  /**
   * Begins pass 2 (backward scroll) for ONLY the enabled protected identity
   * fields that required biometric verification during pass 1.
   */
  @Synchronized
  internal fun beginSensitiveFollowUpRun(
    sessionId: String,
    unlockedSensitiveValues: Map<String, Pair<String, String>>,
  ): AutoScrollRun? {
    val session = activeSession ?: return null
    if (session.preview.sessionId != sessionId) return null
    if (SystemClock.elapsedRealtime() - session.createdElapsedMs > SESSION_TTL_MS) {
      clearSession()
      return null
    }
    if (session.preview.optOutStatus != OptOutStatus.ALLOWED || !session.verifiedGoogleFormsPage) {
      return null
    }
    val pending = session.pendingSensitiveFollowUp ?: return null
    session.pendingSensitiveFollowUp = null
    autoScrollTokenCounter += 1L
    return AutoScrollRun(
      sessionId = sessionId,
      runToken = autoScrollTokenCounter,
      processedFieldKeys = mutableSetOf(),
      userSkippedFieldKeys = emptySet(),
      targetSensitiveFieldKeys = pending.lockedSensitiveFieldKeys,
      scrollForward = false,
      manualOverridesByLabel = session.manualOverridesByLabel.toMap(),
      unlockedSensitiveValues = unlockedSensitiveValues.toMutableMap(),
      filled = pending.carriedFilled,
      skipped = pending.carriedSkipped,
      failed = pending.carriedFailed,
      sensitiveSkipped = pending.carriedSensitiveSkipped,
      scrollSteps = pending.carriedScrollSteps,
    )
  }

  @Synchronized
  internal fun isSessionValidForAutoScroll(sessionId: String): Boolean {
    val session = activeSession ?: return false
    if (session.preview.sessionId != sessionId) return false
    if (SystemClock.elapsedRealtime() - session.createdElapsedMs > SESSION_TTL_MS) {
      clearSession()
      return false
    }
    return session.preview.optOutStatus == OptOutStatus.ALLOWED
  }

  /**
   * Processes newly visible fields captured on a scrolled viewport, avoiding
   * duplicates and revalidating every security, permission, opt-out, and
   * biometric restriction against current AutofillCryptoStore state.
   */
  @Synchronized
  internal fun processAutoScrollViewport(
    context: Context,
    service: ElivoAccessibilityProbeService,
    run: AutoScrollRun,
    capture: ElivoAccessibilityProbeService.ChromeFormCapture,
  ): String? {
    if (run.cancelled) return "cancelled"
    if (!isSessionValidForAutoScroll(run.sessionId)) return "session_expired"

    when (capture.urlBarCheck) {
      AutofillFieldMatcher.GoogleFormsUrlCheck.GOOGLE_FORMS -> Unit
      AutofillFieldMatcher.GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST -> return "opt_out_blocked"
      AutofillFieldMatcher.GoogleFormsUrlCheck.UNKNOWN -> {
        // Fail closed unless Chrome temporarily hid its toolbar mid-scroll on a verified Google Forms session.
        if (activeSession?.verifiedGoogleFormsPage != true) {
          return "opt_out_blocked"
        }
      }
    }

    val metadata = AutofillCryptoStore.readMetadata(context)
    val ordinarySnapshot = if (metadata != null) {
      AutofillCryptoStore.loadOrdinarySnapshot(context)
    } else {
      null
    }
    val ordinaryByCanonical = mutableMapOf<String, Pair<String, String>>()
    if (ordinarySnapshot != null) {
      for (record in ordinarySnapshot.fields) {
        ordinaryByCanonical.putIfAbsent(record.canonicalField, record.label to record.value)
      }
    }
    val enabledSensitive = metadata?.sensitiveCanonicalFields?.toSet().orEmpty()

    for (field in capture.mappedFields) {
      val fieldKey = FormLabelToProfileMapper.normalizeFieldKey(field.label)
      if (fieldKey.isEmpty() || fieldKey in run.processedFieldKeys) {
        continue
      }
      // In pass 2 (sensitive-only follow-up after BiometricPrompt), ignore all other fields.
      if (run.targetSensitiveFieldKeys != null && fieldKey !in run.targetSensitiveFieldKeys) {
        continue
      }

      if (fieldKey in run.userSkippedFieldKeys) {
        recordOutcome(run, fieldKey, FieldFillOutcome.PERMISSION_DISABLED)
        run.skipped++
        continue
      }

      val baseMatch = FormLabelToProfileMapper.mapLabel(field.label)
      // Forbidden fields can never be filled or overridden during scrolling.
      if (baseMatch is CanonicalFieldMatch.Forbidden) {
        recordOutcome(run, fieldKey, FieldFillOutcome.NON_EDITABLE_OR_PASSWORD)
        run.skipped++
        continue
      }

      val effectiveMatch: CanonicalFieldMatch = if (run.manualOverridesByLabel.containsKey(fieldKey)) {
        val overridden = run.manualOverridesByLabel[fieldKey]
        if (overridden == null || !FormLabelToProfileMapper.isSupportedCanonicalField(overridden)) {
          recordOutcome(run, fieldKey, FieldFillOutcome.PERMISSION_DISABLED)
          run.skipped++
          continue
        }
        CanonicalFieldMatch.Matched(
          canonicalField = overridden,
          isSensitive = AutofillCryptoStore.isSensitiveCanonicalField(overridden),
        )
      } else {
        baseMatch
      }

      if (effectiveMatch !is CanonicalFieldMatch.Matched) {
        recordOutcome(run, fieldKey, FieldFillOutcome.MISSING_VALUE)
        run.skipped++
        continue
      }
      if (metadata == null || metadata.userId != activeSession?.preview?.expectedUserId) {
        return "session_expired"
      }

      val valueToFill: String? = if (effectiveMatch.isSensitive) {
        if (effectiveMatch.canonicalField !in enabledSensitive) {
          recordOutcome(run, fieldKey, FieldFillOutcome.PERMISSION_DISABLED)
          if (!run.isSensitiveFollowUp) run.skipped++
          continue
        }
        val unlocked = run.unlockedSensitiveValues[effectiveMatch.canonicalField]?.second
        if (unlocked.isNullOrBlank()) {
          recordOutcome(run, fieldKey, FieldFillOutcome.AUTH_REQUIRED)
          if (!run.isSensitiveFollowUp) {
            run.skipped++
            run.sensitiveSkipped++
            run.lockedSensitiveFieldKeys.add(fieldKey)
          }
          continue
        }
        unlocked
      } else {
        ordinaryByCanonical[effectiveMatch.canonicalField]?.second
      }

      if (valueToFill.isNullOrBlank()) {
        recordOutcome(run, fieldKey, FieldFillOutcome.MISSING_VALUE)
        if (!run.isSensitiveFollowUp) run.skipped++
        continue
      }
      val node = capture.liveNodesByInputId[field.inputId]
      val outcome = service.fillSingleNodeWithSetText(node, valueToFill)
      when (outcome) {
        FieldFillOutcome.FILLED -> {
          recordOutcome(run, fieldKey, outcome)
          run.filled++
          if (run.isSensitiveFollowUp) {
            run.skipped = (run.skipped - 1).coerceAtLeast(0)
            run.sensitiveSkipped = (run.sensitiveSkipped - 1).coerceAtLeast(0)
          }
        }
        FieldFillOutcome.NODE_STALE -> {
          // Do not mark transiently stale nodes processed until retries are exhausted.
          val retries = (run.staleRetryCounts[fieldKey] ?: 0) + 1
          run.staleRetryCounts[fieldKey] = retries
          if (retries >= AutoScrollProgressPolicy.MAX_STALE_NODE_RETRIES) {
            recordOutcome(run, fieldKey, outcome)
            run.failed++
            if (run.isSensitiveFollowUp) {
              run.skipped = (run.skipped - 1).coerceAtLeast(0)
              run.sensitiveSkipped = (run.sensitiveSkipped - 1).coerceAtLeast(0)
            }
          }
        }
        else -> {
          recordOutcome(run, fieldKey, outcome)
          run.failed++
          if (run.isSensitiveFollowUp) {
            run.skipped = (run.skipped - 1).coerceAtLeast(0)
            run.sensitiveSkipped = (run.sensitiveSkipped - 1).coerceAtLeast(0)
          }
        }
      }
    }
    return null
  }

  private fun recordOutcome(
    run: AutoScrollRun,
    fieldKey: String,
    outcome: FieldFillOutcome,
  ) {
    run.processedFieldKeys.add(fieldKey)
    run.outcomesByFieldKey[fieldKey] = outcome
  }

  /**
   * Executes user-confirmed ACTION_SET_TEXT filling ONLY when optOutStatus is ALLOWED.
   * Each approved field is processed independently so one failure does not stop others.
   * Values are never logged.
   */
  @Synchronized
  fun executeConfirmedFill(
    sessionId: String,
    service: ElivoAccessibilityProbeService,
    approvedValuesByInputId: Map<Int, Pair<String, String>>,
  ): List<FieldFillResult> {
    val session = activeSession ?: return emptyList()
    if (session.preview.sessionId != sessionId) return emptyList()
    if (SystemClock.elapsedRealtime() - session.createdElapsedMs > SESSION_TTL_MS) {
      clearSession()
      return emptyList()
    }

    val results = mutableListOf<FieldFillResult>()
    if (session.preview.optOutStatus != OptOutStatus.ALLOWED) {
      for ((inputId, entry) in approvedValuesByInputId) {
        results.add(FieldFillResult(inputId, entry.first, FieldFillOutcome.OPT_OUT_BLOCKED))
      }
      return results
    }

    for ((inputId, entry) in approvedValuesByInputId) {
      val (canonical, value) = entry
      val node = session.nodesByInputId[inputId]
      val outcome = service.fillSingleNodeWithSetText(node, value)
      results.add(FieldFillResult(inputId, canonical, outcome))
    }
    return results
  }

  data class DirectFillSummary(
    val totalMapped: Int,
    val ordinaryEligible: Int,
    val filled: Int,
    val failed: Int,
    val unsupported: Int,
    val missingOrDisabled: Int,
    val sensitiveSkipped: Int,
    val skippedOther: Int,
    val results: List<FieldFillResult>,
    val optOutStatus: OptOutStatus = OptOutStatus.ALLOWED,
  )

  /**
   * Executes direct, user-initiated ACTION_SET_TEXT filling for ordinary
   * permitted profile fields on the captured Chrome form.
   *
   * - Allows direct filling ONLY when OptOutStatus.ALLOWED (exact host
   *   docs.google.com is exempt from footer/autocomplete opt-out blocking).
   * - Fails closed on all other websites when opt-out is explicit or ambiguous.
   * - Reuses AutofillCryptoStore metadata and ordinary snapshot directly.
   * - Never decrypts sensitive identity fields (Aadhaar, PAN, Passport, DL,
   *   Voter ID, Residence Permit) without biometric authentication.
   * - Never fills forbidden, ambiguous, unknown, missing, or disabled fields.
   * - Never logs profile values or entered form contents.
   */
  @Synchronized
  internal fun executeDirectFill(
    context: Context,
    service: ElivoAccessibilityProbeService,
    capture: ElivoAccessibilityProbeService.ChromeFormCapture,
  ): DirectFillSummary {
    val optOutStatus = AssistedFillPolicy.detectOptOutStatus(
      nonEditableWebViewTexts = capture.nonEditableWebViewTexts,
      explicitAutofillAllowed = false,
      isVerifiedGoogleFormsPage = capture.urlBarCheck == AutofillFieldMatcher.GoogleFormsUrlCheck.GOOGLE_FORMS,
    )
    if (optOutStatus != OptOutStatus.ALLOWED) {
      val blockedResults = capture.mappedFields.map { field ->
        FieldFillResult(field.inputId, "", FieldFillOutcome.OPT_OUT_BLOCKED)
      }
      return DirectFillSummary(
        totalMapped = capture.mappedFields.size,
        ordinaryEligible = 0,
        filled = 0,
        failed = 0,
        unsupported = 0,
        missingOrDisabled = 0,
        sensitiveSkipped = 0,
        skippedOther = capture.mappedFields.size,
        results = blockedResults,
        optOutStatus = optOutStatus,
      )
    }

    val metadata = AutofillCryptoStore.readMetadata(context)
    val ordinarySnapshot = if (metadata != null) {
      AutofillCryptoStore.loadOrdinarySnapshot(context)
    } else {
      null
    }

    val ordinaryByCanonical = mutableMapOf<String, Pair<String, String>>()
    if (ordinarySnapshot != null) {
      for (record in ordinarySnapshot.fields) {
        ordinaryByCanonical.putIfAbsent(record.canonicalField, record.label to record.value)
      }
    }

    var ordinaryEligible = 0
    var filled = 0
    var failed = 0
    var unsupported = 0
    var missingOrDisabled = 0
    var sensitiveSkipped = 0
    var skippedOther = 0
    val results = mutableListOf<FieldFillResult>()

    for (field in capture.mappedFields) {
      val match = FormLabelToProfileMapper.mapLabel(field.label)
      if (match !is CanonicalFieldMatch.Matched) {
        skippedOther++
        continue
      }
      if (match.isSensitive) {
        // Sensitive identity fields strictly require biometric unlock first.
        sensitiveSkipped++
        results.add(FieldFillResult(field.inputId, match.canonicalField, FieldFillOutcome.AUTH_REQUIRED))
        continue
      }
      val entry = ordinaryByCanonical[match.canonicalField]
      if (entry == null) {
        missingOrDisabled++
        results.add(FieldFillResult(field.inputId, match.canonicalField, FieldFillOutcome.MISSING_VALUE))
        continue
      }
      ordinaryEligible++
      val node = capture.liveNodesByInputId[field.inputId]
      val outcome = service.fillSingleNodeWithSetText(node, entry.second)
      results.add(FieldFillResult(field.inputId, match.canonicalField, outcome))
      when (outcome) {
        FieldFillOutcome.FILLED -> filled++
        FieldFillOutcome.UNSUPPORTED_ACTION -> unsupported++
        else -> failed++
      }
    }

    return DirectFillSummary(
      totalMapped = capture.mappedFields.size,
      ordinaryEligible = ordinaryEligible,
      filled = filled,
      failed = failed,
      unsupported = unsupported,
      missingOrDisabled = missingOrDisabled,
      sensitiveSkipped = sensitiveSkipped,
      skippedOther = skippedOther,
      results = results,
      optOutStatus = optOutStatus,
    )
  }

  @Synchronized
  fun clearSession() {
    val session = activeSession ?: return
    activeSession = null
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      @Suppress("DEPRECATION")
      session.nodesByInputId.values.forEach { runCatching { it.recycle() } }
    }
    session.nodesByInputId.clear()
  }
}
