package com.elivo.autofill.probe

/**
 * Website/browser autofill opt-out state for the active target window.
 *
 * Fail-closed policy: ACTION_SET_TEXT filling is ONLY permitted when the target
 * is explicitly OptOutStatus.ALLOWED. EXPLICIT_OPT_OUT and UNKNOWN_AMBIGUOUS
 * block automated insertion so Elivo never circumvents site opt-outs.
 */
enum class OptOutStatus {
  ALLOWED,
  EXPLICIT_OPT_OUT,
  UNKNOWN_AMBIGUOUS,
}

enum class CandidateStatus {
  READY,
  LOCKED_REQUIRES_AUTH,
  PERMISSION_DISABLED,
  MISSING_VALUE,
  UNSUPPORTED_ACTION,
  OPT_OUT_BLOCKED,
  SKIPPED_BY_USER,
  AMBIGUOUS,
  FORBIDDEN,
  UNKNOWN,
}

data class AssistedPreviewItem(
  val inputId: Int,
  val detectedLabel: String,
  val canonicalField: String?,
  val profileLabel: String?,
  /** Ordinary preview value ONLY; always null for sensitive items prior to biometric auth. */
  val ordinaryPreviewValue: String?,
  val isSensitive: Boolean,
  val supportsSetText: Boolean,
  val status: CandidateStatus,
  val reason: String,
  val isManuallyOverridden: Boolean = false,
)

enum class FieldFillOutcome {
  FILLED,
  OPT_OUT_BLOCKED,
  UNSUPPORTED_ACTION,
  NODE_STALE,
  NON_EDITABLE_OR_PASSWORD,
  PERMISSION_DISABLED,
  AUTH_REQUIRED,
  MISSING_VALUE,
  FAILED,
}

data class FieldFillResult(
  val inputId: Int,
  val canonicalField: String,
  val outcome: FieldFillOutcome,
)

data class AssistedFillPreview(
  val sessionId: String,
  val optOutStatus: OptOutStatus,
  val optOutMessage: String?,
  val expectedUserId: String?,
  val items: List<AssistedPreviewItem>,
) {
  val canDirectFill: Boolean
    get() = optOutStatus == OptOutStatus.ALLOWED &&
      items.any {
        it.supportsSetText &&
          (it.status == CandidateStatus.READY || it.status == CandidateStatus.LOCKED_REQUIRES_AUTH)
      }

  val hasSelectedSensitiveEligible: Boolean
    get() = items.any { it.isSensitive && it.status == CandidateStatus.LOCKED_REQUIRES_AUTH }
}

/**
 * Pure policy helpers for deciding whether a detected field may be previewed,
 * unlocked, or filled. Kept free of Android framework types for easy testing.
 */
object AssistedFillPolicy {
  private val GOOGLE_FORMS_FOOTER_INDICATORS = setOf(
    "never submit passwords through google forms.",
    "this content is neither created nor endorsed by google.",
    "this content is neither created nor endorsed by google. -",
    "does this form look suspicious?",
  )

  fun detectOptOutStatus(
    nonEditableWebViewTexts: List<String>,
    explicitAutofillAllowed: Boolean,
    isVerifiedGoogleFormsPage: Boolean = false,
  ): OptOutStatus {
    if (explicitAutofillAllowed || isVerifiedGoogleFormsPage) {
      return OptOutStatus.ALLOWED
    }
    val lowerTexts = nonEditableWebViewTexts.map { it.trim().lowercase() }
    if (lowerTexts.any { it in GOOGLE_FORMS_FOOTER_INDICATORS }) {
      return OptOutStatus.EXPLICIT_OPT_OUT
    }
    // Android AccessibilityNodeInfo does not expose HTML autocomplete="off".
    // Never assume permission when opt-out status cannot be confirmed.
    return OptOutStatus.UNKNOWN_AMBIGUOUS
  }

  fun optOutMessage(status: OptOutStatus): String? = when (status) {
    OptOutStatus.ALLOWED -> null
    OptOutStatus.EXPLICIT_OPT_OUT ->
      "This form explicitly opts out of autofill (autocomplete=\"off\"). Elivo will not bypass site opt-out settings. You can still review matches and copy individual approved values manually."
    OptOutStatus.UNKNOWN_AMBIGUOUS ->
      "This page's autofill opt-out status cannot be verified through Accessibility alone. Direct filling is blocked to respect site/browser autofill preferences. You can still review matches and copy individual approved values manually."
  }

  fun classifyCandidate(
    inputId: Int,
    detectedLabel: String,
    match: CanonicalFieldMatch,
    supportsSetText: Boolean,
    ordinaryValues: Map<String, Pair<String, String>>,
    enabledSensitiveFields: Set<String>,
    hasProfileSnapshot: Boolean,
    isManuallyOverridden: Boolean = false,
  ): AssistedPreviewItem {
    return when (match) {
      is CanonicalFieldMatch.Forbidden -> AssistedPreviewItem(
        inputId = inputId,
        detectedLabel = detectedLabel,
        canonicalField = null,
        profileLabel = null,
        ordinaryPreviewValue = null,
        isSensitive = false,
        supportsSetText = supportsSetText,
        status = CandidateStatus.FORBIDDEN,
        reason = match.reason,
        isManuallyOverridden = isManuallyOverridden,
      )
      is CanonicalFieldMatch.Ambiguous -> AssistedPreviewItem(
        inputId = inputId,
        detectedLabel = detectedLabel,
        canonicalField = null,
        profileLabel = null,
        ordinaryPreviewValue = null,
        isSensitive = false,
        supportsSetText = supportsSetText,
        status = CandidateStatus.AMBIGUOUS,
        reason = match.reason,
        isManuallyOverridden = isManuallyOverridden,
      )
      is CanonicalFieldMatch.Unknown -> AssistedPreviewItem(
        inputId = inputId,
        detectedLabel = detectedLabel,
        canonicalField = null,
        profileLabel = null,
        ordinaryPreviewValue = null,
        isSensitive = false,
        supportsSetText = supportsSetText,
        status = CandidateStatus.UNKNOWN,
        reason = match.reason,
        isManuallyOverridden = isManuallyOverridden,
      )
      is CanonicalFieldMatch.Matched -> {
        val canonical = match.canonicalField
        if (!hasProfileSnapshot) {
          return AssistedPreviewItem(
            inputId = inputId,
            detectedLabel = detectedLabel,
            canonicalField = canonical,
            profileLabel = null,
            ordinaryPreviewValue = null,
            isSensitive = match.isSensitive,
            supportsSetText = supportsSetText,
            status = CandidateStatus.MISSING_VALUE,
            reason = "no_profile_snapshot",
            isManuallyOverridden = isManuallyOverridden,
          )
        }
        if (match.isSensitive) {
          val isEnabled = canonical in enabledSensitiveFields
          val status = when {
            !isEnabled -> CandidateStatus.PERMISSION_DISABLED
            else -> CandidateStatus.LOCKED_REQUIRES_AUTH
          }
          return AssistedPreviewItem(
            inputId = inputId,
            detectedLabel = detectedLabel,
            canonicalField = canonical,
            profileLabel = canonical.replace('_', ' ').replaceFirstChar { it.uppercase() },
            ordinaryPreviewValue = null, // Never decrypt before biometric authentication.
            isSensitive = true,
            supportsSetText = supportsSetText,
            status = status,
            reason = if (isEnabled) "requires_biometric_auth" else "disabled_in_permissions",
            isManuallyOverridden = isManuallyOverridden,
          )
        }
        val entry = ordinaryValues[canonical]
        if (entry == null) {
          return AssistedPreviewItem(
            inputId = inputId,
            detectedLabel = detectedLabel,
            canonicalField = canonical,
            profileLabel = null,
            ordinaryPreviewValue = null,
            isSensitive = false,
            supportsSetText = supportsSetText,
            status = CandidateStatus.MISSING_VALUE,
            reason = "missing_or_disabled_in_profile",
            isManuallyOverridden = isManuallyOverridden,
          )
        }
        val status = if (!supportsSetText) CandidateStatus.UNSUPPORTED_ACTION else CandidateStatus.READY
        AssistedPreviewItem(
          inputId = inputId,
          detectedLabel = detectedLabel,
          canonicalField = canonical,
          profileLabel = entry.first,
          ordinaryPreviewValue = entry.second,
          isSensitive = false,
          supportsSetText = supportsSetText,
          status = status,
          reason = if (supportsSetText) "ready" else "set_text_not_supported",
          isManuallyOverridden = isManuallyOverridden,
        )
      }
    }
  }
}

enum class ScrollProgressDecision {
  PROGRESSED,
  NO_PROGRESS_RETRY,
  STOP_NO_PROGRESS,
}

data class AutoScrollSummary(
  val filled: Int,
  val skipped: Int,
  val failed: Int,
  val sensitiveSkipped: Int,
  val scrollSteps: Int,
  val stopReason: String,
) {
  fun formatUserMessage(): String {
    val headline = when (stopReason) {
      "end_of_form", "scroll_action_false", "no_scrollable_container" -> "Reached the end of the form."
      "sensitive_complete" -> "Finished filling eligible fields."
      "auth_cancelled_or_unavailable" -> "Ordinary fields filled; protected fields remain locked."
      "max_steps" -> "Stopped after reaching the maximum scroll limit."
      "opt_out_blocked" -> "Stopped early to respect site/browser autofill opt-out rules."
      "session_expired" -> "Stopped early because the autofill session expired."
      "other_app_active" -> "Stopped because Chrome is no longer the active window."
      "cancelled" -> "Auto-scroll was cancelled."
      else -> "Auto-scroll finished."
    }
    val sensitiveLine = if (sensitiveSkipped > 0) {
      "\nProtected fields skipped (unlock required): $sensitiveSkipped"
    } else {
      ""
    }
    return "$headline\nFilled: $filled  •  Skipped: $skipped  •  Failed: $failed\nScroll steps: $scrollSteps\nReason: $stopReason$sensitiveLine"
  }
}

/**
 * Pure scroll-progress and deduplication rules for automatic form traversal.
 * Uses visible, positive-area WebView content and editable-node positions
 * (never DOM-order offscreen header text).
 */
object AutoScrollProgressPolicy {
  const val MAX_AUTO_SCROLL_STEPS = 12
  const val MAX_NO_PROGRESS_STEPS = 2
  const val MAX_STALE_NODE_RETRIES = 2
  const val SCROLL_INITIAL_DELAY_MS = 350L
  const val SCROLL_AFTER_EVENT_SETTLE_MS = 150L
  const val SCROLL_EVENT_TIMEOUT_MS = 1200L

  fun computeViewportSignature(
    visibleEditablePositions: List<Pair<Int, Int>>,
    visibleTextsWithTop: List<Pair<String, Int>>,
  ): String {
    val editablePart = visibleEditablePositions
      .sortedWith(compareBy({ it.second }, { it.first }))
      .take(20)
      .joinToString("|") { (childIndex, top) -> "$childIndex@${top / 8}" }
    val textPart = visibleTextsWithTop
      .sortedBy { it.second }
      .take(20)
      .joinToString("|") { (text, top) -> "${text.trim().take(32)}@${top / 8}" }
    return "E:$editablePart;;T:$textPart"
  }

  fun evaluateProgress(
    previousSignature: String?,
    currentSignature: String,
    noProgressCount: Int,
    maxNoProgress: Int = MAX_NO_PROGRESS_STEPS,
  ): ScrollProgressDecision {
    if (previousSignature == null || currentSignature != previousSignature) {
      return ScrollProgressDecision.PROGRESSED
    }
    return if (noProgressCount + 1 >= maxNoProgress) {
      ScrollProgressDecision.STOP_NO_PROGRESS
    } else {
      ScrollProgressDecision.NO_PROGRESS_RETRY
    }
  }
}
