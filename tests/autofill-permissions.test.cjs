const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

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

function createMemoryStorage() {
  const store = new Map();
  let failNextSet = false;
  return {
    store,
    setFailNextSet(value) { failNextSet = value; },
    async getItem(key) { return store.has(key) ? store.get(key) : null; },
    async setItem(key, value) {
      if (failNextSet) {
        failNextSet = false;
        throw new Error('Disk full');
      }
      store.set(key, value);
    },
  };
}

function collectElements(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, out);
    return out;
  }
  out.push(node);
  if (node.props) {
    if (node.props.children) collectElements(node.props.children, out);
    if (node.props.footer) collectElements(node.props.footer, out);
  }
  return out;
}

function collectText(node, out = []) {
  if (node === null || node === undefined || typeof node === 'boolean') return out;
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, out);
    return out;
  }
  if (node.props?.children) collectText(node.props.children, out);
  return out;
}

const sampleInput = {
  profile: {
    name: 'Asha Nair',
    birthDate: '1998-05-14',
    phone: '+91 9876543210',
    address: '12 Lake View Road',
    city: 'Kochi',
    state: 'Kerala',
    postalCode: '682001',
    country: 'India',
  },
  email: 'asha@example.com',
  singletons: {
    gender: 'Female',
    blood_group: 'O+',
    nationality: 'Indian',
    place_of_birth: 'Kochi',
    aadhaar_number: '2345 6789 1234',
    pan_number: 'ABCDE1234F',
    passport_number: 'Z1234567',
    driving_licence_number: 'KL0720200012345',
    voter_id_number: 'ABC1234567',
    residence_permit_number: 'RP99887766',
  },
  education: [
    {
      id: 'edu-1',
      label: 'Degree',
      value: 'B.Tech',
      organization: 'NIT Calicut',
      end_date: '2020-06-01',
    },
  ],
  trustedItems: [
    // Valid additional current item -> included
    { id: 'add-1', field_name: 'vehicle_registration_number', value: 'KL-07-AB-1234', context: null, historical: false },
    // Historical item -> MUST be excluded
    { id: 'hist-1', field_name: 'vehicle_registration_number', value: 'KL-01-OLD-0001', context: null, historical: true },
    // Duplicate singleton/column/education items -> MUST be excluded
    { id: 'dup-1', field_name: 'blood_group', value: 'O+', context: null, historical: false },
    { id: 'dup-2', field_name: 'full_name', value: 'Asha Nair', context: null, historical: false },
    { id: 'dup-3', field_name: 'degree', value: 'B.Tech', context: null, historical: false },
    // Family-scoped item -> MUST be excluded
    { id: 'fam-1', field_name: 'customer_id', value: 'FAM999', context: null, historical: false, family_profile_id: 'family-uuid-1' },
    { id: 'fam-2', field_name: 'policy_number', value: 'POL888', context: null, historical: false, category: 'document_information:family-uuid-1' },
  ],
};

test('buildAutofillFields covers all 5 categories, excludes historical/family/duplicates, and masks sensitive values', () => {
  const fields = perms.buildAutofillFields(sampleInput);
  const categories = [...new Set(fields.map(f => f.category))];
  assert.deepEqual(categories, ['personal', 'contact', 'identity', 'education', 'additional']);

  const values = fields.map(f => f.value);
  assert.ok(!values.includes('KL-01-OLD-0001'), 'historical value must be excluded');
  assert.ok(!values.includes('FAM999'), 'family_profile_id row must be excluded');
  assert.ok(!values.includes('POL888'), 'family category namespace must be excluded');

  // Duplicates must not appear in Additional Information.
  const additional = fields.filter(f => f.category === 'additional');
  assert.equal(additional.length, 1);
  assert.equal(additional[0].value, 'KL-07-AB-1234');

  // Dates formatted as DD-MM-YYYY.
  const dob = fields.find(f => f.key === 'profile.date_of_birth');
  assert.equal(dob.displayValue, '14-05-1998');
  const grad = fields.find(f => f.canonicalField === 'graduation_date');
  assert.equal(grad.displayValue, '01-06-2020');

  // All 6 sensitive identity numbers are masked in UI displayValue.
  for (const field of ['aadhaar_number', 'pan_number', 'passport_number', 'driving_licence_number', 'voter_id_number', 'residence_permit_number']) {
    const entry = fields.find(f => f.canonicalField === field);
    assert.ok(entry, `Missing identity field ${field}`);
    assert.equal(entry.sensitive, true);
    assert.notEqual(entry.displayValue, entry.value);
  }
  assert.equal(fields.find(f => f.canonicalField === 'aadhaar_number').displayValue, 'XXXX XXXX 1234');
});

test('default permissions enable ordinary fields and disable all 6 sensitive identity fields', () => {
  const fields = perms.buildAutofillFields(sampleInput);
  for (const field of fields) {
    const expected = field.category !== 'identity';
    assert.equal(perms.defaultPermissionForField(field), expected, `${field.key} default`);
    assert.equal(perms.resolveFieldPermission(field, {}), expected, `${field.key} resolved default`);
  }

  // Newly discovered fields apply defaults without resetting existing saved choices.
  const saved = { 'profile.full_name': false, 'singleton.pan_number': true };
  assert.equal(perms.resolveFieldPermission(fields.find(f => f.key === 'profile.full_name'), saved), false);
  assert.equal(perms.resolveFieldPermission(fields.find(f => f.key === 'singleton.pan_number'), saved), true);
  assert.equal(perms.resolveFieldPermission(fields.find(f => f.key === 'profile.city'), saved), true);
  assert.equal(perms.resolveFieldPermission(fields.find(f => f.key === 'singleton.aadhaar_number'), saved), false);
});

test('preferences persist per user across reloads/re-login and buildAutofillPayload excludes disabled fields', async () => {
  const storage = createMemoryStorage();
  const fields = perms.buildAutofillFields(sampleInput);
  const userA = 'user-a';
  const userB = 'user-b';

  await perms.saveAutofillPermissions(storage, userA, {
    'profile.phone': false,
    'singleton.pan_number': true,
    'singleton.aadhaar_number': false,
  });

  // Simulate app restart / re-login for user A -> preferences retained.
  const reloadedA = await perms.loadAutofillPermissions(storage, userA);
  assert.equal(reloadedA.permissions['profile.phone'], false);
  assert.equal(reloadedA.permissions['singleton.pan_number'], true);

  // User B is completely isolated.
  const loadedB = await perms.loadAutofillPermissions(storage, userB);
  assert.deepEqual(loadedB.permissions, {});

  // Payload for user A omits disabled fields and marks sensitive enabled fields as requiresDeviceAuth.
  const payload = perms.buildAutofillPayload(userA, fields, reloadedA.permissions, new Date('2026-12-29T10:00:00Z'));
  const keys = payload.fields.map(f => f.key);
  assert.ok(keys.includes('profile.full_name'));
  assert.ok(!keys.includes('profile.phone'), 'disabled ordinary field must be omitted');
  assert.ok(!keys.includes('singleton.aadhaar_number'), 'disabled sensitive field must be omitted');
  assert.ok(keys.includes('singleton.pan_number'), 'explicitly enabled sensitive field included');
  assert.equal(payload.fields.find(f => f.key === 'singleton.pan_number').requiresDeviceAuth, true);
  assert.equal(payload.fields.find(f => f.key === 'profile.full_name').requiresDeviceAuth, false);
});

test('Autofill screen renders categories, masks sensitive IDs, toggles fields independently, saves, and preserves unsaved changes on error', async () => {
  const storage = createMemoryStorage();
  const slots = [];
  const refs = [];
  let stateIndex = 0;
  let refIndex = 0;
  let pendingEffects = [];

  const AutofillScreen = load('src/app/(app)/autofill.tsx', {
    react: {
      useState: initial => {
        const i = stateIndex++;
        if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
        return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
      },
      useRef: initial => {
        const i = refIndex++;
        if (!refs[i]) refs[i] = { current: initial };
        return refs[i];
      },
      useMemo: fn => fn(),
      useCallback: fn => fn,
      useEffect: fn => { pendingEffects.push(fn); },
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
    'expo-router': { router: { push: () => {} }, useFocusEffect: () => {} },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', StyleSheet: { create: s => s, hairlineWidth: 1 }, View: 'View' },
    '@/auth/session': { useSession: () => ({ session: { user: { id: 'user-ui' } } }) },
    '@/components/button': { Button: 'Button' },
    '@/components/autofill/permissions': perms,
    '@/components/autofill/native': { syncNativeAutofillSnapshot: async () => false },
    '@/components/dashboard/controls': { Glyph: 'Glyph' },
    '@/components/empty-state': { EmptyState: 'EmptyState' },
    '@/components/module-screen': { ModuleScreen: 'ModuleScreen', styles: { center: {}, label: {} } },
    '@/components/profile/provider': {
      useProfile: () => ({
        profile: { data: sampleInput.profile, loading: false },
        education: { data: sampleInput.education, loading: false },
        singletons: sampleInput.singletons,
        trustedItems: sampleInput.trustedItems,
        trustedLoading: false,
        trustedError: undefined,
        email: sampleInput.email,
        retry: () => {},
        reload: () => {},
      }),
    },
    '@/components/profile/ui': { FieldIcon: 'FieldIcon', ProfileHeading: 'ProfileHeading', ProfileStatus: 'ProfileStatus' },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Spacing: { two: 8 }, Typography: { caption: {}, compact: {}, link: {} } },
    '@/hooks/use-card-style': { useCardStyle: () => ({ borderRadius: 14 }) },
    '@/hooks/use-theme': { useTheme: () => ({ accent: '#0d9488', button: '#0f766e', card: '#fff', divider: '#ddd', error: '#c00', success: '#0a0', warning: '#a60', summary: '#eef', tile: '#e2f5f2', backgroundElement: '#f1f5f9', text: '#111', textSecondary: '#666' }) },
  }).default;

  const render = () => { stateIndex = 0; refIndex = 0; pendingEffects = []; return AutofillScreen(); };
  let tree = render();
  for (const fx of pendingEffects) fx();
  await new Promise(resolve => setImmediate(resolve));
  tree = render();

  const text = collectText(tree).join(' ');
  for (const heading of ['Personal Information', 'Contact Information', 'Identity Documents', 'Education', 'Additional Information']) {
    assert.match(text, new RegExp(heading));
  }
  // Never expose raw sensitive identity numbers in screen text.
  assert.doesNotMatch(text, /2345 6789 1234|ABCDE1234F|Z1234567|KL0720200012345|ABC1234567|RP99887766/);
  assert.match(text, /XXXX XXXX 1234/);
  // Historical value never rendered.
  assert.doesNotMatch(text, /KL-01-OLD-0001/);

  // Toggle Full name OFF and PAN ON.
  const nameSwitch = collectElements(tree).find(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'Full name autofill permission');
  const panSwitch = collectElements(tree).find(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'PAN number autofill permission');
  assert.equal(nameSwitch.props.accessibilityState.checked, true);
  assert.equal(panSwitch.props.accessibilityState.checked, false);

  nameSwitch.props.onPress();
  panSwitch.props.onPress();
  tree = render();
  assert.equal(collectElements(tree).find(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'Full name autofill permission').props.accessibilityState.checked, false);
  assert.equal(collectElements(tree).find(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'PAN number autofill permission').props.accessibilityState.checked, true);

  // Failed save preserves unsaved draft changes.
  storage.setFailNextSet(true);
  collectElements(tree.props.footer).find(el => el.type === 'Button' && el.props.label === 'Save Preferences').props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  tree = render();
  assert.match(collectText(tree).join(' '), /Couldn’t save autofill preferences/);
  assert.equal(collectElements(tree).find(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'Full name autofill permission').props.accessibilityState.checked, false);
  assert.equal(collectElements(tree).find(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'PAN number autofill permission').props.accessibilityState.checked, true);

  // Retry succeeds and persists to AsyncStorage.
  collectElements(tree.props.footer).find(el => el.type === 'Button' && el.props.label === 'Save Preferences').props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  tree = render();
  assert.match(collectText(tree).join(' '), /Autofill preferences saved\./);
  const stored = await perms.loadAutofillPermissions(storage, 'user-ui');
  assert.equal(stored.permissions['profile.full_name'], false);
  assert.equal(stored.permissions['singleton.pan_number'], true);
});
