const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const withElivoAutofill = require('../plugins/withElivoAutofill');

const root = path.resolve(__dirname, '..');

function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function('require', 'exports', outputText)((name) => {
    assert.ok(name in dependencies, `Missing mock dependency: ${name}`);
    return dependencies[name];
  }, exports);
  return exports;
}

const dateUtils = load('src/lib/date.ts');
const documentsData = load('src/components/documents/data.ts', { '@/lib/date': dateUtils });
const reconciliation = load('src/components/profile/reconciliation.ts', {
  '@/lib/api-url': { API_BASE_URL: 'https://api.example' },
  '@/lib/supabase': { supabase: { auth: { getSession: async () => ({}) } } },
});
const profileFields = load('src/components/profile/fields.ts', {
  '@/auth/validation': { emailError: () => undefined },
  '@/lib/date': dateUtils,
});
const perms = load('src/components/autofill/permissions.ts', {
  '@/components/documents/data': documentsData,
  '@/components/profile/reconciliation': reconciliation,
  '@/components/profile/fields': profileFields,
  '@/lib/date': dateUtils,
});

function createStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    async getItem(key) { return map.has(key) ? map.get(key) : null; },
    async setItem(key, value) { map.set(key, value); },
  };
}

test('native bridge degrades safely in Expo Go, iOS, and web when ElivoAutofill is absent', async () => {
  for (const [os, mod] of [['android', null], ['ios', { getStatus: async () => ({}) }], ['web', {}]]) {
    const bridge = load('src/components/autofill/native.ts', {
      expo: { requireOptionalNativeModule: () => mod },
      'react-native': { Platform: { OS: os } },
      './permissions': perms,
    });
    assert.equal(bridge.isNativeAutofillAvailable(), false);
    assert.deepEqual(await bridge.getNativeAutofillStatus(), {
      supported: false,
      enabled: false,
      hasSnapshot: false,
      ordinaryCount: 0,
      sensitiveCount: 0,
      updatedAt: 0,
      expiresAt: 0,
      userId: null,
    });
    assert.equal(await bridge.openAndroidAutofillSettings(), false);
    assert.equal(await bridge.syncNativeAutofillSnapshot({ version: 1, userId: 'u1', generatedAt: '', fields: [] }), false);
    assert.equal(await bridge.clearNativeAutofillSnapshot(), false);
  }
});

test('syncUserAutofillState syncs only enabled non-historical fields and clears when disabled or signed out', async () => {
  const calls = [];
  const nativeMod = {
    isSupported: async () => true,
    isEnabled: async () => true,
    openAutofillSettings: async () => true,
    syncSnapshot: async json => { calls.push({ op: 'sync', payload: JSON.parse(json) }); return true; },
    clearSnapshot: async () => { calls.push({ op: 'clear' }); return true; },
    getStatus: async () => ({ supported: true, enabled: true, hasSnapshot: true, ordinaryCount: 2, sensitiveCount: 1, updatedAt: 1, expiresAt: 2, userId: 'u1' }),
  };
  const bridge = load('src/components/autofill/native.ts', {
    expo: { requireOptionalNativeModule: () => nativeMod },
    'react-native': { Platform: { OS: 'android' } },
    './permissions': perms,
  });

  const storage = createStorage({
    [perms.autofillStorageKey('u1')]: JSON.stringify({
      version: 1,
      updatedAt: '2026-12-29T00:00:00.000Z',
      permissions: {
        'profile.full_name': true,
        'profile.phone': false,
        'singleton.pan_number': true,
        'singleton.aadhaar_number': false,
      },
    }),
  });
  const input = {
    profile: { name: 'Asha Nair', birthDate: '1998-05-14', phone: '+91 9876543210', address: '', city: 'Kochi', state: '', postalCode: '', country: 'India' },
    email: 'asha@example.com',
    singletons: { pan_number: 'ABCDE1234F', aadhaar_number: '2345 6789 1234' },
    education: [],
    trustedItems: [
      { id: 'h1', field_name: 'vehicle_registration_number', value: 'OLD-123', context: null, historical: true },
      { id: 'f1', field_name: 'policy_number', value: 'FAM-999', context: null, historical: false, family_profile_id: 'fam-1' },
    ],
  };

  assert.equal(await bridge.syncUserAutofillState(storage, 'u1', input, true), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].op, 'sync');
  const syncedKeys = calls[0].payload.fields.map(f => f.key);
  assert.ok(syncedKeys.includes('profile.full_name'));
  assert.ok(syncedKeys.includes('singleton.pan_number'));
  assert.ok(!syncedKeys.includes('profile.phone'), 'disabled field must not be synced');
  assert.ok(!syncedKeys.includes('singleton.aadhaar_number'), 'disabled sensitive field must not be synced');
  assert.ok(!calls[0].payload.fields.some(f => f.value === 'OLD-123' || f.value === 'FAM-999'));
  assert.equal(calls[0].payload.fields.find(f => f.key === 'singleton.pan_number').requiresDeviceAuth, true);

  // Disabling Autofill module clears native cache immediately.
  assert.equal(await bridge.syncUserAutofillState(storage, 'u1', input, false), true);
  assert.equal(calls.at(-1).op, 'clear');

  // Empty userId clears native cache immediately.
  assert.equal(await bridge.syncUserAutofillState(storage, '', input, true), true);
  assert.equal(calls.at(-1).op, 'clear');
});

test('signOut clears native autofill snapshot before signing out of Supabase', async () => {
  const order = [];
  const authReq = load('src/auth/use-auth-request.ts', {
    '@supabase/supabase-js': { isAuthError: () => false, isAuthRetryableFetchError: () => false },
    react: { useRef: i => ({ current: i }), useState: i => [i, () => {}] },
    '@/components/autofill/native': { clearNativeAutofillSnapshot: async () => { order.push('clear'); return true; } },
    '@/lib/supabase': { supabase: { auth: { signOut: async () => { order.push('signOut'); return { error: null }; } } } },
  });
  await authReq.signOut();
  assert.deepEqual(order, ['clear', 'signOut']);
});

test('withElivoAutofill config plugin registers service and auth activity idempotently', () => {
  const manifest = {
    manifest: {
      $: { package: 'com.elivo.app' },
      'uses-permission': [],
      application: [
        {
          $: { 'android:name': '.MainApplication' },
          activity: [{ $: { 'android:name': '.MainActivity' } }],
          service: [],
        },
      ],
    },
  };

  withElivoAutofill.ensureAutofillManifestEntries(manifest, 'com.elivo.app');
  withElivoAutofill.ensureAutofillManifestEntries(manifest, 'com.elivo.app');

  const permsList = manifest.manifest['uses-permission'].filter(p => p.$['android:name'] === 'android.permission.USE_BIOMETRIC');
  assert.equal(permsList.length, 1);

  const app = manifest.manifest.application[0];
  const matchingServices = app.service.filter(s => s.$['android:name'] === withElivoAutofill.SERVICE_NAME);
  assert.equal(matchingServices.length, 1);
  assert.equal(matchingServices[0].$['android:permission'], 'android.permission.BIND_AUTOFILL_SERVICE');
  assert.equal(matchingServices[0].$['android:exported'], 'true');
  assert.equal(matchingServices[0]['intent-filter'][0].action[0].$['android:name'], 'android.service.autofill.AutofillService');
  assert.equal(matchingServices[0]['meta-data'][0].$['android:resource'], '@xml/elivo_autofill_service');

  const authActivities = app.activity.filter(a => a.$['android:name'] === withElivoAutofill.AUTH_ACTIVITY_NAME);
  assert.equal(authActivities.length, 1);
  assert.equal(authActivities[0].$['android:exported'], 'false');
  assert.equal(authActivities[0].$['android:excludeFromRecents'], 'true');
});

test('withElivoAutofill sets android.minSdkVersion to 26 without altering other SDK properties', () => {
  const props = [
    { type: 'property', key: 'android.minSdkVersion', value: '24' },
    { type: 'property', key: 'android.targetSdkVersion', value: '36' },
    { type: 'property', key: 'android.compileSdkVersion', value: '36' },
  ];
  const updated = withElivoAutofill.ensureMinSdkProperty(props);
  assert.equal(updated.find(p => p.key === 'android.minSdkVersion').value, '26');
  assert.equal(updated.filter(p => p.key === 'android.minSdkVersion').length, 1);
  assert.equal(updated.find(p => p.key === 'android.targetSdkVersion').value, '36');
  assert.equal(updated.find(p => p.key === 'android.compileSdkVersion').value, '36');

  // Empty properties list -> adds android.minSdkVersion=26.
  const added = withElivoAutofill.ensureMinSdkProperty([]);
  assert.deepEqual(added, [{ type: 'property', key: 'android.minSdkVersion', value: '26' }]);

  // Higher minSdkVersion is preserved (never downgraded).
  const higher = withElivoAutofill.ensureMinSdkProperty([{ type: 'property', key: 'android.minSdkVersion', value: '28' }]);
  assert.equal(higher.find(p => p.key === 'android.minSdkVersion').value, '28');
});
