const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const PROBE_SERVICE_NAME = 'com.elivo.autofill.probe.ElivoAccessibilityProbeService';
const ASSISTED_FILL_ACTIVITY_NAME = 'com.elivo.autofill.probe.AssistedFillActivity';
const TILE_SERVICE_NAME = 'com.elivo.autofill.probe.ElivoFormFillTileService';
const PROBE_XML_RESOURCE = '@xml/elivo_accessibility_probe';

/**
 * Registers the isolated Accessibility-assisted preview/fill components
 * without touching ElivoAutofillService.
 */
function ensureAccessibilityProbeService(androidManifest) {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(androidManifest);
  const services = application.service ?? [];
  const probeEntry = {
    $: {
      'android:name': PROBE_SERVICE_NAME,
      'android:label': 'Elivo Accessibility Probe (Temp)',
      'android:permission': 'android.permission.BIND_ACCESSIBILITY_SERVICE',
      'android:exported': 'true',
    },
    'intent-filter': [
      {
        action: [{ $: { 'android:name': 'android.accessibilityservice.AccessibilityService' } }],
      },
    ],
    'meta-data': [
      {
        $: {
          'android:name': 'android.accessibilityservice',
          'android:resource': PROBE_XML_RESOURCE,
        },
      },
    ],
  };

  const existingIdx = services.findIndex(item => item.$?.['android:name'] === PROBE_SERVICE_NAME);
  if (existingIdx >= 0) services[existingIdx] = probeEntry;
  else services.push(probeEntry);

  const tileEntry = {
    $: {
      'android:name': TILE_SERVICE_NAME,
      'android:label': 'Fill with Elivo',
      'android:icon': '@drawable/elivo_qs_tile_icon',
      'android:permission': 'android.permission.BIND_QUICK_SETTINGS_TILE',
      'android:exported': 'true',
    },
    'intent-filter': [
      {
        action: [{ $: { 'android:name': 'android.service.quicksettings.action.QS_TILE' } }],
      },
    ],
  };
  const existingTileIdx = services.findIndex(item => item.$?.['android:name'] === TILE_SERVICE_NAME);
  if (existingTileIdx >= 0) services[existingTileIdx] = tileEntry;
  else services.push(tileEntry);
  application.service = services;

  const activities = application.activity ?? [];
  const previewActivityEntry = {
    $: {
      'android:name': ASSISTED_FILL_ACTIVITY_NAME,
      'android:exported': 'false',
      'android:excludeFromRecents': 'true',
      'android:noHistory': 'true',
      'android:taskAffinity': '',
      'android:theme': '@android:style/Theme.Translucent.NoTitleBar',
    },
  };
  const existingActivityIdx = activities.findIndex(item => item.$?.['android:name'] === ASSISTED_FILL_ACTIVITY_NAME);
  if (existingActivityIdx >= 0) activities[existingActivityIdx] = previewActivityEntry;
  else activities.push(previewActivityEntry);
  application.activity = activities;

  return androidManifest;
}

function withAccessibilityProbe(config) {
  return withAndroidManifest(config, modConfig => {
    modConfig.modResults = ensureAccessibilityProbeService(modConfig.modResults);
    return modConfig;
  });
}

module.exports = withAccessibilityProbe;
module.exports.ensureAccessibilityProbeService = ensureAccessibilityProbeService;
module.exports.PROBE_SERVICE_NAME = PROBE_SERVICE_NAME;
module.exports.ASSISTED_FILL_ACTIVITY_NAME = ASSISTED_FILL_ACTIVITY_NAME;
module.exports.TILE_SERVICE_NAME = TILE_SERVICE_NAME;
module.exports.PROBE_XML_RESOURCE = PROBE_XML_RESOURCE;
