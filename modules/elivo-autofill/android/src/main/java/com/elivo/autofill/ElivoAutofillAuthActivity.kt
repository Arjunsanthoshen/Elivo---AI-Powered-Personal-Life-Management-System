package com.elivo.autofill

import android.app.Activity
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.service.autofill.Dataset
import android.view.autofill.AutofillId
import android.view.autofill.AutofillManager
import android.view.autofill.AutofillValue
import android.widget.RemoteViews
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity

/**
 * Translucent authentication gate launched before releasing ANY sensitive
 * identity identifier (Aadhaar, PAN, passport, DL, Voter ID, residence permit).
 *
 * Fails closed: if the device has no secure lock/biometric, or authentication
 * is cancelled/fails, no sensitive value is decrypted or returned.
 */
class ElivoAutofillAuthActivity : FragmentActivity() {
  companion object {
    const val EXTRA_AUTOFILL_IDS = "elivo.extra.AUTOFILL_IDS"
    const val EXTRA_CANONICAL_FIELDS = "elivo.extra.CANONICAL_FIELDS"
    const val EXTRA_EXPECTED_USER_ID = "elivo.extra.EXPECTED_USER_ID"
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    val autofillIds: ArrayList<AutofillId>? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableArrayListExtra(EXTRA_AUTOFILL_IDS, AutofillId::class.java)
    } else {
      @Suppress("DEPRECATION")
      intent.getParcelableArrayListExtra(EXTRA_AUTOFILL_IDS)
    }
    val canonicalFields = intent.getStringArrayListExtra(EXTRA_CANONICAL_FIELDS)
    val expectedUserId = intent.getStringExtra(EXTRA_EXPECTED_USER_ID)

    if (
      autofillIds.isNullOrEmpty()
      || canonicalFields.isNullOrEmpty()
      || autofillIds.size != canonicalFields.size
      || expectedUserId.isNullOrBlank()
    ) {
      failAndFinish()
      return
    }

    val biometricManager = BiometricManager.from(this)
    val authenticators = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
    } else {
      BiometricManager.Authenticators.DEVICE_CREDENTIAL
    }

    if (biometricManager.canAuthenticate(authenticators) != BiometricManager.BIOMETRIC_SUCCESS) {
      failAndFinish()
      return
    }

    val prompt = BiometricPrompt(
      this,
      ContextCompat.getMainExecutor(this),
      object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
          releaseSensitiveDataset(autofillIds, canonicalFields, expectedUserId)
        }

        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
          failAndFinish()
        }

        override fun onAuthenticationFailed() {
          // BiometricPrompt lets the user retry until max attempts or cancellation.
        }
      },
    )

    val promptInfoBuilder = BiometricPrompt.PromptInfo.Builder()
      .setTitle("Verify your identity")
      .setSubtitle("Unlock to autofill protected Elivo identity details")

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      promptInfoBuilder.setAllowedAuthenticators(authenticators)
    } else {
      @Suppress("DEPRECATION")
      promptInfoBuilder.setDeviceCredentialAllowed(true)
    }

    prompt.authenticate(promptInfoBuilder.build())
  }

  private fun releaseSensitiveDataset(
    autofillIds: List<AutofillId>,
    canonicalFields: List<String>,
    expectedUserId: String,
  ) {
    val snapshot = AutofillCryptoStore.loadSensitiveSnapshot(this)
    if (snapshot == null || snapshot.userId != expectedUserId) {
      failAndFinish()
      return
    }

    val byCanonical = snapshot.fields.groupBy { it.canonicalField }
    val datasetBuilder = Dataset.Builder()
    var filledCount = 0

    for (index in autofillIds.indices) {
      val canonical = canonicalFields[index]
      val record = byCanonical[canonical]?.firstOrNull() ?: continue
      val presentation = RemoteViews(packageName, R.layout.elivo_autofill_item).apply {
        setTextViewText(R.id.elivo_autofill_title, record.label)
        setTextViewText(R.id.elivo_autofill_subtitle, "Verified")
      }
      datasetBuilder.setValue(
        autofillIds[index],
        AutofillValue.forText(record.value),
        presentation,
      )
      filledCount++
    }

    if (filledCount == 0) {
      failAndFinish()
      return
    }

    val reply = Intent().apply {
      putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, datasetBuilder.build())
    }
    setResult(Activity.RESULT_OK, reply)
    finish()
  }

  private fun failAndFinish() {
    setResult(Activity.RESULT_CANCELED)
    finish()
  }
}
