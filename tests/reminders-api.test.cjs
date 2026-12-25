const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const apiSource = fs.readFileSync(path.join(__dirname, '../src/components/reminders/api.ts'), 'utf8');
const { outputText } = ts.transpileModule(apiSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } });

function setup(responses, owner = 'owner-a') {
  const calls = [];
  let refreshes = 0;
  const exports = {};
  const supabase = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: owner }, access_token: 'tok-1' } } }),
      refreshSession: async () => {
        refreshes++;
        return { data: { session: { user: { id: owner }, access_token: 'tok-2' } } };
      },
    },
  };
  const fetch = async (url, request) => {
    calls.push({ url, request });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      json: async () => next.body,
    };
  };
  new Function('require', 'exports', 'fetch', outputText)(
    (name) => (name === '@/lib/api-url' ? { API_BASE_URL: 'http://local:8000' } : { supabase }),
    exports,
    fetch,
  );
  return { api: exports, calls, refreshes: () => refreshes };
}

test('listReminders hits /api/reminders with optional state filter and bearer token', async () => {
  const sample = [{ id: 'r1', title: 'Renew passport', due_date: '2026-12-31', reminder_at: null, description: null, status: 'active', family_profile_id: null, source_document_id: null, reminder_type: 'custom', state: 'upcoming' }];
  const { api, calls } = setup([{ status: 200, body: sample }, { status: 200, body: [] }]);
  assert.deepEqual(await api.listReminders('owner-a'), sample);
  assert.equal(calls[0].url, 'http://local:8000/api/reminders');
  assert.equal(calls[0].request.method, 'GET');
  assert.equal(calls[0].request.headers.Authorization, 'Bearer tok-1');
  await api.listReminders('owner-a', 'overdue');
  assert.equal(calls[1].url, 'http://local:8000/api/reminders?state=overdue');
});

test('createReminder sends POST body and maps 409 duplicate to exact message', async () => {
  const created = { id: 'r2', title: 'Pay rent', due_date: '2027-01-01', reminder_at: null, description: 'Monthly', status: 'active', family_profile_id: null, source_document_id: null, reminder_type: 'custom', state: 'upcoming' };
  const { api, calls } = setup([
    { status: 201, body: created },
    { status: 409, body: { detail: 'Reminder already exists.' } },
  ]);
  const input = { title: 'Pay rent', due_date: '2027-01-01', reminder_at: null, description: 'Monthly', family_profile_id: null, reminder_type: 'custom' };
  assert.deepEqual(await api.createReminder('owner-a', input), created);
  assert.equal(calls[0].request.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].request.body), input);

  await assert.rejects(
    api.createReminder('owner-a', input),
    (err) => err.status === 409 && err.message === 'Reminder already exists.',
  );
});

test('updateReminder sends PATCH and deleteReminder handles 204 No Content', async () => {
  const updated = { id: 'r2', title: 'Pay rent', due_date: '2027-01-01', reminder_at: null, description: null, status: 'completed', family_profile_id: null, source_document_id: null, reminder_type: 'custom', state: 'completed' };
  const { api, calls } = setup([
    { status: 200, body: updated },
    { status: 204 },
    { status: 404, body: { detail: 'Reminder not found.' } },
  ]);
  assert.equal((await api.updateReminder('owner-a', 'r2', { status: 'completed' })).status, 'completed');
  assert.equal(calls[0].url, 'http://local:8000/api/reminders/r2');
  assert.equal(calls[0].request.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0].request.body), { status: 'completed' });

  await api.deleteReminder('owner-a', 'r2');
  assert.equal(calls[1].request.method, 'DELETE');

  await assert.rejects(api.deleteReminder('owner-a', 'missing'), (err) => err.status === 404);
});

test('refuses mismatched owner, retries expired token once, and maps network errors', async () => {
  const wrongOwner = setup([], 'other-user');
  await assert.rejects(wrongOwner.api.listReminders('owner-a'), (err) => err.status === 401);
  assert.equal(wrongOwner.calls.length, 0);

  const expired = setup([{ status: 401, body: {} }, { status: 200, body: [] }]);
  await expired.api.listReminders('owner-a');
  assert.equal(expired.refreshes(), 1);
  assert.equal(expired.calls[1].request.headers.Authorization, 'Bearer tok-2');

  const offline = setup([new Error('offline')]);
  await assert.rejects(offline.api.listReminders('owner-a'), (err) => err.status === 0 && /reminders server/.test(err.message));
});
