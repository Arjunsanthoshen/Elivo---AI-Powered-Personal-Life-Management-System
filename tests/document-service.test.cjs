const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const exports = {};
  new Function('require', 'exports', outputText)(name => { assert.ok(name in dependencies, name); return dependencies[name]; }, exports);
  return exports;
}
const dateUtils = load('src/lib/date.ts');
const data = load('src/components/documents/data.ts', { '@/lib/date': dateUtils });
const { createRecoveryJournal } = load('src/components/documents/recovery.ts');
const user = 'owner-a';
const id = 'doc-id';
const pdf = new TextEncoder().encode('%PDF-1.4\n%%EOF').buffer;
const draft = {title:'Test Title',category:'Personal',mimeType:'application/pdf'};
const object = `${user}/vault/${id}.pdf`;
const row = {id,owner_user_id:user,family_profile_id:null,title:draft.title,document_type:draft.category,storage_path:object,mime_type:draft.mimeType,file_size_bytes:pdf.byteLength,processing_status:'uploaded',uploaded_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'};
const ok = data => ({data,error:null,status:200});
const fail = (code='42501',status=403) => ({data:null,error:{code,message:'Permission denied'},status});
function setup(dbResults=[],storageResults={},signedIn=user) {
  const calls=[], storageCalls=[];
  const storage = Object.fromEntries(['upload','remove','exists','createSignedUrl','list','download'].map(method => [method,async (...args) => {
    storageCalls.push({method,args});const responses=storageResults[method];assert.ok(responses?.length,`Unexpected storage ${method}`);return responses.shift();
  }]));
  const supabase = { auth:{getSession:async()=>({data:{session:{user:{id:signedIn}}}})}, storage:{from:bucket=>{assert.equal(bucket,'documents');return storage;}}, from:table=>{
    const call={table,steps:[]};calls.push(call);const builder={};
    for(const method of ['select','eq','is','neq','order','range','limit','in','maybeSingle','single','insert','update','delete']) builder[method]=(...args)=>{call.steps.push([method,...args]);return builder;};
    builder.then=(resolve,reject)=>{try{assert.ok(dbResults.length,`Unexpected ${table} query`);return Promise.resolve(dbResults.shift()).then(resolve,reject);}catch(error){return Promise.reject(error).then(resolve,reject);}};
    return builder;
  }};
  return { service:load('src/components/documents/service.ts',{'@/lib/supabase':{supabase},'./data':data}), calls,storageCalls };
}
function memoryStorage() { const values=new Map();return {getItem:async key=>values.get(key)??null,setItem:async(key,value)=>{values.set(key,value);}}; }

test('filter/sort uses real title, category, MIME, status and size',()=>{
  const files=[data.displayFile(row),data.displayFile({...row,id:'2',title:'Insurance Report',document_type:'Insurance',file_size_bytes:500,processing_status:'failed',uploaded_at:'2026-02-01T00:00:00Z'})];
  assert.deepEqual(data.filterFiles(files,'insurance','Finance','Newest first').map(f=>f.id),[]);
  assert.deepEqual(data.filterFiles(files,'failed','Insurance','Largest first').map(f=>f.id),['2']);
  assert.deepEqual(data.filterFiles(files,'','All','Oldest first').map(f=>f.id),[id,'2']);
  assert.deepEqual(data.filterFiles(files,'','All','Largest first').map(f=>f.id),['2',id]);
});
test('file validation checks MIME, size and actual file signature',()=>{
  assert.equal(data.supportedMime('photo.jpeg','application/octet-stream'),'image/jpeg');
  assert.equal(data.supportedMime('script.exe','application/x-msdownload'),undefined);
  assert.ok(data.validateFile('application/pdf',0));assert.ok(data.validateFile('application/pdf',data.MAX_FILE_BYTES+1));
  assert.ok(data.validateDocumentBytes('image/png',pdf));assert.equal(data.validateDocumentBytes('application/pdf',pdf),undefined);
});
test('empty user vault and paginated retrieval are owner scoped', async()=>{
  const first=Array.from({length:500},(_,i)=>({...row,id:String(i)}));
  const {service,calls,storageCalls}=setup([ok(first),ok([row])],{list:[ok([{id:'object-id',name:`${id}.pdf`,metadata:{size:pdf.byteLength}}])]});assert.equal((await service.listDocuments(user)).length,501);
  assert.equal(storageCalls.length,1);assert.equal(storageCalls[0].args[0],`${user}/vault`);
  for(const call of calls) assert.ok(call.steps.some(s=>s[0]==='eq'&&s[1]==='owner_user_id'&&s[2]===user));
  assert.deepEqual(calls[1].steps.find(s=>s[0]==='range'),['range',500,999]);
  assert.deepEqual(await setup([ok([])]).service.listDocuments(user),[]);
});
test('upload inserts real metadata only after private storage succeeds', async()=>{
  const {service,calls,storageCalls}=setup([ok(null),ok(row)],{upload:[ok({path:object})]});
  assert.equal((await service.uploadDocument(user,id,draft,pdf)).storage_path,object);
  assert.deepEqual(storageCalls[0].args,[object,pdf,{contentType:'application/pdf',upsert:false,cacheControl:'0'}]);
  const payload=calls[1].steps.find(s=>s[0]==='insert')[1];assert.equal(payload.owner_user_id,user);assert.equal(payload.processing_status,'uploaded');assert.equal(payload.file_size_bytes,pdf.byteLength);
});
test('repeat upload ID returns existing metadata and performs no upload',async()=>{
  const {service,storageCalls,calls}=setup([ok(row)]);assert.equal((await service.uploadDocument(user,id,draft,pdf)).id,id);assert.deepEqual(storageCalls,[]);assert.equal(calls.length,1);
});
test('storage failure does not insert metadata; uncertain network outcome is classified', async()=>{
  const {service,calls}=setup([ok(null)],{upload:[{data:null,error:{name:'StorageUnknownError'}}],download:[fail('Unavailable',503)]});await assert.rejects(()=>service.uploadDocument(user,id,draft,pdf),service.UnconfirmedDocumentOperation);assert.equal(calls.length,1);
});
test('failed metadata insert preserves uploaded bytes and retries the same object safely',async()=>{
  const {service,storageCalls}=setup([ok(null),fail(),ok(null),ok(null),ok(row)],{upload:[ok({}),{data:null,error:{name:'StorageApiError',code:'Duplicate',status:409}}],download:[ok(new Blob([pdf]))]});
  await assert.rejects(()=>service.uploadDocument(user,id,draft,pdf),e=>e.code==='42501');
  assert.equal((await service.uploadDocument(user,id,draft,pdf)).id,id);
  assert.deepEqual(storageCalls.map(c=>c.method),['upload','upload','download']);
});
test('retry rejects a different file at the same path without deleting or inserting anything',async()=>{
  const {service,calls,storageCalls}=setup([ok(null)],{upload:[{data:null,error:{code:'Duplicate',status:409}}],download:[ok(new Blob([new Uint8Array(pdf.byteLength)]))]});
  await assert.rejects(()=>service.uploadDocument(user,id,draft,pdf),service.UnconfirmedDocumentOperation);
  assert.equal(calls.length,1);
  assert.deepEqual(storageCalls.map(c=>c.method),['upload','download']);
});
test('vault hides metadata without an owned nonempty storage object and propagates listing failures',async()=>{
  const missing={...row,id:'missing',storage_path:`${user}/health/demo.pdf`};
  const zero={...row,id:'zero',storage_path:`${user}/vault/zero.jpg`};
  const wrongOwner={...row,id:'other',storage_path:'other-user/vault/real.pdf'};
  const traversal={...row,id:'traversal',storage_path:`${user}/../other-user/file.pdf`};
  const entries=Array.from({length:100},(_,index)=>({id:`file-${index}`,name:`extra-${index}.pdf`,metadata:{size:100}}));
  const {service,storageCalls}=setup([ok([row,missing,zero,wrongOwner,traversal])],{list:[ok(entries),ok([{id:'real',name:`${id}.pdf`,metadata:{size:pdf.byteLength}},{id:'zero',name:'zero.jpg',metadata:{size:0}}]),ok([])]});
  assert.deepEqual((await service.listDocuments(user)).map(d=>d.id),[id]);
  assert.deepEqual(storageCalls.map(c=>[c.args[0],c.args[1].offset]),[[`${user}/vault`,0],[`${user}/vault`,100],[`${user}/health`,0]]);
  await assert.rejects(()=>setup([ok([row])],{list:[fail('StorageUnavailable',503)]}).service.listDocuments(user),e=>e.code==='StorageUnavailable');
});
test('ambiguous legacy cleanup records are never allowed to delete uploaded bytes',async()=>{
  const store=memoryStorage(),removed=[];
  await store.setItem(`elivo.vault.cleanup.v1.${user}`,JSON.stringify([object,{path:`${user}/vault/another.pdf`,readyAfter:0}]));
  const journal=createRecoveryJournal(store,user,async path=>removed.push(path));
  assert.equal(await journal.recover(),true);assert.deepEqual(removed,[]);
});
test('ambiguous insert which actually committed returns the stored row and protects referenced bytes',async()=>{
  const {service,storageCalls}=setup([ok(null),fail('',0),ok(row),ok([{id}])],{upload:[ok({})]});
  assert.equal((await service.uploadDocument(user,id,draft,pdf)).id,id);await service.removeUnreferencedObject(user,object);assert.deepEqual(storageCalls.map(c=>c.method),['upload']);
});
test('failed deletion leaves the existing file untouched',async()=>{
  const {service,storageCalls}=setup([ok(row),fail(),ok([{id}])]);const journal=createRecoveryJournal(memoryStorage(),user,p=>service.removeUnreferencedObject(user,p));
  await journal.registerDeletion(object);await assert.rejects(()=>service.deleteDocumentRow(user,id,object),e=>e.code==='42501');await journal.complete(object);assert.equal(await journal.recover(),true);assert.deepEqual(storageCalls,[]);
});
test('processing document cannot be deleted; foreign storage paths cannot be signed or removed', async()=>{
  const {service,calls,storageCalls}=setup([ok({...row,processing_status:'processing'}),ok({...row,storage_path:'other/vault/file.pdf'})]);
  await assert.rejects(()=>service.deleteDocumentRow(user,id,object),/processing/);await assert.rejects(()=>service.signedDocumentUrl(user,id),/storage path/);await assert.rejects(()=>service.removeUnreferencedObject(user,'other/vault/file.pdf'),/storage path/);assert.equal(calls.length,2);assert.deepEqual(storageCalls,[]);
});
test('successful metadata deletion then missing-object cleanup is idempotent',async()=>{
  const {service,storageCalls,calls}=setup([ok(row),ok([{id}]),ok([])],{remove:[ok([])],exists:[{data:false,error:{code:'NoSuchKey'}}]});
  await service.deleteDocumentRow(user,id,object);await service.removeUnreferencedObject(user,object);assert.deepEqual(storageCalls.map(c=>c.method),['remove','exists']);assert.ok(calls[1].steps.some(s=>s[0]==='eq'&&s[1]==='owner_user_id'&&s[2]===user));
});
test('partial deletion cleanup failure is retained and retried across journal recreation',async()=>{
  const store=memoryStorage();let attempts=0;const remove=async()=>{if(++attempts===1)throw new Error('Network');};
  const journal=createRecoveryJournal(store,user,remove);await journal.registerDeletion(object);await journal.complete(object);assert.equal(await journal.recover(),false);
  assert.equal(await createRecoveryJournal(store,user,remove).recover(),true);assert.equal(attempts,2);
});
test('interrupted operations are delayed and account-scoped; another account cannot run cleanup',async()=>{
  const store=memoryStorage();let now=0;const removed=[];const remove=async p=>{removed.push(p);};
  const a=createRecoveryJournal(store,user,remove,()=>now);const b=createRecoveryJournal(store,'owner-b',remove,()=>now);
  await a.registerDeletion(object);assert.equal(await a.recover(),false);assert.equal(await b.recover(),true);assert.deepEqual(removed,[]);
  now=120001;assert.equal(await a.recover(),true);assert.deepEqual(removed,[object]);
  const {service,storageCalls}=setup([],{},'owner-b');await assert.rejects(()=>service.removeUnreferencedObject(user,object),/owning account/);assert.deepEqual(storageCalls,[]);
});
test('review writes normalized value and status scoped to document and owner; original value remains untouched',async()=>{
  const field={id:'field-id',document_id:id,field_name:'city',field_value:'Original',normalized_value:'Corrected',review_status:'verified'};
  const {service,calls}=setup([ok(field)]);assert.equal((await service.saveDocumentField(user,id,field.id,' Corrected ','verified')).normalized_value,'Corrected');
  assert.deepEqual(calls[0].steps.find(s=>s[0]==='update'),['update',{normalized_value:'Corrected',review_status:'verified'}]);
  assert.ok(calls[0].steps.some(s=>s[0]==='eq'&&s[1]==='document_id'&&s[2]===id));assert.ok(calls[0].steps.some(s=>s[0]==='eq'&&s[1]==='owner_user_id'&&s[2]===user));
  await assert.rejects(()=>service.saveDocumentField(user,id,field.id,'','verified'));
});

test('PDF MIME aliases and unreliable provider MIME metadata use the canonical PDF type', () => {
  for (const mime of [undefined, 'application/octet-stream', 'application/x-pdf', 'APPLICATION/PDF; charset=utf-8', 'application/download', 'text/plain']) {
    assert.equal(data.supportedMime('Report.PDF', mime), 'application/pdf');
  }
  assert.equal(data.supportedMime('report', 'application/x-pdf'), 'application/pdf');
  assert.equal(data.supportedMime('photo.jpg', 'image/jpeg'), 'image/jpeg');
  assert.ok(data.validateDocumentBytes(data.supportedMime('renamed.pdf','text/plain'), new TextEncoder().encode('plain text').buffer));
});

test('Android picker imports a 115 KB PDF into scoped cache and retains exact bytes for upload', async () => {
  const actual = new Uint8Array(115 * 1024);
  actual.set(new Uint8Array(pdf));
  const padded = new Uint8Array(actual.byteLength + 8);
  padded.set(actual, 4);
  const original = 'content://com.android.providers.downloads.documents/document/123';
  const scoped = 'file:///scoped-cache/elivo-import-test.pdf';
  const copies = [];
  let cached = false;
  class MockFile {
    constructor(...parts) { this.uri = parts.join('/'); }
    get size() { return cached && this.uri === scoped ? actual.byteLength : 0; }
    get exists() { return cached && this.uri === scoped; }
    async bytes() {
      assert.equal(this.uri, scoped);
      assert.ok(cached);
      return padded.subarray(4, 4 + actual.byteLength);
    }
    delete() { assert.equal(this.uri, scoped); cached = false; }
  }
  let pickerOptions;
  const device = load('src/components/documents/device-files.ts', {
    'expo-document-picker': { getDocumentAsync: async options => { pickerOptions = options; return { canceled: false, assets: [{ name: 'report.pdf', uri: original, mimeType: 'application/x-pdf', size: 0 }] }; } },
    'expo-image-picker': {}, 'expo-file-system': { File: MockFile, Paths: { cache: 'file:///scoped-cache' } },
    'expo-file-system/legacy': { copyAsync: async options => { copies.push(options); cached = true; } },
    'expo-crypto': { randomUUID: () => 'test' }, 'expo-sharing': {}, 'expo-intent-launcher': {}, 'expo-web-browser': {},
    'react-native': { Platform: { OS: 'android' } }, './data': data,
  });
  const picked = await device.pickFile('choose');
  assert.equal(picked.mimeType, 'application/pdf');
  assert.equal(picked.size, actual.byteLength);
  assert.ok(pickerOptions.type.includes('application/pdf'));
  assert.ok(pickerOptions.type.includes('application/octet-stream'));
  assert.equal(pickerOptions.copyToCacheDirectory, false);
  assert.deepEqual(copies, [{ from: original, to: scoped }]);
  assert.equal(cached, false);
  assert.deepEqual(await device.readPickedFile(picked), actual.buffer);
  assert.deepEqual(await device.readPickedFile(picked), actual.buffer);
});

test('native PDF picker enforces the real cached size limit even when provider metadata is smaller', async () => {
  class MockFile { constructor(...parts) { this.uri = parts.join('/'); } size = data.MAX_FILE_BYTES + 1; }
  const device = load('src/components/documents/device-files.ts', {
    'expo-document-picker': { getDocumentAsync: async () => ({ canceled: false, assets: [{ name: 'report.pdf', uri: 'file:///cache/report.pdf', mimeType: 'application/pdf', size: 23 }] }) },
    'expo-image-picker': {}, 'expo-file-system': { File: MockFile, Paths: { cache: 'file:///scoped-cache' } }, 'expo-file-system/legacy': { copyAsync: async () => {} }, 'expo-crypto': { randomUUID: () => 'test' }, 'expo-sharing': {}, 'expo-intent-launcher': {}, 'expo-web-browser': {},
    'react-native': { Platform: { OS: 'android' } }, './data': data,
  });
  await assert.rejects(() => device.pickFile('choose'), /10 MB/);
});

test('Android document import retries with the modern copy API and reports safe provider errors', async () => {
  const original = 'content://provider/123';
  const scoped = 'file:///scoped-cache/elivo-import-test.pdf';
  let copied = false;
  let denyCopy = false;
  class MockFile {
    constructor(...parts) { this.uri = parts.join('/'); }
    get size() { return copied && this.uri === scoped ? pdf.byteLength : 0; }
    get exists() { return copied && this.uri === scoped; }
    async copy(destination, options) {
      assert.equal(this.uri, original);
      assert.equal(destination.uri, scoped);
      assert.equal(options.overwrite, true);
      if (denyCopy) throw Object.assign(new Error('private path'), { code: 'ERR_FILE_PERMISSION' });
      copied = true;
    }
    async bytes() { return new Uint8Array(pdf); }
    delete() { copied = false; }
  }
  const device = load('src/components/documents/device-files.ts', {
    'expo-document-picker': { getDocumentAsync: async () => ({ canceled: false, assets: [{ name: 'report.pdf', uri: original, mimeType: 'application/pdf', size: pdf.byteLength }] }) },
    'expo-image-picker': {}, 'expo-file-system': { File: MockFile, Paths: { cache: 'file:///scoped-cache' } },
    'expo-file-system/legacy': { copyAsync: async () => { throw new Error('Legacy copy unavailable'); } },
    'expo-crypto': { randomUUID: () => 'test' }, 'expo-sharing': {}, 'expo-intent-launcher': {}, 'expo-web-browser': {},
    'react-native': { Platform: { OS: 'android' } }, './data': data,
  });
  assert.deepEqual(await device.readPickedFile(await device.pickFile('choose')), pdf);
  assert.equal(copied, false);
  denyCopy = true;
  await assert.rejects(() => device.pickFile('choose'), error => /ERR_FILE_PERMISSION/.test(error.message) && !error.message.includes('private path'));
});

test('storage failures display useful size, MIME and permission errors without exposing raw private details', () => {
  const { service } = setup();
  assert.match(service.uploadErrorMessage({ status: 413, code: 'EntityTooLarge' }), /limit/);
  assert.match(service.uploadErrorMessage({ status: 400, code: 'InvalidMimeType' }), /file type/);
  assert.match(service.uploadErrorMessage({ code: '42501' }), /permission/);
  assert.match(service.uploadErrorMessage(new service.UnconfirmedDocumentOperation()), /confirm/);
  assert.doesNotMatch(service.uploadErrorMessage({ name: 'StorageApiError', code: 'InvalidKey', message: 'private/path' }), /private\/path/);
});

test('download filename uses the sanitized title and correct file extension', async () => {
  assert.equal(data.documentDownloadName(data.displayFile({ ...row, title: 'Lab/Report' })), 'Lab-Report.pdf');
  assert.equal(data.documentDownloadName(data.displayFile({ ...row, title: 'Report.PDF' })), 'Report.PDF');
  assert.equal(data.documentDownloadName(data.displayFile({ ...row, title: 'Photo.jpeg', mime_type: 'image/jpeg' })), 'Photo.jpeg');
  const { service, storageCalls } = setup([ok(row)], { createSignedUrl: [ok({ signedUrl: 'signed' })] });
  assert.equal(await service.signedDocumentUrl(user, id, true), 'signed');
  assert.deepEqual(storageCalls[0].args, [object, 300, { download: 'Test Title.pdf' }]);
});

test('Android downloads use a granted folder instead of the redacted Intent result, and verify every byte', async () => {
  const operations = [];
  let canceled = false;
  let failWrite = false;
  let emptyWrite = false;
  let streamUnavailable = false;
  let payload = Buffer.from(pdf);
  let downloadSize = payload.length;
  const destination = 'content://documents/tree/picked/document/new-file';
  const temporary = 'file:///cache/elivo-test.pdf';
  const digest = bytes => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  class MockFile {
    constructor(...parts) { this.uri = parts.join('/'); }
    exists = true;
    saved = Buffer.alloc(0);
    static async downloadFileAsync(url, file) { operations.push(['fetch', url, file.uri]); }
    get size() { return this.uri === destination ? this.saved.length : downloadSize; }
    async base64() { return payload.toString('base64'); }
    async digest() { return digest(this.uri === destination ? this.saved : payload); }
    open(mode) {
      if (streamUnavailable && mode === 'wt') throw new Error('Provider handles unavailable');
      let offset = 0;
      return { readBytes: async count => { const bytes = payload.subarray(offset, offset + count); offset += bytes.length; return bytes; },
        writeBytes: async bytes => {
          if (failWrite) throw new Error('Storage unavailable');
          operations.push(['write', this.uri, bytes.length]);
          if (!emptyWrite) this.saved = Buffer.concat([this.saved, bytes]);
        }, close() {} };
    }
    async write(contents, options) {
      if (failWrite) throw new Error('Storage unavailable');
      operations.push(['fallback', this.uri, options]);
      if (!emptyWrite) this.saved = Buffer.from(contents, 'base64');
    }
    delete() { operations.push(['delete', this.uri]); }
  }
  let saved;
  const device = load('src/components/documents/device-files.ts', {
    'expo-document-picker': {}, 'expo-image-picker': {}, 'expo-file-system': {
      File: MockFile, FileMode: { ReadOnly: 'r', Truncate: 'wt' }, Paths: { cache: 'file:///cache' },
      Directory: { pickDirectoryAsync: async () => {
        operations.push(['folder']);
        if (canceled) throw Object.assign(new Error('Canceled'), { code: 'ERR_PICKER_CANCELLED' });
        return { list: () => [{ name: 'Test Title.pdf' }], createFile: (name, mime) => { operations.push(['create', name, mime]); return saved = new MockFile(destination); } };
      } },
    }, 'expo-file-system/legacy': {},
    'expo-crypto': { randomUUID: () => 'test' }, 'expo-sharing': {}, 'expo-web-browser': {},
    'expo-intent-launcher': { startActivityAsync: () => { throw new Error('Save As Intent must not be used'); } },
    'react-native': { Platform: { OS: 'android' } }, './data': data,
  });
  assert.equal(await device.downloadDocumentFile(data.displayFile(row), 'signed'), true);
  assert.deepEqual(saved.saved, payload);
  assert.deepEqual(operations, [
    ['fetch', 'signed', temporary], ['folder'], ['create', 'Test Title (2).pdf', 'application/pdf'],
    ['write', destination, payload.length], ['delete', temporary],
  ]);
  operations.length = 0;
  canceled = true;
  assert.equal(await device.downloadDocumentFile(data.displayFile(row), 'signed'), false);
  assert.deepEqual(operations.map(operation => operation[0]), ['fetch', 'folder', 'delete']);
  operations.length = 0;
  canceled = false;
  failWrite = true;
  await assert.rejects(() => device.downloadDocumentFile(data.displayFile(row), 'signed'), /Storage unavailable/);
  assert.deepEqual(operations.slice(-2), [['delete', destination], ['delete', temporary]]);
  operations.length = 0;
  failWrite = false; emptyWrite = true;
  await assert.rejects(() => device.downloadDocumentFile(data.displayFile(row), 'signed'), /incomplete/);
  assert.deepEqual(operations.slice(-2), [['delete', destination], ['delete', temporary]]);
  operations.length = 0;
  downloadSize = 0;
  await assert.rejects(() => device.downloadDocumentFile(data.displayFile(row), 'signed'), /empty or incomplete/);
  assert.deepEqual(operations.map(operation => operation[0]), ['fetch', 'delete']);

  // Large files are copied in bounded chunks and verified; providers without
  // random-access handles can also save the exact bytes via native base64 decoding.
  operations.length = 0;
  emptyWrite = false;
  payload = Buffer.alloc(Math.round(5.6 * 1024 * 1024), 0x7b);
  downloadSize = payload.length;
  const image = data.displayFile({ ...row, title: 'Large photo', mime_type: 'image/jpeg', file_size_bytes: payload.length });
  assert.equal(await device.downloadDocumentFile(image, 'signed'), true);
  assert.deepEqual(saved.saved, payload);
  assert.ok(operations.filter(operation => operation[0] === 'write').every(operation => operation[2] <= 256 * 1024));
  operations.length = 0;
  streamUnavailable = true;
  assert.equal(await device.downloadDocumentFile(image, 'signed'), true);
  assert.deepEqual(saved.saved, payload);
  assert.deepEqual(operations.map(operation => operation[0]), ['fetch', 'folder', 'create', 'fallback', 'delete']);
});

test('iOS download preserves existing files and web downloads verified bytes with the correct name', async (t) => {
  const operations = [];
  const encoded = Buffer.from(pdf).toString('base64');
  const destination = {
    async write(contents, options) { operations.push(['write', contents, options]); this.contents = contents; },
    async digest() { return this.contents; },
  };
  class MockFile {
    exists = true;
    static async downloadFileAsync() { operations.push(['fetch']); }
    size = pdf.byteLength;
    async base64() { return encoded; }
    async digest() { return encoded; }
    delete() { operations.push(['delete-cache']); }
  }
  const dependencies = {
    'expo-document-picker': {}, 'expo-image-picker': {}, 'expo-file-system': {
      File: MockFile, FileMode: { ReadOnly: 'r', Truncate: 'wt' }, Paths: { cache: 'cache' }, Directory: { pickDirectoryAsync: async () => ({
        list: () => [{ name: 'Test Title.pdf' }],
        createFile: (name, mime) => { operations.push(['create', name, mime]); return destination; },
      }) },
    },
    'expo-file-system/legacy': {}, 'expo-crypto': { randomUUID: () => 'test' }, 'expo-sharing': {}, 'expo-web-browser': {}, 'expo-intent-launcher': {}, './data': data,
    'react-native': { Platform: { OS: 'ios' }, Linking: { openURL: async url => { operations.push(['browser', url]); } } },
  };
  const device = load('src/components/documents/device-files.ts', dependencies);
  assert.equal(await device.downloadDocumentFile(data.displayFile(row), 'signed'), true);
  assert.deepEqual(operations, [['fetch'], ['create', 'Test Title (2).pdf', 'application/pdf'], ['write', encoded, { encoding: 'base64' }], ['delete-cache']]);
  operations.length = 0;
  dependencies['react-native'].Platform.OS = 'web';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'attachment'); assert.equal(options.cache, 'no-store');
    return new Response(pdf);
  });
  const createObjectURL = URL.createObjectURL;
  let savedBlob;
  t.mock.method(URL, 'createObjectURL', blob => { savedBlob = blob; return createObjectURL(blob); });
  const anchor = { click() { operations.push(['save', this.download]); }, remove() {} };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => anchor, body: { appendChild() {} } } });
  t.after(() => { delete globalThis.document; });
  assert.equal(await device.downloadDocumentFile(data.displayFile(row), 'attachment'), true);
  assert.deepEqual(operations, [['save', 'Test Title.pdf']]);
  assert.equal(Buffer.compare(Buffer.from(await savedBlob.arrayBuffer()), Buffer.from(pdf)), 0);
});

test('extraction cleanup removes only deleted ID JSON while retaining shared source', async () => {
  const docId = '00000000-0000-4000-8000-000000000001';
  const artifact = `${user}/.elivo-extraction/${docId}.json`;
  const {service,storageCalls} = setup([ok([{id:'another-reference'}]),ok(null)], {
    remove:[ok([])],exists:[{data:false,error:{code:'NoSuchKey'}}],
  });
  await service.removeUnreferencedObject(user,object,docId);
  assert.deepEqual(storageCalls.map(c=>c.args[0]),[[artifact],artifact]);
});

test('failed or ambiguous metadata deletion preserves extraction and source', async () => {
  const docId = '00000000-0000-4000-8000-000000000001';
  const {service,storageCalls} = setup([ok([{id:docId}]),ok({...row,id:docId})]);
  await service.removeUnreferencedObject(user,object,docId);
  assert.deepEqual(storageCalls,[]);
});

test('recovery journal retries JSON deletion and retains distinct IDs sharing one source', async () => {
  const a = '00000000-0000-4000-8000-000000000001', b = '00000000-0000-4000-8000-000000000002';
  const store=memoryStorage(), visited=[];
  let first=true;
  const remove=async(path,documentId)=>{
    visited.push([path,documentId]);
    if(documentId===a && first){first=false;throw new Error('Network');}
  };
  const journal=createRecoveryJournal(store,user,remove);
  await journal.registerDeletion(object,a);
  await journal.registerDeletion(object,b);
  await journal.complete(object,a);
  await journal.complete(object,b);
  assert.equal(await journal.recover(),false);
  assert.equal(await createRecoveryJournal(store,user,remove).recover(),true);
  assert.deepEqual(visited,[[object,a],[object,b],[object,a]]);
});

test('specific and historical document fields have readable labels and preserve stored type keys', () => {
  assert.equal(data.formatDocumentFieldLabel('driving_licence_number'), 'Driving Licence Number');
  assert.equal(data.formatDocumentFieldLabel('pan_number'), 'PAN Number');
  assert.equal(data.formatDocumentFieldLabel('supplier_gstin'), 'Supplier GSTIN');
  assert.equal(data.formatDocumentFieldLabel('lab_result:hba1c'), 'Lab Result · HbA1c');
  assert.equal(data.formatDocumentFieldLabel('document_number'), 'Document Number');
  assert.equal(data.formatDocumentFieldLabel('document_subtype'), 'Document Type');
  assert.equal(data.formatDocumentFieldValue('document_classification', 'identity_document'), 'Identity Document');
  assert.equal(data.formatDocumentFieldValue('document_subtype', 'driving_licence'), 'Driving Licence');
  assert.equal(data.formatDocumentFieldValue('document_subtype', 'pan_card'), 'PAN Card');
  assert.equal(data.formatDocumentFieldValue('document_classification', 'other'), 'Other Document');
  assert.equal(data.formatDocumentFieldValue('document_subtype', 'form_16'), 'Form 16');
  assert.equal(data.formatDocumentFieldValue('document_number', 'ABC_001'), 'ABC_001');
  const field = {field_name:'document_subtype',field_value:'driving_licence',normalized_value:'driving_licence'};
  assert.equal(data.documentReviewValue(field, 'Driving Licence'), 'driving_licence');
  assert.equal(data.documentReviewValue(field, 'Voter ID'), 'voter_id');
  assert.equal(data.documentReviewValue({...field, normalized_value:'Previously reviewed custom type'}, 'Previously reviewed custom type'), 'Previously reviewed custom type');
});

test('category-free uploads start pending in the Vault, including family documents', async () => {
  const pending = {...row, document_type:data.PENDING_CATEGORY};
  const {service,calls,storageCalls} = setup([ok(null),ok(pending)],{upload:[ok({path:object})]});
  const uploaded = await service.uploadDocument(user,id,{title:'No category',mimeType:'application/pdf'},pdf);
  assert.equal(uploaded.category,data.UNCATEGORISED);
  assert.equal(uploaded.document_type,data.PENDING_CATEGORY);
  assert.equal(calls[1].steps.find(step=>step[0]==='insert')[1].document_type,data.PENDING_CATEGORY);
  assert.equal(storageCalls[0].args[0],object);
  const family = setup([ok({id:'member'}),ok(null),ok({...pending,family_profile_id:'member'})],{upload:[ok({path:object})]});
  await family.service.uploadDocument(user,id,{title:'Family document',mimeType:'application/pdf',familyProfileId:'member'},pdf);
  assert.equal(family.calls[2].steps.find(step=>step[0]==='insert')[1].family_profile_id,'member');
});

test('filters and counts use exclusive categories and show pending and uncertain together', () => {
  const files = [data.PENDING_CATEGORY, 'Uncategorised', 'Personal', 'Education', 'Finance', 'Insurance', 'Health', 'Other'].map((document_type,index)=>data.displayFile({...row,id:String(index),document_type}));
  assert.deepEqual(data.categoryCounts(files),{All:8,Personal:1,Finance:1,Health:1,Insurance:1,Education:1,Other:1,Uncategorised:2});
  assert.deepEqual(data.filterFiles(files,'','Uncategorised','Newest first').map(f=>f.id),['0','1']);
  assert.deepEqual(data.filterFiles(files,'','Personal','Newest first').map(f=>f.id),['2']);
  assert.deepEqual(data.filterFiles(files,'','Finance','Newest first').map(f=>f.id),['4']);
  const updated = [data.applyAssignedCategory(files[0],'Education'), ...files.slice(1)];
  assert.equal(data.categoryCounts(updated).Uncategorised,1);
  assert.equal(data.categoryCounts(updated).Education,2);
  assert.equal(data.applyAssignedCategory(files[1],'Finance'),files[1]);
  assert.equal(data.applyAssignedCategory(files[2],'Finance'),files[2]);
  const legacyPath = data.displayFile({...row,document_type:'Finance',storage_path:`${user}/health/${id}.pdf`});
  assert.equal(data.groupFor(legacyPath),'Finance');
  const legacyHealth = data.displayFile({...row,document_type:'blood_test',storage_path:`${user}/health/legacy.pdf`});
  assert.equal(data.groupFor(legacyHealth),'Health');
});

test('manual category edits can leave a document uncategorised and title-only edits preserve assignment', async () => {
  const {service,calls} = setup([ok({...row,title:'Renamed',document_type:'Finance'}),ok({...row,document_type:'Uncategorised'})]);
  await service.editDocument(user,id,'Renamed');
  assert.deepEqual(calls[0].steps.find(step=>step[0]==='update'),['update',{title:'Renamed'}]);
  await service.editDocument(user,id,'Renamed',data.UNCATEGORISED);
  assert.deepEqual(calls[1].steps.find(step=>step[0]==='update'),['update',{title:'Renamed',document_type:data.UNCATEGORISED}]);
  assert.ok(calls.every(call=>call.steps.some(step=>step[0]==='eq'&&step[1]==='owner_user_id'&&step[2]===user)));
});
test('review shows the specific document type once and hides redundant internal classifications', () => {
  const field = (field_name, field_value, review_status='pending') => ({field_name,field_value,normalized_value:field_value,review_status});
  const primary = field('document_classification','driving_licence');
  const parent = field('document_parent_classification','identity_document');
  const subtype = field('document_subtype','driving_licence');
  const marker = field('document_analysis_version','1.2');
  const number = field('driving_licence_number','MH1220200012345');
  assert.deepEqual(data.documentFieldsForReview([number,subtype,marker,parent,primary]),[primary,number]);
  const reviewed = {...subtype,review_status:'verified'};
  assert.deepEqual(data.documentFieldsForReview([number,reviewed,marker,parent,primary]),[reviewed,number]);
  assert.deepEqual(data.documentFieldsForReview([number,subtype,marker,{...primary,field_value:'identity_document',normalized_value:'identity_document',review_status:'verified'},parent]).map(f=>f.field_name),['document_subtype','driving_licence_number']);
  assert.deepEqual(data.documentFieldsForReview([number,parent,marker]),[parent,number]);
});

test('internal review receipts stay outside document display, search, field reads and review writes', async () => {
  const receipt = {id:'internal',document_id:id,field_name:'document_review_receipt',field_value:'unique-private-receipt-token',normalized_value:null,review_status:'pending',confidence_score:null,page_number:null};
  const name = {id:'name',document_id:id,field_name:'full_name',field_value:'Fictional Person',normalized_value:'Fictional Person',review_status:'pending',confidence_score:.95,page_number:1};
  const classification = {...name,id:'type',field_name:'document_classification',field_value:'driving_licence',normalized_value:'driving_licence'};
  const baseline = [classification,name];
  assert.deepEqual(data.documentFieldsForReview([...baseline,receipt]),data.documentFieldsForReview(baseline));
  assert.equal(data.suggestDocumentTitle([...baseline,receipt]),data.suggestDocumentTitle(baseline));
  assert.deepEqual(data.filterFiles([{...data.displayFile(row),fields:[receipt]}],receipt.field_value,'All','Newest first'),[]);
  const reader = setup([ok(row),ok([name])]);
  assert.deepEqual(await reader.service.listDocumentFields(user,id),[name]);
  assert.ok(reader.calls.at(-1).steps.some(step=>step[0]==='neq'&&step[1]==='field_name'&&step[2]==='document_review_receipt'));
  const writer = setup([fail()]);
  await assert.rejects(writer.service.saveDocumentField(user,id,receipt.id,'forged','verified'));
  assert.ok(writer.calls[0].steps.some(step=>step[0]==='neq'&&step[1]==='field_name'&&step[2]==='document_review_receipt'));
});

test('hash reservation precedes storage and independent retries recover one owned object',async()=>{
 const fingerprint='a'.repeat(64);
 const first=setup([ok(row),ok(row)],{upload:[ok({})]});
 assert.equal((await first.service.uploadHashedDocument(user,id,draft,pdf,fingerprint)).id,id);
 assert.equal(first.calls[0].steps.find(s=>s[0]==='insert')[1].content_sha256,fingerprint);
 assert.deepEqual(first.storageCalls.map(c=>c.method),['upload']);
 const competing=setup([fail('23505',409),ok(row)],{exists:[ok(true)]});
 await assert.rejects(competing.service.uploadHashedDocument(user,'another',draft,pdf,fingerprint),competing.service.DuplicateDocumentError);
 assert.deepEqual(competing.storageCalls.map(c=>c.method),['exists']);
 assert.ok(competing.calls[1].steps.some(s=>s[0]==='is'&&s[1]==='family_profile_id'&&s[2]===null));
 const recovery=setup([ok(row)],{exists:[ok(false)],upload:[ok({})]});
 assert.equal((await recovery.service.uploadHashedDocument(user,'another',draft,pdf,fingerprint,data.displayFile(row))).id,id);
 assert.deepEqual(recovery.storageCalls.map(c=>c.method),['exists','upload']);
 const racing=setup([fail('23505',409),ok(row),ok(row)],{exists:[ok(false)],upload:[{data:null,error:{code:'Duplicate',status:409}}],download:[ok(new Blob([pdf]))]});
 await assert.rejects(racing.service.uploadHashedDocument(user,'another',draft,pdf,fingerprint),racing.service.DuplicateDocumentError);
 assert.deepEqual(racing.storageCalls.map(c=>c.method),['exists','upload','download']);
 const wrong=setup([],{});await assert.rejects(wrong.service.uploadHashedDocument(user,'another',draft,pdf,fingerprint,data.displayFile({...row,owner_user_id:'other'})),wrong.service.UnconfirmedDocumentOperation);
 assert.equal(wrong.storageCalls.length,0);
});

test('DOCUMENT_BUCKET defaults to documents and honours EXPO_PUBLIC_SUPABASE_DOCUMENTS_BUCKET', () => {
  const previous = process.env.EXPO_PUBLIC_SUPABASE_DOCUMENTS_BUCKET;
  try {
    delete process.env.EXPO_PUBLIC_SUPABASE_DOCUMENTS_BUCKET;
    const defaultService = load('src/components/documents/service.ts', {
      '@/lib/supabase': { supabase: { storage: { from: () => ({}) } } },
      './data': data,
    });
    assert.equal(defaultService.DOCUMENT_BUCKET, 'documents');

    process.env.EXPO_PUBLIC_SUPABASE_DOCUMENTS_BUCKET = ' custom-documents ';
    const customService = load('src/components/documents/service.ts', {
      '@/lib/supabase': { supabase: { storage: { from: () => ({}) } } },
      './data': data,
    });
    assert.equal(customService.DOCUMENT_BUCKET, 'custom-documents');
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_DOCUMENTS_BUCKET;
    else process.env.EXPO_PUBLIC_SUPABASE_DOCUMENTS_BUCKET = previous;
  }
});
