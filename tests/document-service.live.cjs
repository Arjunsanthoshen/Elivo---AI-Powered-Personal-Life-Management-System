// Opt-in live integration run: node tests/document-service.live.cjs
// Uses the existing backend configuration for disposable-user setup/cleanup only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, randomBytes } = require('node:crypto');
const { createClient } = require('@supabase/supabase-js');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const env = Object.fromEntries(fs.readFileSync(path.join(root, 'backend/.env'), 'utf8').split(/\r?\n/).filter(line => /^[A-Z_]+=/.test(line)).map(line => {
  const split = line.indexOf('=');
  return [line.slice(0, split), line.slice(split + 1).trim().replace(/^(['"])(.*)\1$/, '$2')];
}));
const config = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, config);
const publicClient = () => createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, config);
function loadModule(file, client, dependencies = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('require', 'exports', code)(name => name === '@/lib/supabase' ? { supabase: client } : dependencies[name], exports);
  return exports;
}
const dateUtils = loadModule('src/lib/date.ts');
const model = loadModule('src/components/documents/data.ts', undefined, { '@/lib/date': dateUtils });
const service = client => loadModule('src/components/documents/service.ts', client, { './data': model });
const profile = client => loadModule('src/components/profile/service.ts', client, { '@/lib/date': dateUtils });
const checked = response => { if (response.error) throw response.error; return response.data; };
const accounts = []; const outcomes = []; const cleanup = [];
const journal = path.join(require('node:os').tmpdir(), `elivo-vault-live-${randomUUID()}.json`);
function remember() { fs.writeFileSync(journal, JSON.stringify(accounts.map(({id,paths}) => ({id,paths}))), {mode:0o600}); }
function reason(error) { return [error?.code, error?.status, error?.message].filter(Boolean).join(' | ').replaceAll(env.SUPABASE_SERVICE_ROLE_KEY, '[redacted]').replaceAll(env.SUPABASE_ANON_KEY, '[redacted]').replace(/https?:\/\/[^\s]+/g, '[url]'); }
async function test(label, fn) {
  try { const result = await fn(); outcomes.push(true); console.log('PASS',label,typeof result === 'string' ? result : ''); return true; }
  catch (error) { outcomes.push(false); console.log('FAIL',label,reason(error)); return false; }
}
async function create(label) {
  const email = `elivo-vault-live-${randomUUID()}@example.com`;
  const password = `Q7!a${randomBytes(20).toString('hex')}`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm:true, user_metadata:{full_name:`Disposable ${label}`} })).user;
  const account = {id:user.id,email,password,paths:[],client:publicClient()}; accounts.push(account); remember();
  account.user = checked(await account.client.auth.signInWithPassword({email,password})).user;
  assert.equal(account.user.id, account.id); account.service = service(account.client); return account;
}
function bytes(buffer) { return buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength); }
function pdfBytes() {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >>','<< /Length 0 >>\nstream\nendstream'];
  let text='%PDF-1.4\n'; const offsets=[0];
  objects.forEach((object,i)=>{offsets.push(Buffer.byteLength(text));text+=`${i+1} 0 obj\n${object}\nendobj\n`;});
  const xref=Buffer.byteLength(text); text+=`xref\n0 ${offsets.length}\n0000000000 65535 f \n`+offsets.slice(1).map(n=>`${String(n).padStart(10,'0')} 00000 n \n`).join('')+`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return bytes(Buffer.from(text));
}
const png=bytes(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X1x8AAAAASUVORK5CYII=','base64'));
const pdf=pdfBytes();
async function upload(account,draft,body,id=randomUUID()) {
  const object=account.service.objectPath(account.id,id,draft.mimeType,draft.category); account.paths.push(object);remember();
  return account.service.uploadDocument(account.id,id,draft,body);
}
function denied(response) {
  if(response.error) return `${response.status || ''} ${response.error.code || response.error.status || ''} ${response.error.message}`;
  assert.deepEqual(response.data,[],'Unexpected accessible or mutated rows');return '0 rows';
}
async function compareBytes(account,file,expected) {
  const signed=await account.service.signedDocumentUrl(account.id,file.id);
  const response=await fetch(signed); assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),Buffer.from(expected));
}
async function run() {
  try {
    const a=await create('A'), b=await create('B');
    await test('Both authenticated vaults initially empty',async()=>{assert.deepEqual(await a.service.listDocuments(a.id),[]);assert.deepEqual(await b.service.listDocuments(b.id),[]);});
    let pa,pb,health;
    const aOk=await test('A uploads genuine synthetic PDF with persisted metadata and uploaded status',async()=>{pa=await upload(a,{title:'A Certificate',category:'Education',mimeType:'application/pdf'},pdf);assert.equal(pa.processing_status,'uploaded');assert.equal(pa.file_size_bytes,pdf.byteLength);assert.equal(pa.storage_path.startsWith(`${a.id}/vault/`),true);});
    const bOk=await test('B uploads synthetic PNG with its own storage prefix',async()=>{pb=await upload(b,{title:'B Photo',category:'Personal',mimeType:'image/png'},png);assert.equal(pb.file_size_bytes,png.byteLength);assert.equal(pb.storage_path.startsWith(`${b.id}/vault/`),true);});
    if(!aOk||!bOk) throw new Error('Upload prerequisites failed');
    await test('A uploads Health document using backend-compatible path',async()=>{health=await upload(a,{title:'A Report',category:'Health',mimeType:'image/png'},png);assert.equal(health.storage_path.startsWith(`${a.id}/health/`),true);});
    await test('Signed PDF and image retrieval returns exact original bytes',async()=>{await compareBytes(a,pa,pdf);await compareBytes(b,pb,png);});
    await test('Storage-only upload can be restored by retrying identical bytes', async()=>{
      const orphanId=randomUUID(), orphanPath=a.service.objectPath(a.id,orphanId,'image/png','Personal');
      a.paths.push(orphanPath);remember();
      checked(await a.client.storage.from('documents').upload(orphanPath,png,{contentType:'image/png'}));
      assert.equal((await a.service.listDocuments(a.id)).some(d=>d.id===orphanId),false);
      const restored=await a.service.uploadDocument(a.id,orphanId,{title:'Recovered synthetic photo',mimeType:'image/png',category:'Personal'},png);
      assert.equal(restored.storage_path,orphanPath);await compareBytes(a,restored,png);
      assert.ok((await a.service.listDocuments(a.id)).some(d=>d.id===orphanId));
      await a.service.deleteDocumentRow(a.id,orphanId,orphanPath);await a.service.removeUnreferencedObject(a.id,orphanPath);
    });
    await test('Metadata-only PDF is hidden from the vault without deleting its row',async()=>{
      const mockId=randomUUID(),mockPath=a.service.objectPath(a.id,mockId,'application/pdf','Personal');
      checked(await a.client.from('documents').insert({id:mockId,owner_user_id:a.id,title:'Metadata-only synthetic test',document_type:'Personal',storage_path:mockPath,mime_type:'application/pdf',file_size_bytes:123,processing_status:'uploaded'}));
      assert.ok(await a.service.getDocument(a.id,mockId));
      assert.equal((await a.service.listDocuments(a.id)).some(d=>d.id===mockId),false);
      await a.service.deleteDocumentRow(a.id,mockId,mockPath);
    });
    await test('Retrying the same upload ID/path returns the original document without duplicate metadata',async()=>{assert.equal((await a.service.uploadDocument(a.id,pa.id,{title:pa.title,category:pa.category,mimeType:'application/pdf'},pdf)).id,pa.id);assert.equal((await a.service.listDocuments(a.id)).filter(f=>f.id===pa.id).length,1);});
    await test('Metadata editing and persistence; title/category and status search/filter/sort',async()=>{pa=await a.service.editDocument(a.id,pa.id,'Renamed Certificate','Insurance');const docs=await a.service.listDocuments(a.id);assert.equal(docs.find(f=>f.id===pa.id).name,'Renamed Certificate');assert.equal(model.filterFiles(docs,'certificate','Insurance','Title A–Z').length,1);assert.equal(model.filterFiles(docs,'uploaded','All','Largest first').length,docs.length);});
    await test('Health query excludes unrelated Vault PDF and includes Health upload',async()=>{const rows=checked(await a.client.from('documents').select('id').eq('owner_user_id',a.id).or(`storage_path.like.${a.id}/health/%,document_type.eq.Health`));assert.deepEqual(rows.map(row=>row.id),[health.id]);});
    await test('Account switch on same publishable-key client isolates metadata',async()=>{const client=publicClient(), s=service(client);checked(await client.auth.signInWithPassword({email:a.email,password:a.password}));assert.equal((await s.listDocuments(a.id)).length,2);checked(await client.auth.signOut({scope:'local'}));checked(await client.auth.signInWithPassword({email:b.email,password:b.password}));assert.equal((await s.listDocuments(b.id)).length,1);assert.deepEqual(await s.listDocuments(a.id),[]);checked(await client.auth.signOut({scope:'local'}));});
    await test('Family-linked Health upload is visible only in the selected owned family profile',async()=>{
      const member=checked(await a.client.from('family_profiles').insert({owner_user_id:a.id,full_name:'Disposable Family Member',relationship:'Family'}).select('id').single());
      const familyDoc=await upload(a,{title:'Family Health Report',category:'Health',mimeType:'image/png',familyProfileId:member.id},png);
      assert.equal(familyDoc.family_profile_id,member.id);
      const members=checked(await a.client.from('documents').select('id').eq('owner_user_id',a.id).eq('family_profile_id',member.id));assert.deepEqual(members,[{id:familyDoc.id}]);
      await assert.rejects(()=>upload(b,{title:'Foreign Family Report',category:'Health',mimeType:'image/png',familyProfileId:member.id},png));
    });
    await test('Document ownership cannot be transferred to another user',async()=>denied(await a.client.from('documents').update({owner_user_id:b.id}).eq('id',pa.id).select('id')));
    for(const [actor,owner,file] of [[a,b,pb],[b,a,pa]]){
      const direction=actor===a?'A→B':'B→A';
      await test(`${direction} metadata SELECT blocked`,async()=>denied(await actor.client.from('documents').select('id').eq('id',file.id)));
      await test(`${direction} metadata UPDATE blocked`,async()=>denied(await actor.client.from('documents').update({title:'Unauthorized test'}).eq('id',file.id).select('id')));
      await test(`${direction} metadata DELETE blocked`,async()=>denied(await actor.client.from('documents').delete().eq('id',file.id).select('id')));
      await test(`${direction} foreign-owner INSERT blocked`,async()=>{const res=await actor.client.from('documents').insert({id:randomUUID(),owner_user_id:owner.id,title:'Unauthorized test',document_type:'Personal',storage_path:file.storage_path,mime_type:file.mime_type}).select('id');return denied(res);});
      const storage=actor.client.storage.from('documents');
      await test(`${direction} other user's storage listing reveals no objects`,async()=>{const response=await storage.list(`${owner.id}/vault`);if(!response.error)assert.deepEqual(response.data,[]);});
      await test(`${direction} storage signing blocked`,async()=>{assert.ok((await storage.createSignedUrl(file.storage_path,60)).error);});
      await test(`${direction} authenticated object download blocked`,async()=>{assert.ok((await storage.download(file.storage_path)).error);});
      await test(`${direction} storage new object in foreign prefix blocked`,async()=>{const p=`${owner.id}/vault/${randomUUID()}.png`;owner.paths.push(p);remember();assert.ok((await storage.upload(p,png,{contentType:'image/png'})).error);});
      await test(`${direction} storage deletion cannot remove foreign object`,async()=>{const res=await storage.remove([file.storage_path]);if(!res.error) assert.deepEqual(res.data,[]);await compareBytes(owner,file,owner===a?pdf:png);});
    }
    await test('Anonymous DB and storage access denied',async()=>{const anon=publicClient();denied(await anon.from('documents').select('id').in('id',[pa.id,pb.id]));assert.ok((await anon.storage.from('documents').createSignedUrl(pa.storage_path,60)).error);assert.ok((await anon.storage.from('documents').download(pa.storage_path)).error);});
    let field;
    await test('Extracted information empty until an actual field exists; fixture seeded by owner',async()=>{assert.deepEqual(await a.service.listDocumentFields(a.id,pa.id),[]);field=checked(await a.client.from('document_fields').insert({owner_user_id:a.id,document_id:pa.id,field_name:'city',field_value:'Synthetic city',review_status:'pending'}).select('id').single());});
    await test('Review corrected value and verified decision persists; profile stays unchanged',async()=>{const p=profile(a.client);const before=await p.loadProfile(a.user);const saved=await a.service.saveDocumentField(a.id,pa.id,field.id,'Corrected city','verified');assert.equal(saved.field_value,'Synthetic city');assert.equal(saved.normalized_value,'Corrected city');assert.equal(saved.review_status,'verified');assert.deepEqual(await p.loadProfile(a.user),before);assert.ok((await p.loadSuggestions(a.id)).some(x=>x.id===field.id&&x.value==='Corrected city'));});
    await test('Cross-account extracted field read/update blocked',async()=>{denied(await b.client.from('document_fields').select('id').eq('id',field.id));denied(await b.client.from('document_fields').update({review_status:'dismissed'}).eq('id',field.id).select('id'));});
    await test('Rejected fields are persisted and removed from profile suggestions',async()=>{await a.service.saveDocumentField(a.id,pa.id,field.id,'Corrected city','dismissed');assert.equal((await a.service.listDocumentFields(a.id,pa.id))[0].review_status,'dismissed');assert.ok(!(await profile(a.client).loadSuggestions(a.id)).some(x=>x.id===field.id));});
    await test('Unreferenced uploaded object is removed by recovery service',async()=>{const p=`${a.id}/vault/${randomUUID()}.png`;a.paths.push(p);remember();checked(await a.client.storage.from('documents').upload(p,png,{contentType:'image/png'}));await a.service.removeUnreferencedObject(a.id,p);assert.ok((await a.client.storage.from('documents').createSignedUrl(p,60)).error);});
    await test('Recovery preserves file when valid metadata exists',async()=>{await a.service.removeUnreferencedObject(a.id,pa.storage_path);await compareBytes(a,pa,pdf);});
    await test('Deletion removes metadata, extracted fields and stored object',async()=>{await a.service.deleteDocumentRow(a.id,pa.id,pa.storage_path);await a.service.removeUnreferencedObject(a.id,pa.storage_path);assert.equal(await a.service.getDocument(a.id,pa.id),null);assert.deepEqual(checked(await a.client.from('document_fields').select('id').eq('document_id',pa.id)),[]);assert.ok((await a.client.storage.from('documents').createSignedUrl(pa.storage_path,60)).error);});
    await test('Deleting A has no effect on B file or metadata',async()=>{assert.equal((await b.service.getDocument(b.id,pb.id)).id,pb.id);await compareBytes(b,pb,png);});
    await test('Duplicate storage references prevent premature object deletion',async()=>{const duplicate=checked(await b.client.from('documents').insert({owner_user_id:b.id,title:'Duplicate reference',document_type:'Personal',storage_path:pb.storage_path,mime_type:pb.mime_type}).select('id').single());await b.service.deleteDocumentRow(b.id,pb.id,pb.storage_path);await b.service.removeUnreferencedObject(b.id,pb.storage_path);assert.ok(!(await b.client.storage.from('documents').createSignedUrl(pb.storage_path,60)).error);await b.service.deleteDocumentRow(b.id,duplicate.id,pb.storage_path);await b.service.removeUnreferencedObject(b.id,pb.storage_path);assert.ok((await b.client.storage.from('documents').createSignedUrl(pb.storage_path,60)).error);});
  } catch(error) { outcomes.push(false);console.log('FAIL setup/dependency',reason(error)); }
  finally {
    for(const account of accounts){
      try {
        if(account.paths.length) checked(await admin.storage.from('documents').remove([...new Set(account.paths)]));
        checked(await admin.from('documents').delete().eq('owner_user_id',account.id));
        checked(await admin.auth.admin.deleteUser(account.id));
        assert.equal((await admin.auth.admin.getUserById(account.id)).error?.status,404);
        for(const table of ['documents','document_fields','profile_items','document_chunks','health_measurements','reminders','family_profiles']) assert.deepEqual(checked(await admin.from(table).select('id').eq('owner_user_id',account.id)),[]);
        assert.deepEqual(checked(await admin.from('profiles').select('user_id').eq('user_id',account.id)),[]);
        for(const folder of ['vault','health']) assert.deepEqual(checked(await admin.storage.from('documents').list(`${account.id}/${folder}`)),[]);
        cleanup.push(true);console.log('CLEAN disposable user, database records and storage verified absent');
      } catch(error){cleanup.push(false);console.log('CLEANUP FAILED',reason(error));}
    }
    if(cleanup.every(Boolean)&&fs.existsSync(journal)) fs.unlinkSync(journal);
    console.log(`RESULTS ${outcomes.filter(Boolean).length}/${outcomes.length} passed; cleanup ${cleanup.filter(Boolean).length}/${cleanup.length}`);
    if(outcomes.some(v=>!v)||cleanup.some(v=>!v)) process.exitCode=1;
  }
}
run();
