/* global __dirname */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const withElivoAutofill = require('../plugins/withElivoAutofill');
const withAccessibilityProbe = require('../plugins/withAccessibilityProbe');

const root = path.resolve(__dirname, '..');

test('withAccessibilityProbe registers probe service idempotently without disturbing ElivoAutofillService', () => {
  const manifest = {
    manifest: {
      $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
      application: [{ $: { 'android:name': '.MainApplication' } }],
    },
  };

  withElivoAutofill.ensureAutofillManifestEntries(manifest, 'com.elivo.app');
  withAccessibilityProbe.ensureAccessibilityProbeService(manifest);
  withAccessibilityProbe.ensureAccessibilityProbeService(manifest);

  const services = manifest.manifest.application[0].service;
  const activities = manifest.manifest.application[0].activity || [];
  const autofillServices = services.filter(s => s.$['android:name'] === withElivoAutofill.SERVICE_NAME);
  const probeServices = services.filter(s => s.$['android:name'] === withAccessibilityProbe.PROBE_SERVICE_NAME);
  const tileServices = services.filter(s => s.$['android:name'] === withAccessibilityProbe.TILE_SERVICE_NAME);
  const previewActivities = activities.filter(a => a.$['android:name'] === withAccessibilityProbe.ASSISTED_FILL_ACTIVITY_NAME);

  assert.equal(autofillServices.length, 1);
  assert.equal(probeServices.length, 1);
  assert.equal(tileServices.length, 1);
  assert.equal(previewActivities.length, 1);
  assert.equal(probeServices[0].$['android:permission'], 'android.permission.BIND_ACCESSIBILITY_SERVICE');
  assert.equal(probeServices[0].$['android:exported'], 'true');
  assert.equal(tileServices[0].$['android:permission'], 'android.permission.BIND_QUICK_SETTINGS_TILE');
  assert.equal(tileServices[0].$['android:exported'], 'true');
  assert.equal(tileServices[0].$['android:icon'], '@drawable/elivo_qs_tile_icon');
  assert.equal(previewActivities[0].$['android:exported'], 'false');
  assert.equal(previewActivities[0].$['android:excludeFromRecents'], 'true');
  assert.equal(previewActivities[0].$['android:noHistory'], 'true');
  assert.equal(previewActivities[0].$['android:taskAffinity'], '');
  assert.equal(previewActivities[0].$['android:theme'], '@android:style/Theme.Translucent.NoTitleBar');
  assert.equal(
    probeServices[0]['meta-data'][0].$['android:resource'],
    '@xml/elivo_accessibility_probe',
  );
  assert.equal(
    probeServices[0]['intent-filter'][0].action[0].$['android:name'],
    'android.accessibilityservice.AccessibilityService',
  );
});

test('probe XML restricts to Chrome, enables window content retrieval, and has no gesture permission', () => {
  const xmlPath = path.join(root, 'modules/elivo-autofill/android/src/main/res/xml/elivo_accessibility_probe.xml');
  const xml = fs.readFileSync(xmlPath, 'utf8');

  assert.match(xml, /android:canRetrieveWindowContent="true"/);
  assert.match(xml, /android:packageNames="com\.android\.chrome"/);
  assert.match(xml, /typeViewScrolled/);
  assert.doesNotMatch(xml, /canPerformGestures="true"/);
});

test('Quick Settings tile icon drawable exists and is wired in ElivoFormFillTileService', () => {
  const iconPath = path.join(root, 'modules/elivo-autofill/android/src/main/res/drawable/elivo_qs_tile_icon.png');
  assert.ok(fs.existsSync(iconPath), 'elivo_qs_tile_icon.png should exist');
  assert.ok(fs.statSync(iconPath).size > 0, 'elivo_qs_tile_icon.png should be non-empty');

  const tileKtPath = path.join(
    root,
    'modules/elivo-autofill/android/src/main/java/com/elivo/autofill/probe/ElivoFormFillTileService.kt',
  );
  const tileKt = fs.readFileSync(tileKtPath, 'utf8');
  assert.match(tileKt, /import android\.graphics\.drawable\.Icon/);
  assert.match(tileKt, /import com\.elivo\.autofill\.R/);
  assert.match(tileKt, /tile\.icon = Icon\.createWithResource\(this, R\.drawable\.elivo_qs_tile_icon\)/);
  assert.match(tileKt, /tile\.label = "Fill with Elivo"/);
});

test('app.json registers the temporary accessibility probe plugin', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
  const plugins = appJson.expo.plugins.map(entry => (Array.isArray(entry) ? entry[0] : entry));

  assert.ok(plugins.includes('./plugins/withElivoAutofill'));
  assert.ok(plugins.includes('./plugins/withAccessibilityProbe'));
});
