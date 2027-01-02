package com.elivo.autofill

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.autofill.AutofillManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ElivoAutofillModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ElivoAutofill")

    AsyncFunction("isSupported") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
    }

    AsyncFunction("isEnabled") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
        return@AsyncFunction false
      }
      val manager = context.getSystemService(AutofillManager::class.java)
      manager?.hasEnabledAutofillServices() == true
    }

    AsyncFunction("openAutofillSettings") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
        return@AsyncFunction false
      }
      val activity = appContext.currentActivity
      val target = Intent(
        Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE,
        Uri.parse("package:${context.packageName}"),
      ).apply {
        if (activity == null) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      try {
        (activity ?: context).startActivity(target)
        true
      } catch (_: Exception) {
        try {
          val fallback = Intent(Settings.ACTION_SETTINGS).apply {
            if (activity == null) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          (activity ?: context).startActivity(fallback)
          true
        } catch (_: Exception) {
          false
        }
      }
    }

    AsyncFunction("syncSnapshot") { payloadJson: String ->
      AutofillCryptoStore.saveSnapshot(context, payloadJson)
      true
    }

    AsyncFunction("clearSnapshot") {
      AutofillCryptoStore.clearAll(context)
      true
    }

    AsyncFunction("getStatus") {
      val supported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
      val enabled = if (supported) {
        context.getSystemService(AutofillManager::class.java)?.hasEnabledAutofillServices() == true
      } else {
        false
      }
      val meta = AutofillCryptoStore.readMetadata(context)
      mapOf(
        "supported" to supported,
        "enabled" to enabled,
        "hasSnapshot" to (meta != null),
        "ordinaryCount" to (meta?.ordinaryCount ?: 0),
        "sensitiveCount" to (meta?.sensitiveCount ?: 0),
        "updatedAt" to (meta?.updatedAtMs ?: 0L).toDouble(),
        "expiresAt" to (meta?.expiresAtMs ?: 0L).toDouble(),
        "userId" to meta?.userId,
      )
    }
  }
}
