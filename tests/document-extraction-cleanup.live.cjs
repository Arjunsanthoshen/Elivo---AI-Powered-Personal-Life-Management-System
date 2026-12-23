// Invoked by the disposable-account extraction integration test.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { createClient } = require('@supabase/supabase-js');
const { url, key, email, password, owner, document, duplicate, artifact } = JSON.parse(fs.readFileSync(0, 'utf8'));
const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
function load(file, dependencies = {}) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('require', 'exports', code)(name => dependencies[name], exports);
  return exports;
}
const data = load('src/components/documents/data.ts', { '@/lib/date': load('src/lib/date.ts') });
const service = load('src/components/documents/service.ts', { '@/lib/supabase': { supabase: client }, './data': data });
const { createRecoveryJournal } = load('src/components/documents/recovery.ts');
const values = new Map();
const store = { getItem: async key => values.get(key) ?? null, setItem: async (key, value) => values.set(key, value) };
const checked = result => { if (result.error) throw result.error; return result.data; };
async function run() {
  const session = checked(await client.auth.signInWithPassword({ email, password }));
  assert.equal(session.user.id, owner);
  const bucket = client.storage.from('documents');
  assert.ok(checked(await bucket.download(artifact)));
  const journal = createRecoveryJournal(store, owner, (path, id) => service.removeUnreferencedObject(owner, path, id));
  await journal.registerDeletion(document.storage_path, document.id);
  await service.deleteDocumentRow(owner, document.id, document.storage_path);
  await journal.complete(document.storage_path, document.id);
  // Simulate restarting the app before completing cleanup.
  assert.equal(await createRecoveryJournal(store, owner, (path, id) => service.removeUnreferencedObject(owner, path, id)).recover(), true);
  assert.equal(await service.getDocument(owner, document.id), null);
  assert.equal((await bucket.exists(artifact)).data, false);
  assert.equal((await bucket.exists(document.storage_path)).data, true);
  await journal.registerDeletion(document.storage_path, duplicate.id);
  await service.deleteDocumentRow(owner, duplicate.id, document.storage_path);
  await journal.complete(document.storage_path, duplicate.id);
  assert.equal(await journal.recover(), true);
  assert.equal((await bucket.exists(document.storage_path)).data, false);
  console.log('PASS actual Vault recovery removes JSON, respects shared source, then removes final source');
}
run().catch(error => { console.error('FAIL Vault recovery', error.code || error.status || error.name); process.exitCode = 1; });
