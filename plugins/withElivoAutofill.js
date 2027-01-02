const fs = require('node:fs');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod, withGradleProperties } = require('expo/config-plugins');

const SERVICE_NAME = 'com.elivo.autofill.ElivoAutofillService';
const AUTH_ACTIVITY_NAME = 'com.elivo.autofill.ElivoAutofillAuthActivity';
const AUTOFILL_SERVICE_XML = '@xml/elivo_autofill_service';
const MIN_SDK_VERSION = '26';

function ensureMinSdkProperty(gradleProperties) {
  const existing = gradleProperties.find(
    item => item.type === 'property' && item.key === 'android.minSdkVersion',
  );
  const current = existing ? Number.parseInt(String(existing.value), 10) : NaN;
  // Never downgrade if the project already targets a higher minimum SDK.
  if (Number.isFinite(current) && current >= Number(MIN_SDK_VERSION)) {
    return gradleProperties;
  }
  return AndroidConfig.BuildProperties.updateAndroidBuildProperty(
    gradleProperties,
    'android.minSdkVersion',
    MIN_SDK_VERSION,
  );
}

function ensureAutofillManifestEntries(androidManifest, packageName) {
  const manifest = androidManifest.manifest;

  // Ensure android.permission.USE_BIOMETRIC is present once.
  const permissions = manifest['uses-permission'] ?? [];
  if (!permissions.some(item => item.$?.['android:name'] === 'android.permission.USE_BIOMETRIC')) {
    permissions.push({ $: { 'android:name': 'android.permission.USE_BIOMETRIC' } });
  }
  manifest['uses-permission'] = permissions;

  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(androidManifest);

  // Register ElivoAutofillService with BIND_AUTOFILL_SERVICE idempotently.
  const services = application.service ?? [];
  const serviceEntry = {
    $: {
      'android:name': SERVICE_NAME,
      'android:label': 'Elivo Autofill',
      'android:permission': 'android.permission.BIND_AUTOFILL_SERVICE',
      'android:exported': 'true',
    },
    'intent-filter': [
      {
        action: [{ $: { 'android:name': 'android.service.autofill.AutofillService' } }],
      },
    ],
    'meta-data': [
      {
        $: {
          'android:name': 'android.autofill',
          'android:resource': AUTOFILL_SERVICE_XML,
        },
      },
    ],
  };
  const existingServiceIdx = services.findIndex(item => item.$?.['android:name'] === SERVICE_NAME);
  if (existingServiceIdx >= 0) services[existingServiceIdx] = serviceEntry;
  else services.push(serviceEntry);
  application.service = services;

  // Register translucent biometric auth gate activity (never exported).
  const activities = application.activity ?? [];
  const authActivityEntry = {
    $: {
      'android:name': AUTH_ACTIVITY_NAME,
      'android:exported': 'false',
      'android:excludeFromRecents': 'true',
      'android:noHistory': 'true',
      'android:theme': '@android:style/Theme.Translucent.NoTitleBar',
    },
  };
  const existingActivityIdx = activities.findIndex(item => item.$?.['android:name'] === AUTH_ACTIVITY_NAME);
  if (existingActivityIdx >= 0) activities[existingActivityIdx] = authActivityEntry;
  else activities.push(authActivityEntry);
  application.activity = activities;

  // Ensure package attribute reflects configured Android package if missing in synthetic manifests.
  if (packageName && !manifest.$?.package) {
    manifest.$ = { ...manifest.$, package: packageName };
  }

  return androidManifest;
}

function withElivoAutofill(config) {
  config = withGradleProperties(config, modConfig => {
    modConfig.modResults = ensureMinSdkProperty(modConfig.modResults);
    return modConfig;
  });

  config = withAndroidManifest(config, modConfig => {
    const packageName = modConfig.android?.package ?? 'com.elivo.app';
    modConfig.modResults = ensureAutofillManifestEntries(modConfig.modResults, packageName);
    return modConfig;
  });

  config = withDangerousMod(config, [
    'android',
    async modConfig => {
      const packageName = modConfig.android?.package ?? 'com.elivo.app';
      const xmlDir = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(xmlDir, { recursive: true });
      const xml = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<autofill-service xmlns:android="http://schemas.android.com/apk/res/android"',
        `  android:settingsActivity="${packageName}.MainActivity" />`,
        '',
      ].join('\n');
      fs.writeFileSync(path.join(xmlDir, 'elivo_autofill_service.xml'), xml, 'utf8');
      return modConfig;
    },
  ]);

  return config;
}

module.exports = withElivoAutofill;
module.exports.ensureAutofillManifestEntries = ensureAutofillManifestEntries;
module.exports.ensureMinSdkProperty = ensureMinSdkProperty;
module.exports.MIN_SDK_VERSION = MIN_SDK_VERSION;
module.exports.SERVICE_NAME = SERVICE_NAME;
module.exports.AUTH_ACTIVITY_NAME = AUTH_ACTIVITY_NAME;
