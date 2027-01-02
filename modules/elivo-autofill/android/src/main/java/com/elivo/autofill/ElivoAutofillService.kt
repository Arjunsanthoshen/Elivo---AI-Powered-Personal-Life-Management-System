package com.elivo.autofill

import android.app.PendingIntent
import android.content.Intent
import android.os.CancellationSignal
import android.service.autofill.AutofillService
import android.service.autofill.Dataset
import android.service.autofill.FillCallback
import android.service.autofill.FillRequest
import android.service.autofill.FillResponse
import android.service.autofill.SaveCallback
import android.service.autofill.SaveRequest
import android.util.Log
import android.view.View
import android.view.autofill.AutofillId
import android.view.autofill.AutofillValue
import android.widget.RemoteViews

/**
 * Android system AutofillService backed by Elivo's Keystore-encrypted snapshots.
 *
 * - Ordinary approved fields fill directly as a Dataset.
 * - Sensitive identity fields NEVER decrypt in onFillRequest(). They return a
 *   locked Dataset that launches ElivoAutofillAuthActivity for BiometricPrompt
 *   / device credential verification before releasing any value.
 * - Never saves third-party passwords or secrets.
 */
class ElivoAutofillService : AutofillService() {
  companion object {
    private const val LOG_TAG = "ElivoAutofill"
  }

  override fun onFillRequest(
    request: FillRequest,
    cancellationSignal: CancellationSignal,
    callback: FillCallback,
  ) {
    Log.i(LOG_TAG, "onFillRequest started: requestId=${request.id}")
    if (cancellationSignal.isCanceled) {
      Log.i(LOG_TAG, "Early return: requestId=${request.id} reason=cancelled_before_metadata")
      return
    }

    val metadata = AutofillCryptoStore.readMetadata(this)
    Log.i(LOG_TAG, "Metadata loaded: requestId=${request.id} found=${metadata != null}")
    if (metadata == null) {
      AutofillFieldMatcher.clearHintCache(reason = "missing_metadata")
      Log.i(LOG_TAG, "Returning null: requestId=${request.id} reason=missing_metadata")
      callback.onSuccess(null)
      return
    }

    val structure = request.fillContexts.lastOrNull()?.structure
    Log.i(LOG_TAG, "Fill structure check: requestId=${request.id} found=${structure != null}")
    if (structure == null) {
      Log.i(LOG_TAG, "Returning null: requestId=${request.id} reason=missing_structure")
      callback.onSuccess(null)
      return
    }

    val matched = AutofillFieldMatcher.findMatchingFields(structure)
    val matchedNames = matched.joinToString(",") { it.canonicalField }
    Log.i(LOG_TAG, "Matched fields: requestId=${request.id} count=${matched.size} fields=[$matchedNames]")
    if (matched.isEmpty() || cancellationSignal.isCanceled) {
      val reason = if (matched.isEmpty()) "no_matching_fields" else "cancelled_after_matching"
      Log.i(LOG_TAG, "Returning null: requestId=${request.id} reason=$reason")
      callback.onSuccess(null)
      return
    }

    val responseBuilder = FillResponse.Builder()
    var addedDataset = false

    // 1. Ordinary approved fields (safe to decrypt for immediate suggestion).
    val ordinaryMatches = matched.filter { !it.isSensitive }
    Log.i(LOG_TAG, "Ordinary matches: requestId=${request.id} count=${ordinaryMatches.size}")
    if (ordinaryMatches.isNotEmpty()) {
      val ordinarySnapshot = AutofillCryptoStore.loadOrdinarySnapshot(this)
      Log.i(LOG_TAG, "Ordinary snapshot loaded: requestId=${request.id} success=${ordinarySnapshot != null}")
      if (ordinarySnapshot != null) {
        val snapshotFieldNames = ordinarySnapshot.fields.joinToString(",") { it.canonicalField }
        Log.i(
          LOG_TAG,
          "Ordinary snapshot fields: requestId=${request.id} count=${ordinarySnapshot.fields.size} fields=[$snapshotFieldNames]",
        )
        val byCanonical = ordinarySnapshot.fields.groupBy { it.canonicalField }
        val datasetBuilder = Dataset.Builder()
        var ordinaryFilled = 0
        val previewParts = mutableListOf<String>()

        for (match in ordinaryMatches) {
          val record = byCanonical[match.canonicalField]?.firstOrNull() ?: continue
          val presentation = buildPresentation(
            title = record.label,
            subtitle = record.value,
            locked = false,
          )
          datasetBuilder.setValue(
            match.autofillId,
            AutofillValue.forText(record.value),
            presentation,
          )
          if (previewParts.size < 2) previewParts.add(record.label)
          ordinaryFilled++
        }

        Log.i(LOG_TAG, "Ordinary fields added to dataset: requestId=${request.id} count=$ordinaryFilled")
        if (ordinaryFilled > 0) {
          responseBuilder.addDataset(datasetBuilder.build())
          addedDataset = true
        }
      }
    }

    // 2. Sensitive approved fields (NEVER decrypted here; requires device auth).
    val sensitiveMetaSet = metadata.sensitiveCanonicalFields.toSet()
    val sensitiveMatches = matched.filter { it.isSensitive && sensitiveMetaSet.contains(it.canonicalField) }
    Log.i(LOG_TAG, "Sensitive matches: requestId=${request.id} count=${sensitiveMatches.size}")
    if (sensitiveMatches.isNotEmpty()) {
      val autofillIds = ArrayList<AutofillId>(sensitiveMatches.size)
      val canonicalFields = ArrayList<String>(sensitiveMatches.size)
      val authDatasetBuilder = Dataset.Builder()

      val lockedPresentation = buildPresentation(
        title = "Protected Identity Field",
        subtitle = "Authenticate to autofill",
        locked = true,
      )

      for (match in sensitiveMatches) {
        autofillIds.add(match.autofillId)
        canonicalFields.add(match.canonicalField)
        authDatasetBuilder.setValue(match.autofillId, null, lockedPresentation)
      }

      val authIntent = Intent(this, ElivoAutofillAuthActivity::class.java).apply {
        putParcelableArrayListExtra(ElivoAutofillAuthActivity.EXTRA_AUTOFILL_IDS, autofillIds)
        putStringArrayListExtra(ElivoAutofillAuthActivity.EXTRA_CANONICAL_FIELDS, canonicalFields)
        putExtra(ElivoAutofillAuthActivity.EXTRA_EXPECTED_USER_ID, metadata.userId)
      }
      val pendingIntent = PendingIntent.getActivity(
        this,
        request.id,
        authIntent,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
      authDatasetBuilder.setAuthentication(pendingIntent.intentSender)
      responseBuilder.addDataset(authDatasetBuilder.build())
      addedDataset = true
    }

    if (!addedDataset || cancellationSignal.isCanceled) {
      val reason = if (!addedDataset) "no_datasets_added" else "cancelled_before_response"
      Log.i(LOG_TAG, "Returning null: requestId=${request.id} reason=$reason")
      callback.onSuccess(null)
      return
    }
    Log.i(LOG_TAG, "Returning FillResponse: requestId=${request.id} result=non_null")
    callback.onSuccess(responseBuilder.build())
  }

  override fun onSaveRequest(request: SaveRequest, callback: SaveCallback) {
    // Elivo Autofill is read-only from the user's trusted profile; never capture form inputs.
    callback.onSuccess()
  }

  private fun buildPresentation(title: String, subtitle: String, locked: Boolean = false): RemoteViews {
    return RemoteViews(packageName, R.layout.elivo_autofill_item).apply {
      setTextViewText(R.id.elivo_autofill_title, title)
      setTextViewText(R.id.elivo_autofill_subtitle, subtitle)
      setViewVisibility(R.id.elivo_autofill_lock_wrap, if (locked) View.VISIBLE else View.GONE)
    }
  }
}
