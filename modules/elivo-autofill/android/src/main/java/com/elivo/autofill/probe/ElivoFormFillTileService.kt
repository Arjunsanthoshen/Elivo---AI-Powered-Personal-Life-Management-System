package com.elivo.autofill.probe

import android.app.PendingIntent
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.util.Log
import com.elivo.autofill.R
import java.util.concurrent.atomic.AtomicInteger

/**
 * User-initiated Quick Settings trigger ("Fill with Elivo").
 *
 * When the user taps this tile while viewing a Google Form in Chrome, it
 * dismisses the Quick Settings shade and directly populates recognised ordinary
 * permitted profile fields via ElivoAccessibilityProbeService + ACTION_SET_TEXT.
 * Sensitive identity fields remain protected (never decrypted without biometrics).
 */
class ElivoFormFillTileService : TileService() {
  companion object {
    private const val LOG_TAG = "ElivoTile"
    private val requestCodeCounter = AtomicInteger(100)
    internal const val MSG_SERVICE_DISABLED =
      "Enable Elivo Accessibility Probe in Android Settings → Accessibility first, then try again."
    internal const val MSG_SERVICE_RECONNECTING =
      "Elivo Accessibility Probe is enabled in Android Settings, but is currently reconnecting. Wait a moment and try again, or toggle it off and on if this persists."

    internal const val MSG_URL_BAR_HIDDEN =
      "Chrome's address bar is hidden or being edited. Scroll slightly up to reveal the URL, then tap Fill with Elivo."
    internal const val MSG_NOT_GOOGLE_FORMS =
      "Elivo Assisted Fill only runs on verified Google Forms pages (docs.google.com/forms/...). Direct filling is blocked on this page to respect site opt-out rules."
    internal const val MSG_NO_CHROME_FORM =
      "No active Chrome form detected. Open a Google Form in Chrome and try again."

    internal fun resolveUnavailableMessage(enabledInSystem: Boolean): String {
      return if (enabledInSystem) MSG_SERVICE_RECONNECTING else MSG_SERVICE_DISABLED
    }
  }

  override fun onStartListening() {
    super.onStartListening()
    val tile = qsTile ?: return
    val serviceActive = ElivoAccessibilityProbeService.getActiveInstance() != null
    val enabledInSystem = if (serviceActive) true else ElivoAccessibilityProbeService.isEnabledInSystemSettings(this)
    tile.state = if (serviceActive) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
    tile.label = "Fill with Elivo"
    tile.icon = Icon.createWithResource(this, R.drawable.elivo_qs_tile_icon)
    tile.updateTile()
    Log.i(LOG_TAG, "Tile listening: serviceConnected=$serviceActive enabledInSystem=$enabledInSystem")
  }

  override fun onClick() {
    super.onClick()
    val service = ElivoAccessibilityProbeService.getActiveInstance()
    Log.i(
      LOG_TAG,
      "Tile onClick: sdk=${Build.VERSION.SDK_INT} isLocked=$isLocked serviceActive=${service != null}",
    )

    if (service == null) {
      val enabledInSystem = ElivoAccessibilityProbeService.isEnabledInSystemSettings(this)
      Log.w(
        LOG_TAG,
        "Tile onClick: no active connected instance (enabledInSystem=$enabledInSystem); launching notice activity",
      )
      launchNoticeMessage(resolveUnavailableMessage(enabledInSystem))
      return
    }

    if (isLocked) {
      Log.w(LOG_TAG, "Tile onClick: device is locked; refusing assisted fill")
      return
    }

    Log.i(LOG_TAG, "Tile onClick: starting direct automatic Chrome fill")
    try {
      val dismissed = service.requestDirectFillFromTile(applicationContext)
      if (!dismissed) {
        Log.i(LOG_TAG, "Tile onClick: collapsing Quick Settings via trampoline activity")
        val collapseIntent = Intent(this, AssistedFillActivity::class.java).apply {
          setPackage(packageName)
          addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
              Intent.FLAG_ACTIVITY_MULTIPLE_TASK or
              Intent.FLAG_ACTIVITY_NO_ANIMATION,
          )
          putExtra(AssistedFillActivity.EXTRA_COLLAPSE_ONLY, true)
        }
        launchNoticeActivity(collapseIntent)
      }
    } catch (error: Exception) {
      Log.e(LOG_TAG, "Tile onClick: direct automatic fill failed", error)
    }
  }

  private fun launchNoticeMessage(message: String) {
    val noticeIntent = Intent(this, AssistedFillActivity::class.java).apply {
      setPackage(packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      putExtra(AssistedFillActivity.EXTRA_ERROR_MESSAGE, message)
    }
    launchNoticeActivity(noticeIntent)
  }

  private fun launchNoticeActivity(intent: Intent) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        val requestCode = requestCodeCounter.incrementAndGet()
        val pending = PendingIntent.getActivity(
          this,
          requestCode,
          intent,
          PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        startActivityAndCollapse(pending)
      } else {
        @Suppress("DEPRECATION")
        startActivityAndCollapse(intent)
      }
    } catch (error: Exception) {
      Log.e(LOG_TAG, "Tile notice launch FAILED", error)
    }
  }
}
