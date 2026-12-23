const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { createClient } = require('@supabase/supabase-js');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/components/profile/service.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
const dateSource = fs.readFileSync(path.join(__dirname, '../src/lib/date.ts'), 'utf8');
const { outputText: dateOutputText } = ts.transpileModule(dateSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
const dateUtils = {};
new Function('exports', dateOutputText)(dateUtils);
const user = { id: 'owner-a', user_metadata: { full_name: 'Registration Name' } };
const row = { user_id: user.id, full_name: null, date_of_birth: null, phone: null, address_line: null, city: null, state: null, postal_code: null, country: null };

// The real Supabase query builder runs against a scripted HTTP transport.
// These tests never connect to a live database or exercise its RLS policies.
function setup(responses) {
  const calls = [];
  const client = createClient('https://example.supabase.co', 'sb_publishable_test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, options) => {
      calls.push({ url: new URL(url), method: options.method, body: options.body && JSON.parse(options.body), headers: new Headers(options.headers) });
      assert.ok(responses.length, 'Unexpected request');
      const { data, status = 200 } = responses.shift();
      return new Response(data === undefined ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
    } },
  });
  const exports = {};
  new Function('require', 'exports', outputText)((name) => {
    if (name === '@/lib/date') return dateUtils;
    assert.equal(name, '@/lib/supabase');
    return { supabase: client };
  }, exports);
  return { service: exports, calls };
}

test('existing profile is retrieved for its owner without overwriting registration name', async () => {
  const { service, calls } = setup([{ data: [{ ...row, full_name: 'Existing Name', city: 'Pune' }] }]);
  const profile = await service.loadProfile(user);
  assert.equal(profile.name, 'Existing Name');
  assert.equal(profile.city, 'Pune');
  assert.equal(profile.phone, '');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.searchParams.get('user_id'), 'eq.owner-a');
});

test('missing profile initializes registration name using conflict-safe insert', async () => {
  const { service, calls } = setup([{ data: [] }, { status: 201 }, { data: [{ ...row, full_name: 'Registration Name' }] }]);
  assert.equal((await service.loadProfile(user)).name, 'Registration Name');
  assert.deepEqual(calls[1].body, { user_id: user.id, full_name: 'Registration Name' });
  assert.match(calls[1].headers.get('prefer'), /resolution=ignore-duplicates/);
});

test('empty pre-created profile seeds name with a compare-and-set condition', async () => {
  const { service, calls } = setup([{ data: [row] }, { status: 204 }, { data: [{ ...row, full_name: 'Registration Name' }] }]);
  assert.equal((await service.loadProfile(user)).name, 'Registration Name');
  assert.equal(calls[1].url.searchParams.get('full_name'), 'is.null');
  assert.equal(calls[1].url.searchParams.get('user_id'), 'eq.owner-a');
});

test('empty profile without metadata stays empty and switching owners scopes new queries', async () => {
  const { service, calls } = setup([{ data: [row] }, { data: [{ ...row, user_id: 'owner-b', full_name: 'Other Name' }] }]);
  assert.equal((await service.loadProfile({ ...user, user_metadata: {} })).name, '');
  assert.equal((await service.loadProfile({ ...user, id: 'owner-b' })).name, 'Other Name');
  assert.equal(calls[1].url.searchParams.get('user_id'), 'eq.owner-b');
});

test('updates send only explicitly changed fields and clear optional fields with null', async () => {
  const { service, calls } = setup([{ data: { ...row, full_name: 'New Name', city: 'Mumbai' } }]);
  const profile = await service.updateProfile(user.id, { name: ' New Name ', phone: '', city: 'Mumbai' });
  assert.deepEqual(calls[0].body, { full_name: 'New Name', phone: null, city: 'Mumbai' });
  assert.equal(calls[0].url.searchParams.get('user_id'), 'eq.owner-a');
  assert.equal(profile.name, 'New Name');
});

test('database failures are propagated for UI error handling', async () => {
  const { service } = setup([{ status: 403, data: { code: '42501', message: 'RLS denied' } }]);
  await assert.rejects(service.loadProfile(user), (error) => error.code === '42501');
});

test('education reads and edits are restricted to the owner and education category', async () => {
  const entry = { id: 'item-id', label: 'Degree', value: 'BSc', organization: null, end_date: null };
  const { service, calls } = setup([{ data: [entry] }, { data: { ...entry, organization: 'University' } }]);
  assert.equal((await service.loadEducation(user.id)).length, 1);
  assert.equal((await service.saveEducation(user.id, { degree: 'BSc', institution: 'University', graduationDate: '' }, entry.id)).organization, 'University');
  for (const call of calls) {
    assert.equal(call.url.searchParams.get('owner_user_id'), 'eq.owner-a');
    assert.equal(call.url.searchParams.get('category'), 'eq.education');
  }
  assert.equal(calls[1].url.searchParams.get('id'), 'eq.item-id');
});

test('suggestions show actual pending own-document values only and never write automatically', async () => {
  const { service, calls } = setup([{ data: [
    { id: '1', document_id: 'self', field_name: 'city', field_value: ' Pune ', normalized_value: null },
    { id: '2', document_id: 'family', field_name: 'city', field_value: 'Other', normalized_value: null },
  ] }, { data: [{ id: 'self', title: 'Own document' }] }]);
  assert.deepEqual(await service.loadSuggestions(user.id), [{ id: '1', field: 'city', value: 'Pune', source: 'Own document' }]);
  assert.equal(calls[0].url.searchParams.get('review_status'), 'in.(pending,verified)');
  assert.equal(calls[1].url.searchParams.get('family_profile_id'), 'is.null');
  for (const call of calls) {
    assert.equal(call.method, 'GET');
    assert.equal(call.url.searchParams.get('owner_user_id'), 'eq.owner-a');
  }
});

test('local suggestions retain normalized values, page and confidence, and ambiguous dates await review', async () => {
  const { service } = setup([{ data: [
    { id: '1', document_id: 'self', field_name: 'phone', field_value: '+1 202 555 0101', normalized_value: '+12025550101', confidence_score: 0.96, page_number: 2 },
    { id: '2', document_id: 'self', field_name: 'date_of_birth', field_value: '01/02/2000', normalized_value: null, confidence_score: 0.81, page_number: 1 },
  ] }, { data: [{ id: 'self', title: 'Own document' }] }]);
  assert.deepEqual(await service.loadSuggestions(user.id), [{ id: '1', field: 'phone', value: '+12025550101', source: 'Own document', page: 2, confidence: 0.96 }]);
});

test('new education entries carry owner and category and optional fields are null', async () => {
  const entry = { id: 'new-id', label: 'Degree', value: 'BSc', organization: null, end_date: null };
  const { service, calls } = setup([{ data: entry }]);
  assert.deepEqual(await service.saveEducation(user.id, { degree: ' BSc ', institution: '', graduationDate: '' }), entry);
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body, {
    owner_user_id: user.id, category: 'education', label: 'Degree', value: 'BSc', organization: null, end_date: null,
  });
});

test('no pending detections yields an empty review without a document lookup', async () => {
  const { service, calls } = setup([{ data: [] }]);
  assert.deepEqual(await service.loadSuggestions(user.id), []);
  assert.equal(calls.length, 1);
});

test('specific identifier and subtype rows do not become personal profile suggestions', async () => {
  const { service, calls } = setup([{ data: [
    { id: 'name', document_id: 'identity', field_name: 'full_name', field_value: 'Fictional Person', normalized_value: 'Fictional Person', confidence_score: 0.96, page_number: 1 },
    { id: 'licence', document_id: 'identity', field_name: 'driving_licence_number', field_value: 'DL-TEST-1', normalized_value: 'DL-TEST-1', confidence_score: 0.96, page_number: 1 },
    { id: 'subtype', document_id: 'identity', field_name: 'document_subtype', field_value: 'driving_licence', normalized_value: 'driving_licence', confidence_score: 0.95, page_number: 1 },
    { id: 'old', document_id: 'identity', field_name: 'document_number', field_value: 'TEST-1', normalized_value: 'TEST-1', confidence_score: 0.95, page_number: 1 },
  ] }, { data: [{ id: 'identity', title: 'Sample identity' }] }]);
  assert.deepEqual(await service.loadSuggestions(user.id), [{ id: 'name', field: 'name', value: 'Fictional Person', source: 'Sample identity', page: 1, confidence: 0.96 }]);
  assert.match(calls[0].url.searchParams.get('field_name'), /full_name/);
  assert.doesNotMatch(calls[0].url.searchParams.get('field_name'), /document_subtype|driving_licence_number|document_number/);
});

test('predefined fields are excluded from Additional Information and validated cleanly', () => {
  const recSrc = fs.readFileSync(path.join(__dirname, '../src/components/profile/reconciliation.ts'), 'utf8');
  const recOut = ts.transpileModule(recSrc, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const rec = {};
  new Function('require', 'exports', recOut)((name) => {
    if (name === '@/lib/api-url') return { API_BASE_URL: 'https://api.example' };
    if (name === '@/lib/supabase') return { supabase: { auth: { getSession: async () => ({}) } } };
    throw new Error(name);
  }, rec);

  assert.equal(rec.isAdditionalInfoItem({ field_name: 'blood_group', historical: false }), false);
  assert.equal(rec.isAdditionalInfoItem({ field_name: 'gender', historical: false }), false);
  assert.equal(rec.isAdditionalInfoItem({ field_name: 'aadhaar_number', historical: false }), false);
  assert.equal(rec.isAdditionalInfoItem({ field_name: 'pan_number', historical: false }), false);
  assert.equal(rec.isAdditionalInfoItem({ field_name: 'full_name', historical: false }), false);
  assert.equal(rec.isAdditionalInfoItem({ field_name: 'degree', historical: false }), false);
  assert.equal(rec.isAdditionalInfoItem({ field_name: 'account_number', historical: true }), false);
  assert.equal(rec.isAdditionalInfoItem({ field_name: 'account_number', historical: false }), true);
  assert.equal(rec.isAdditionalInfoItem({ field_name: 'policy_number', historical: false }), true);

  const fieldsSrc = fs.readFileSync(path.join(__dirname, '../src/components/profile/fields.ts'), 'utf8');
  const fieldsOut = ts.transpileModule(fieldsSrc, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const fields = {};
  new Function('require', 'exports', fieldsOut)((name) => {
    if (name === '@/auth/validation') return { emailError: () => undefined };
    if (name === '@/lib/date') return dateUtils;
    throw new Error(name);
  }, fields);

  assert.equal(fields.validate('blood_group', 'O+'), undefined);
  assert.match(fields.validate('blood_group', 'Z+'), /blood group/i);
  assert.equal(fields.validate('gender', 'Female'), undefined);
  assert.match(fields.validate('gender', 'Unknown'), /Male, Female/i);
  assert.equal(fields.validate('pan_number', 'ABCDE1234F'), undefined);
  assert.match(fields.validate('pan_number', '12345'), /PAN/i);
  assert.equal(fields.validate('aadhaar_number', '2345 6789 0123'), undefined);
  assert.match(fields.validate('aadhaar_number', '1234'), /12-digit/i);
});

test('TrustedItems renders editable Additional Information and separate collapsed History without duplicates', () => {
  const recSrc = fs.readFileSync(path.join(__dirname, '../src/components/profile/reconciliation.ts'), 'utf8');
  const recOut = ts.transpileModule(recSrc, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const rec = {};
  new Function('require', 'exports', recOut)((name) => {
    if (name === '@/lib/api-url') return { API_BASE_URL: 'https://api.example' };
    if (name === '@/lib/supabase') return { supabase: { auth: { getSession: async () => ({}) } } };
    throw new Error(name);
  }, rec);

  const items = [
    { id: 'bg', field_name: 'blood_group', value: 'O+', context: null, historical: false },
    { id: 'acc', field_name: 'account_number', value: '000012345678', context: 'Example Bank', historical: false },
    { id: 'old', field_name: 'city', value: 'Pune', context: null, historical: true },
  ];
  const stateValues = [items, false, 0, false, null, '', '', false, undefined, null];
  let idx = 0;
  const src = fs.readFileSync(path.join(__dirname, '../src/components/profile/trusted-items.tsx'), 'utf8');
  const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const mod = {};
  new Function('require', 'exports', out)((name) => {
    if (name.startsWith('@/assets/')) return 1;
    if (name === 'react') return { useState: () => [stateValues[idx++], () => {}], useCallback: cb => cb };
    if (name === 'react/jsx-runtime') return require('react/jsx-runtime');
    if (name === 'expo-router') return { useFocusEffect: () => {} };
    if (name === 'react-native') return { Pressable: 'Pressable', View: 'View' };
    if (name === '@/auth/session') return { useSession: () => ({ session: { user: { id: 'owner-a' } } }) };
    if (name === '@/components/button') return { Button: 'Button' };
    if (name === '@/components/dashboard/controls') return { Dialog: 'Dialog', Glyph: 'Glyph' };
    if (name === '@/components/documents/data') return { formatDocumentFieldLabel: s => s, isDateDocumentField: () => false };
    if (name === '@/components/form-input') return { FormInput: 'FormInput' };
    if (name === '@/components/themed-text') return { ThemedText: 'ThemedText' };
    if (name === '@/constants/theme') return { Typography: { link: {} } };
    if (name === '@/hooks/use-card-style') return { useCardStyle: () => ({}) };
    if (name === '@/hooks/use-theme') return { useTheme: () => ({ divider: '#ccc', accent: '#076', textSecondary: '#666' }) };
    if (name === '@/lib/date') return dateUtils;
    if (name === './reconciliation') return rec;
    throw new Error(name);
  }, mod);

  const tree = mod.TrustedItems({});
  const text = [];
  const labels = [];
  const walk = (node) => {
    if (typeof node === 'string' || typeof node === 'number') { text.push(String(node)); return; }
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.props?.accessibilityLabel) labels.push(node.props.accessibilityLabel);
    if (node.props?.children !== undefined) walk(node.props.children);
  };
  walk(tree);
  const joined = text.join(' | ');
  assert.match(joined, /Additional Information/);
  assert.doesNotMatch(joined, /Accepted Document Information/);
  assert.doesNotMatch(joined, /O\+/);
  assert.match(joined, /000012345678/);
  assert.match(joined, /History \(\s*\|\s*1\s*\|\s*\)/);
  assert.doesNotMatch(joined, /Pune/);
  assert.ok(labels.includes('Edit account_number'));
  assert.ok(labels.includes('Remove account_number'));
});
