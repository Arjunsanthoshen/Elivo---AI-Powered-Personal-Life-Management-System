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
  )

  internal class AutoScrollRun(
    val sessionId: String,
    val runToken: Long,
    val processedFieldKeys: MutableSet<String>,
    val manualOverridesByLabel: Map<String, String?>,
    val unlockedSensitiveValues: MutableMap<String, Pair<String, String>>,
    var filled: Int = 0,
    var skipped: Int = 0,
    var failed: Int = 0,
    var sensitiveSkipped: Int = 0,
    var scrollSteps: Int = 0,
    var noProgressCount: Int = 0,
    var lastViewportSignature: String? = null,
    var cancelled: Boolean = false,
  ) {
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
  fun captureSession(context: Context, service: ElivoAccessibilityProbeService): AssistedFillPreview? {
    clearSession()
    val capture = service.captureActiveChromeForm() ?: return null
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
    val isVerifiedGoogleFormsPage = capture.urlBarCheck == AutofillFieldMatcher.GoogleFormsUrlCheck.GOOGLE_FORMS
    val optOutStatus = AssistedFillPolicy.detectOptOutStatus(
      nonEditableWebViewTexts = capture.nonEditableWebViewTexts,
      explicitAutofillAllowed = false,
      isVerifiedGoogleFormsPage = isVerifiedGoogleFormsPage,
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
      verifiedGoogleFormsPage = isVerifiedGoogleFormsPage,
    )
    return preview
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
    initialFilled: Int,
    initialSkipped: Int,
    initialFailed: Int,
    initialSensitiveSkipped: Int,
    processedLabels: Set<String>,
    unlockedSensitiveValues: Map<String, Pair<String, String>>,
  ): AutoScrollRun? {
    val session = activeSession ?: return null
    if (session.preview.sessionId != sessionId) return null
    if (SystemClock.elapsedRealtime() - session.createdElapsedMs > SESSION_TTL_MS) {
      clearSession()
      return null
    }
    if (session.preview.optOutStatus != OptOutStatus.ALLOWED) {
      return null
    }
    autoScrollTokenCounter += 1L
    val normalizedProcessed = processedLabels
      .map { FormLabelToProfileMapper.normalizeFieldKey(it) }
      .filter { it.isNotEmpty() }
      .toMutableSet()
    return AutoScrollRun(
      sessionId = sessionId,
      runToken = autoScrollTokenCounter,
      processedFieldKeys = normalizedProcessed,
      manualOverridesByLabel = session.manualOverridesByLabel.toMap(),
      unlockedSensitiveValues = unlockedSensitiveValues.toMutableMap(),
      filled = initialFilled,
      skipped = initialSkipped,
      failed = initialFailed,
      sensitiveSkipped = initialSensitiveSkipped,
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
      if (fieldKey.isEmpty() || !run.processedFieldKeys.add(fieldKey)) {
        continue
      }
      val baseMatch = FormLabelToProfileMapper.mapLabel(field.label)
      // Forbidden fields can never be filled or overridden during scrolling.
      if (baseMatch is CanonicalFieldMatch.Forbidden) {
        run.skipped++
        continue
      }

      val effectiveMatch: CanonicalFieldMatch = if (run.manualOverridesByLabel.containsKey(fieldKey)) {
        val overridden = run.manualOverridesByLabel[fieldKey]
        if (overridden == null || !FormLabelToProfileMapper.isSupportedCanonicalField(overridden)) {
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
        run.skipped++
        continue
      }
      if (metadata == null || metadata.userId != activeSession?.preview?.expectedUserId) {
        run.skipped++
        continue
      }

      val valueToFill: String? = if (effectiveMatch.isSensitive) {
        if (effectiveMatch.canonicalField !in enabledSensitive) {
          run.skipped++
          continue
        }
        val unlocked = run.unlockedSensitiveValues[effectiveMatch.canonicalField]?.second
        if (unlocked.isNullOrBlank()) {
          run.skipped++
          run.sensitiveSkipped++
          continue
        }
        unlocked
      } else {
        ordinaryByCanonical[effectiveMatch.canonicalField]?.second
      }

      if (valueToFill.isNullOrBlank()) {
        run.skipped++
        continue
      }
      val node = capture.liveNodesByInputId[field.inputId]
      val outcome = service.fillSingleNodeWithSetText(node, valueToFill)
      if (outcome == FieldFillOutcome.FILLED) {
        run.filled++
      } else {
        run.failed++
      }
    }
    return null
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
