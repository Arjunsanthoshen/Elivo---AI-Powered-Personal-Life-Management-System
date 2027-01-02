package com.elivo.autofill.probe

import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.PersistableBundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.elivo.autofill.AutofillCryptoStore

/**
 * Translucent preview & explicit confirmation screen launched over Chrome only
 * when the user taps the "Fill with Elivo" Quick Settings tile.
 *
 * - Never fills automatically on open.
 * - Never decrypts sensitive identity values before BiometricPrompt succeeds.
 * - Enforces OptOutStatus fail-closed gating: direct ACTION_SET_TEXT filling is
 *   disabled unless OptOutStatus.ALLOWED; manual per-field Copy is offered as a
 *   compliant alternative when a site opts out or opt-out status is ambiguous.
 * - Never logs entered form text or decrypted profile values.
 */
class AssistedFillActivity : FragmentActivity() {
  companion object {
    const val EXTRA_SESSION_ID = "elivo.extra.ASSISTED_FILL_SESSION_ID"
    const val EXTRA_ERROR_MESSAGE = "elivo.extra.ASSISTED_FILL_ERROR_MESSAGE"
    const val EXTRA_SUMMARY_TITLE = "elivo.extra.ASSISTED_FILL_SUMMARY_TITLE"
    const val EXTRA_COLLAPSE_ONLY = "elivo.extra.ASSISTED_FILL_COLLAPSE_ONLY"
    const val EXTRA_AUTH_ONLY = "elivo.extra.ASSISTED_FILL_AUTH_ONLY"
  }

  private var isCollapseOnly = false
  private var isAutoScrollHandoff = false
  private var sessionId: String? = null
  private var preview: AssistedFillPreview? = null
  private var unlockedSensitiveValues: MutableMap<String, Pair<String, String>> = mutableMapOf()
  private val selectedInputIds: MutableSet<Int> = mutableSetOf()
  private var statusBanner: TextView? = null
  private var fillButton: Button? = null
  private var unlockButton: Button? = null
  private var autoScrollCheckbox: CheckBox? = null
  private var listContainer: LinearLayout? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (intent.getBooleanExtra(EXTRA_COLLAPSE_ONLY, false)) {
      isCollapseOnly = true
      disableActivityTransitions()
      finish()
      return
    }
    val errorMessage = intent.getStringExtra(EXTRA_ERROR_MESSAGE)
    if (!errorMessage.isNullOrBlank()) {
      val title = intent.getStringExtra(EXTRA_SUMMARY_TITLE) ?: "Elivo Assisted Autofill"
      setContentView(buildNoticeView(title, errorMessage))
      return
    }
    val id = intent.getStringExtra(EXTRA_SESSION_ID)
    val current = if (!id.isNullOrBlank()) AssistedFillCoordinator.getActivePreview(id) else null
    if (id == null || current == null) {
      setContentView(buildNoticeView("Elivo Assisted Autofill", "No active Chrome form detected. Open a form in Chrome and try again."))
      return
    }
    sessionId = id
    preview = current

    if (intent.getBooleanExtra(EXTRA_AUTH_ONLY, false)) {
      // Biometric-only prompt for protected identity fields (no ordinary-field preview screen).
      setContentView(View(this))
      authenticateForSensitiveFollowUp(id, current)
      return
    }

    // Pre-select only ordinary ready items when direct filling is allowed.
    for (item in current.items) {
      if (item.status == CandidateStatus.READY && current.canDirectFill) {
        selectedInputIds.add(item.inputId)
      }
    }

    setContentView(buildContentView(current))
    renderItems(current)
  }

  private fun dp(value: Int): Int = TypedValue.applyDimension(
    TypedValue.COMPLEX_UNIT_DIP,
    value.toFloat(),
    resources.displayMetrics,
  ).toInt()

  private fun roundedBackground(fillColor: Int, radiusDp: Int, strokeColor: Int? = null): GradientDrawable {
    return GradientDrawable().apply {
      setColor(fillColor)
      cornerRadius = dp(radiusDp).toFloat()
      if (strokeColor != null) setStroke(dp(1), strokeColor)
    }
  }

  private fun buildNoticeView(title: String, message: String): View {
    val overlay = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setBackgroundColor(Color.parseColor("#800F172A"))
      setPadding(dp(24), dp(36), dp(24), dp(36))
    }
    val card = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      background = roundedBackground(Color.WHITE, 18, Color.parseColor("#E2E8F0"))
      setPadding(dp(20), dp(20), dp(20), dp(18))
      elevation = dp(8).toFloat()
    }
    card.addView(
      TextView(this).apply {
        text = title
        textSize = 18f
        setTypeface(typeface, Typeface.BOLD)
        setTextColor(Color.parseColor("#0F172A"))
      },
    )
    card.addView(
      TextView(this).apply {
        text = message
        textSize = 14f
        setTextColor(Color.parseColor("#475569"))
        setPadding(0, dp(10), 0, dp(18))
      },
    )
    card.addView(
      Button(this).apply {
        text = "Close"
        isAllCaps = false
        setTextColor(Color.WHITE)
        background = roundedBackground(Color.parseColor("#0F2A4A"), 10)
        setOnClickListener { finishWithCleanup() }
      },
      LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT),
    )
    overlay.addView(
      card,
      LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT),
    )
    return overlay
  }

  private fun buildContentView(current: AssistedFillPreview): View {
    val overlay = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setBackgroundColor(Color.parseColor("#800F172A"))
      setPadding(dp(20), dp(36), dp(20), dp(36))
    }

    val card = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      background = roundedBackground(Color.WHITE, 18, Color.parseColor("#E2E8F0"))
      setPadding(dp(18), dp(18), dp(18), dp(16))
      elevation = dp(8).toFloat()
    }

    val title = TextView(this).apply {
      text = "Elivo Assisted Autofill"
      textSize = 18f
      setTypeface(typeface, Typeface.BOLD)
      setTextColor(Color.parseColor("#0F172A"))
    }
    card.addView(title)

    val subtitle = TextView(this).apply {
      text = "Review detected fields before filling. Nothing is filled without your confirmation."
      textSize = 13f
      setTextColor(Color.parseColor("#475569"))
      setPadding(0, dp(4), 0, dp(10))
    }
    card.addView(subtitle)

    if (current.optOutMessage != null) {
      val banner = TextView(this).apply {
        text = current.optOutMessage
        textSize = 12.5f
        setTextColor(Color.parseColor("#92400E"))
        background = roundedBackground(Color.parseColor("#FEF3C7"), 10, Color.parseColor("#F59E0B"))
        setPadding(dp(12), dp(10), dp(12), dp(10))
      }
      card.addView(
        banner,
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
          bottomMargin = dp(10)
        },
      )
    }

    val feedback = TextView(this).apply {
      textSize = 12.5f
      setTextColor(Color.parseColor("#0F172A"))
      visibility = View.GONE
      setPadding(0, 0, 0, dp(8))
    }
    statusBanner = feedback
    card.addView(feedback)

    val scroll = ScrollView(this)
    val itemsBox = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
    }
    listContainer = itemsBox
    scroll.addView(itemsBox)
    card.addView(
      scroll,
      LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f).apply {
        topMargin = dp(2)
        bottomMargin = dp(12)
      },
    )

    val unlock = Button(this).apply {
      text = "Unlock Protected Identity Fields"
      isAllCaps = false
      setTextColor(Color.WHITE)
      background = roundedBackground(Color.parseColor("#0F2A4A"), 10)
      visibility = if (current.hasSelectedSensitiveEligible && unlockedSensitiveValues.isEmpty()) View.VISIBLE else View.GONE
      setOnClickListener { authenticateSensitiveFields() }
    }
    unlockButton = unlock
    card.addView(
      unlock,
      LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
        bottomMargin = dp(8)
      },
    )

    if (current.optOutStatus == OptOutStatus.ALLOWED) {
      val autoScrollBox = CheckBox(this).apply {
        text = "Auto-scroll to fill remaining fields"
        textSize = 13f
        setTextColor(Color.parseColor("#0F172A"))
        isChecked = true
        setOnCheckedChangeListener { _, _ -> updateActionButtons(preview ?: current) }
      }
      autoScrollCheckbox = autoScrollBox
      card.addView(
        autoScrollBox,
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
          bottomMargin = dp(8)
        },
      )
    }

    val actions = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.END
    }

    val cancel = Button(this).apply {
      text = "Close"
      isAllCaps = false
      setTextColor(Color.parseColor("#334155"))
      background = roundedBackground(Color.parseColor("#F1F5F9"), 10)
      setOnClickListener { finishWithCleanup() }
    }
    actions.addView(
      cancel,
      LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
        marginEnd = dp(8)
      },
    )

    val canConfirmInitially = current.canDirectFill ||
      (current.optOutStatus == OptOutStatus.ALLOWED && autoScrollCheckbox?.isChecked == true)
    val confirm = Button(this).apply {
      text = "Confirm & Fill"
      isAllCaps = false
      isEnabled = canConfirmInitially
      setTextColor(if (canConfirmInitially) Color.WHITE else Color.parseColor("#64748B"))
      background = roundedBackground(
        if (canConfirmInitially) Color.parseColor("#0D9488") else Color.parseColor("#E2E8F0"),
        10,
      )
      setOnClickListener { confirmAndFill() }
    }
    fillButton = confirm
    actions.addView(
      confirm,
      LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
    )

    card.addView(actions)
    overlay.addView(
      card,
      LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(520)),
    )
    return overlay
  }

  private fun renderItems(current: AssistedFillPreview) {
    val container = listContainer ?: return
    container.removeAllViews()

    if (current.items.isEmpty()) {
      container.addView(
        TextView(this).apply {
          text = "No eligible form fields were detected on the visible Chrome screen."
          textSize = 13.5f
          setTextColor(Color.parseColor("#64748B"))
          setPadding(dp(4), dp(12), dp(4), dp(12))
        },
      )
      return
    }

    for (item in current.items) {
      val row = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        background = roundedBackground(Color.parseColor("#F8FAFC"), 10, Color.parseColor("#E2E8F0"))
        setPadding(dp(12), dp(10), dp(12), dp(10))
      }

      val topRow = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
      }

      val unlockedValue = if (item.isSensitive && item.canonicalField != null) {
        unlockedSensitiveValues[item.canonicalField]?.second
      } else {
        null
      }
      val resolvedValue = item.ordinaryPreviewValue ?: unlockedValue
      val eligibleForDirectFill = current.optOutStatus == OptOutStatus.ALLOWED &&
        item.supportsSetText &&
        resolvedValue != null &&
        (item.status == CandidateStatus.READY || item.status == CandidateStatus.LOCKED_REQUIRES_AUTH)

      if (eligibleForDirectFill) {
        val checkbox = CheckBox(this).apply {
          isChecked = item.inputId in selectedInputIds
          setOnCheckedChangeListener { _, checked ->
            if (checked) selectedInputIds.add(item.inputId) else selectedInputIds.remove(item.inputId)
          }
        }
        topRow.addView(checkbox)
      }

      val labelCol = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
      }
      labelCol.addView(
        TextView(this).apply {
          text = item.detectedLabel
          textSize = 14f
          setTypeface(typeface, Typeface.BOLD)
          setTextColor(Color.parseColor("#0F172A"))
        },
      )
      labelCol.addView(
        TextView(this).apply {
          text = describeCurrentMapping(item)
          textSize = 11.5f
          setTextColor(Color.parseColor("#475569"))
        },
      )
      labelCol.addView(
        TextView(this).apply {
          text = describeItemStatus(item, resolvedValue != null, current.optOutStatus)
          textSize = 12f
          setTextColor(colorForStatus(item, resolvedValue != null, current.optOutStatus))
        },
      )
      topRow.addView(labelCol, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))

      val rightActions = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
      }
      if (item.status != CandidateStatus.FORBIDDEN) {
        val changeBtn = Button(this).apply {
          text = "Change"
          isAllCaps = false
          textSize = 11.5f
          setTextColor(Color.parseColor("#0F2A4A"))
          background = roundedBackground(Color.WHITE, 8, Color.parseColor("#CBD5E1"))
          setPadding(dp(8), dp(4), dp(8), dp(4))
          setOnClickListener { showManualMappingDialog(item) }
        }
        rightActions.addView(changeBtn)
      }

      if (resolvedValue != null && item.profileLabel != null) {
        val copyBtn = Button(this).apply {
          text = "Copy"
          isAllCaps = false
          textSize = 11.5f
          setTextColor(Color.parseColor("#0F2A4A"))
          background = roundedBackground(Color.WHITE, 8, Color.parseColor("#CBD5E1"))
          setPadding(dp(8), dp(4), dp(8), dp(4))
          setOnClickListener { copyApprovedValue(item.profileLabel, resolvedValue, item.isSensitive) }
        }
        rightActions.addView(
          copyBtn,
          LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            marginStart = dp(6)
          },
        )
      }
      topRow.addView(rightActions)

      row.addView(topRow)
      container.addView(
        row,
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
          bottomMargin = dp(8)
        },
      )
    }
  }

  private fun describeCurrentMapping(item: AssistedPreviewItem): String {
    val editedSuffix = if (item.isManuallyOverridden) " (edited)" else ""
    return when {
      item.status == CandidateStatus.SKIPPED_BY_USER -> "Mapping: Skipped for this session$editedSuffix"
      item.canonicalField != null -> {
        val display = FormLabelToProfileMapper.displayLabelFor(item.canonicalField)
        val lockSuffix = if (item.isSensitive) " (Protected)" else ""
        "Mapping: $display$lockSuffix$editedSuffix"
      }
      item.status == CandidateStatus.FORBIDDEN -> "Mapping: Blocked (security restriction)"
      else -> "Mapping: Unmapped$editedSuffix"
    }
  }

  private fun updateActionButtons(current: AssistedFillPreview) {
    unlockButton?.visibility =
      if (current.hasSelectedSensitiveEligible && unlockedSensitiveValues.isEmpty()) View.VISIBLE else View.GONE
    val canConfirm = current.canDirectFill ||
      (current.optOutStatus == OptOutStatus.ALLOWED && autoScrollCheckbox?.isChecked == true)
    fillButton?.apply {
      isEnabled = canConfirm
      setTextColor(if (canConfirm) Color.WHITE else Color.parseColor("#64748B"))
      background = roundedBackground(
        if (canConfirm) Color.parseColor("#0D9488") else Color.parseColor("#E2E8F0"),
        10,
      )
    }
  }

  private fun showManualMappingDialog(item: AssistedPreviewItem) {
    val id = sessionId ?: return
    val supported = FormLabelToProfileMapper.supportedProfileFields()
    val labels = mutableListOf("Skip this field")
    for (field in supported) {
      labels.add(if (field.isSensitive) "${field.displayLabel} (Protected)" else field.displayLabel)
    }
    AlertDialog.Builder(this)
      .setTitle("Map \"${item.detectedLabel}\"")
      .setItems(labels.toTypedArray()) { _, which ->
        val selectedCanonical = if (which == 0) null else supported[which - 1].canonicalField
        val updated = AssistedFillCoordinator.applyManualMappingOverride(
          context = this,
          sessionId = id,
          inputId = item.inputId,
          newCanonicalField = selectedCanonical,
        )
        if (updated == null) {
          showFeedback("Could not update mapping (session expired or field restricted).")
          return@setItems
        }
        preview = updated
        val updatedItem = updated.items.firstOrNull { it.inputId == item.inputId }
        if (updatedItem != null) {
          val hasUnlocked = updatedItem.isSensitive &&
            updatedItem.canonicalField != null &&
            unlockedSensitiveValues.containsKey(updatedItem.canonicalField)
          val selectable = updated.optOutStatus == OptOutStatus.ALLOWED &&
            updatedItem.supportsSetText &&
            (updatedItem.status == CandidateStatus.READY ||
              (updatedItem.status == CandidateStatus.LOCKED_REQUIRES_AUTH && hasUnlocked))
          if (selectable) selectedInputIds.add(updatedItem.inputId) else selectedInputIds.remove(updatedItem.inputId)
        }
        updateActionButtons(updated)
        renderItems(updated)
        showFeedback(
          if (selectedCanonical == null) {
            "Skipped for this session."
          } else {
            "Updated mapping for this session."
          },
        )
      }
      .setNegativeButton("Cancel", null)
      .show()
  }

  private fun describeItemStatus(
    item: AssistedPreviewItem,
    hasResolvedValue: Boolean,
    optOutStatus: OptOutStatus,
  ): String {
    if (item.isSensitive && !hasResolvedValue && item.status == CandidateStatus.LOCKED_REQUIRES_AUTH) {
      return "Protected (${item.canonicalField}) — authenticate to unlock"
    }
    return when (item.status) {
      CandidateStatus.PERMISSION_DISABLED -> "Disabled in Elivo Autofill permissions"
      CandidateStatus.MISSING_VALUE -> "No saved value available (${item.canonicalField ?: "profile"})"
      CandidateStatus.UNSUPPORTED_ACTION -> "Input does not support direct text insertion"
      CandidateStatus.SKIPPED_BY_USER -> "Will not be filled in this session"
      CandidateStatus.AMBIGUOUS -> "Ambiguous label — skipped for safety"
      CandidateStatus.FORBIDDEN -> "Blocked sensitive/payment/password field"
      CandidateStatus.UNKNOWN -> "No matching Elivo profile field"
      CandidateStatus.OPT_OUT_BLOCKED -> "Blocked by site/browser autofill opt-out"
      CandidateStatus.READY, CandidateStatus.LOCKED_REQUIRES_AUTH -> {
        val suffix = if (optOutStatus != OptOutStatus.ALLOWED) " (direct fill blocked; Copy available)" else ""
        val preview = if (item.isSensitive) "Verified identity value" else (item.ordinaryPreviewValue ?: "")
        val label = item.profileLabel ?: item.canonicalField ?: ""
        if (preview.isNotEmpty()) "$label: $preview$suffix" else "$label$suffix"
      }
    }
  }

  private fun colorForStatus(
    item: AssistedPreviewItem,
    hasResolvedValue: Boolean,
    optOutStatus: OptOutStatus,
  ): Int {
    if (item.isSensitive && !hasResolvedValue && item.status == CandidateStatus.LOCKED_REQUIRES_AUTH) {
      return Color.parseColor("#B45309")
    }
    return when (item.status) {
      CandidateStatus.READY, CandidateStatus.LOCKED_REQUIRES_AUTH ->
        if (optOutStatus == OptOutStatus.ALLOWED) Color.parseColor("#0F766E") else Color.parseColor("#475569")
      CandidateStatus.FORBIDDEN, CandidateStatus.AMBIGUOUS -> Color.parseColor("#B91C1C")
      else -> Color.parseColor("#64748B")
    }
  }

  private fun authenticateSensitiveFields() {
    val current = preview ?: return
    val expectedUserId = current.expectedUserId ?: return
    val biometricManager = BiometricManager.from(this)
    val authenticators = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
    } else {
      BiometricManager.Authenticators.DEVICE_CREDENTIAL
    }
    if (biometricManager.canAuthenticate(authenticators) != BiometricManager.BIOMETRIC_SUCCESS) {
      showFeedback("Device lock/biometric authentication is unavailable. Protected fields stay locked.")
      return
    }

    val prompt = BiometricPrompt(
      this,
      ContextCompat.getMainExecutor(this),
      object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
          val snapshot = AutofillCryptoStore.loadSensitiveSnapshot(this@AssistedFillActivity)
          if (snapshot == null || snapshot.userId != expectedUserId) {
            showFeedback("Could not unlock protected fields.")
            return
          }
          unlockedSensitiveValues.clear()
          for (record in snapshot.fields) {
            unlockedSensitiveValues.putIfAbsent(record.canonicalField, record.label to record.value)
          }
          unlockButton?.visibility = View.GONE
          showFeedback("Protected identity fields unlocked for this preview session.")
          renderItems(current)
        }

        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
          showFeedback("Authentication cancelled. Protected fields remain locked.")
        }
      },
    )

    val builder = BiometricPrompt.PromptInfo.Builder()
      .setTitle("Verify your identity")
      .setSubtitle("Unlock protected Elivo identity fields for this session")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      builder.setAllowedAuthenticators(authenticators)
    } else {
      @Suppress("DEPRECATION")
      builder.setDeviceCredentialAllowed(true)
    }
    prompt.authenticate(builder.build())
  }

  private fun authenticateForSensitiveFollowUp(sessionId: String, current: AssistedFillPreview) {
    val pending = AssistedFillCoordinator.getPendingSensitiveFollowUp(sessionId)
    val expectedUserId = current.expectedUserId
    val finishWithSkippedSummary = {
      val summary = AutoScrollSummary(
        filled = pending?.carriedFilled ?: 0,
        skipped = pending?.carriedSkipped ?: 0,
        failed = pending?.carriedFailed ?: 0,
        sensitiveSkipped = pending?.carriedSensitiveSkipped ?: 0,
        scrollSteps = pending?.carriedScrollSteps ?: 0,
        stopReason = "auth_cancelled_or_unavailable",
      )
      AssistedFillCoordinator.clearSession()
      setContentView(buildNoticeView("Elivo Autofill Summary", summary.formatUserMessage()))
    }
    if (pending == null || expectedUserId == null) {
      finishWithSkippedSummary()
      return
    }
    val biometricManager = BiometricManager.from(this)
    val authenticators = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
    } else {
      BiometricManager.Authenticators.DEVICE_CREDENTIAL
    }
    if (biometricManager.canAuthenticate(authenticators) != BiometricManager.BIOMETRIC_SUCCESS) {
      finishWithSkippedSummary()
      return
    }

    val prompt = BiometricPrompt(
      this,
      ContextCompat.getMainExecutor(this),
      object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
          val service = ElivoAccessibilityProbeService.getActiveInstance()
          val snapshot = AutofillCryptoStore.loadSensitiveSnapshot(this@AssistedFillActivity)
          if (service == null || snapshot == null || snapshot.userId != expectedUserId) {
            finishWithSkippedSummary()
            return
          }
          val unlocked = mutableMapOf<String, Pair<String, String>>()
          for (record in snapshot.fields) {
            unlocked.putIfAbsent(record.canonicalField, record.label to record.value)
          }
          val followUpRun = AssistedFillCoordinator.beginSensitiveFollowUpRun(sessionId, unlocked)
          unlocked.clear()
          if (followUpRun != null && service.startAutoScrollTraversal(applicationContext, followUpRun)) {
            isAutoScrollHandoff = true
            disableActivityTransitions()
            finish()
            return
          }
          finishWithSkippedSummary()
        }

        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
          finishWithSkippedSummary()
        }
      },
    )

    val builder = BiometricPrompt.PromptInfo.Builder()
      .setTitle("Verify your identity")
      .setSubtitle("Unlock ${pending.lockedSensitiveFieldKeys.size} protected identity field(s) to autofill")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      builder.setAllowedAuthenticators(authenticators)
    } else {
      @Suppress("DEPRECATION")
      builder.setDeviceCredentialAllowed(true)
    }
    prompt.authenticate(builder.build())
  }

  private fun copyApprovedValue(label: String, value: String, sensitive: Boolean) {
    val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
    val clip = ClipData.newPlainText(label, value)
    if (sensitive && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      clip.description.extras = PersistableBundle().apply {
        putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
      }
    }
    clipboard.setPrimaryClip(clip)
    Toast.makeText(this, "$label copied", Toast.LENGTH_SHORT).show()
  }

  private fun confirmAndFill() {
    val id = sessionId ?: return
    val current = preview ?: return
    val service = ElivoAccessibilityProbeService.getActiveInstance()
    if (service == null) {
      showFeedback("Accessibility service is no longer active.")
      return
    }
    if (current.optOutStatus != OptOutStatus.ALLOWED) {
      showFeedback("Direct filling is blocked to respect site/browser autofill opt-out rules.")
      return
    }

    val approved = mutableMapOf<Int, Pair<String, String>>()
    for (item in current.items) {
      if (item.inputId !in selectedInputIds) continue
      val canonical = item.canonicalField ?: continue
      val value = item.ordinaryPreviewValue ?: unlockedSensitiveValues[canonical]?.second ?: continue
      approved[item.inputId] = canonical to value
    }

    val shouldAutoScroll = autoScrollCheckbox?.isChecked == true && current.optOutStatus == OptOutStatus.ALLOWED
    if (shouldAutoScroll) {
      // Hand off to Chrome BEFORE running ACTION_SET_TEXT so the initial viewport
      // fills directly on the foregrounded Chrome form (no translucent overlay blocking focus).
      val uncheckedLabels = current.items
        .filter {
          it.inputId !in selectedInputIds && (
            it.status == CandidateStatus.READY ||
              (it.status == CandidateStatus.LOCKED_REQUIRES_AUTH &&
                it.canonicalField != null &&
                unlockedSensitiveValues.containsKey(it.canonicalField))
            )
        }
        .map { it.detectedLabel }
        .toSet()
      val run = AssistedFillCoordinator.beginAutoScrollRun(
        sessionId = id,
        userSkippedLabels = uncheckedLabels,
        unlockedSensitiveValues = unlockedSensitiveValues,
      )
      if (run != null && service.startAutoScrollTraversal(applicationContext, run)) {
        isAutoScrollHandoff = true
        unlockedSensitiveValues.clear()
        selectedInputIds.clear()
        disableActivityTransitions()
        finish()
        return
      }
      showFeedback("Could not start auto-scroll (session expired).")
      return
    }

    if (approved.isEmpty()) {
      showFeedback("Select at least one eligible field to fill.")
      return
    }

    val results = AssistedFillCoordinator.executeConfirmedFill(id, service, approved)
    val filled = results.count { it.outcome == FieldFillOutcome.FILLED }
    val failed = results.size - filled
    showFeedback("Filled $filled of ${results.size} field(s)." + if (failed > 0) " $failed could not be filled." else "")
    fillButton?.isEnabled = false
  }

  private fun showFeedback(message: String) {
    statusBanner?.apply {
      text = message
      visibility = View.VISIBLE
    }
  }

  private fun finishWithCleanup() {
    unlockedSensitiveValues.clear()
    selectedInputIds.clear()
    AssistedFillCoordinator.clearSession()
    finish()
  }

  private fun disableActivityTransitions() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      overrideActivityTransition(OVERRIDE_TRANSITION_OPEN, 0, 0)
      overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, 0)
    } else {
      @Suppress("DEPRECATION")
      overridePendingTransition(0, 0)
    }
  }

  override fun onDestroy() {
    unlockedSensitiveValues.clear()
    selectedInputIds.clear()
    if (isFinishing && !isCollapseOnly && !isAutoScrollHandoff) {
      AssistedFillCoordinator.clearSession()
    }
    super.onDestroy()
  }
}
