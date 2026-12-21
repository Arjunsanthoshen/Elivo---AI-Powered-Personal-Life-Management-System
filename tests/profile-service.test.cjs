const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { createClient } = require('@supabase/supabase-js');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/components/profile/service.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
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
