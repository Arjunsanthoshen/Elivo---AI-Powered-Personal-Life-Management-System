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
const data = load('src/components/documents/data.ts');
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
  const storage = Object.fromEntries(['upload','remove','exists','createSignedUrl'].map(method => [method,async (...args) => {
    storageCalls.push({method,args});const responses=storageResults[method];assert.ok(responses?.length,`Unexpected storage ${method}`);return responses.shift();
  }]));
  const supabase = { auth:{getSession:async()=>({data:{session:{user:{id:signedIn}}}})}, storage:{from:bucket=>{assert.equal(bucket,'documents');return storage;}}, from:table=>{
    const call={table,steps:[]};calls.push(call);const builder={};
    for(const method of ['select','eq','neq','order','range','limit','in','maybeSingle','single','insert','update','delete']) builder[method]=(...args)=>{call.steps.push([method,...args]);return builder;};
    builder.then=(resolve,reject)=>{try{assert.ok(dbResults.length,`Unexpected ${table} query`);return Promise.resolve(dbResults.shift()).then(resolve,reject);}catch(error){return Promise.reject(error).then(resolve,reject);}};
    return builder;
  }};
  return { service:load('src/components/documents/service.ts',{'@/lib/supabase':{supabase},'./data':data}), calls,storageCalls };
}
function memoryStorage() { const values=new Map();return {getItem:async key=>values.get(key)??null,setItem:async(key,value)=>{values.set(key,value);}}; }

test('filter/sort uses real title, category, MIME, status and size',()=>{
  const files=[data.displayFile(row),data.displayFile({...row,id:'2',title:'Insurance Report',document_type:'Insurance',file_size_bytes:500,processing_status:'failed',uploaded_at:'2026-02-01T00:00:00Z'})];
  assert.deepEqual(data.filterFiles(files,'insurance','Finance','Newest first').map(f=>f.id),['2']);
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
  const {service,calls}=setup([ok(first),ok([row])]);assert.equal((await service.listDocuments(user)).length,501);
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
  const {service,calls}=setup([ok(null)],{upload:[{data:null,error:{name:'StorageUnknownError'}}]});await assert.rejects(()=>service.uploadDocument(user,id,draft,pdf),service.UnconfirmedDocumentOperation);assert.equal(calls.length,1);
});
test('definite metadata failure leaves recovery journal able to remove unreferenced file',async()=>{
  const {service,storageCalls}=setup([ok(null),fail(),ok(null),ok([])],{upload:[ok({})],remove:[ok([{name:'doc-id.pdf'}])],exists:[{data:false,error:{code:'NoSuchKey',status:404}}]});
  const journal=createRecoveryJournal(memoryStorage(),user,p=>service.removeUnreferencedObject(user,p));await journal.register(object);
  await assert.rejects(()=>service.uploadDocument(user,id,draft,pdf),e=>e.code==='42501');await journal.complete(object);assert.equal(await journal.recover(),true);
  assert.deepEqual(storageCalls.map(c=>c.method),['upload','remove','exists']);
});
test('ambiguous insert which actually committed returns the stored row and protects referenced bytes',async()=>{
  const {service,storageCalls}=setup([ok(null),fail('',0),ok(row),ok([{id}])],{upload:[ok({})]});
  assert.equal((await service.uploadDocument(user,id,draft,pdf)).id,id);await service.removeUnreferencedObject(user,object);assert.deepEqual(storageCalls.map(c=>c.method),['upload']);
});
test('failed deletion leaves the existing file untouched',async()=>{
  const {service,storageCalls}=setup([ok(row),fail(),ok([{id}])]);const journal=createRecoveryJournal(memoryStorage(),user,p=>service.removeUnreferencedObject(user,p));
  await journal.register(object);await assert.rejects(()=>service.deleteDocumentRow(user,id,object),e=>e.code==='42501');await journal.complete(object);assert.equal(await journal.recover(),true);assert.deepEqual(storageCalls,[]);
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
  const journal=createRecoveryJournal(store,user,remove);await journal.register(object);await journal.complete(object);assert.equal(await journal.recover(),false);
  assert.equal(await createRecoveryJournal(store,user,remove).recover(),true);assert.equal(attempts,2);
});
test('interrupted operations are delayed and account-scoped; another account cannot run cleanup',async()=>{
  const store=memoryStorage();let now=0;const removed=[];const remove=async p=>{removed.push(p);};
  const a=createRecoveryJournal(store,user,remove,()=>now);const b=createRecoveryJournal(store,'owner-b',remove,()=>now);
  await a.register(object);assert.equal(await a.recover(),false);assert.equal(await b.recover(),true);assert.deepEqual(removed,[]);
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

test('Android download writes the actual document to the Save As URI and cleans temporary files', async () => {
  const operations = [];
  let canceled = false;
  let failWrite = false;
  const destination = 'content://documents/new-file';
  const temporary = 'file:///cache/elivo-test.pdf';
  class MockFile {
    constructor(...parts) { this.uri = parts.join('/'); }
    exists = true;
    static async downloadFileAsync(url, file) { operations.push(['fetch', url, file.uri]); }
    async bytes() { return new Uint8Array(pdf); }
    async write(bytes) {
      if (failWrite) throw new Error('Storage unavailable');
      operations.push(['write', this.uri, bytes]);
    }
    delete() { operations.push(['delete', this.uri]); }
  }
  const device = load('src/components/documents/device-files.ts', {
    'expo-document-picker': {}, 'expo-image-picker': {}, 'expo-file-system': { File: MockFile, Paths: { cache: 'file:///cache' } }, 'expo-file-system/legacy': {},
    'expo-crypto': { randomUUID: () => 'test' }, 'expo-sharing': {}, 'expo-web-browser': {},
    'expo-intent-launcher': { ResultCode: { Success: -1, Canceled: 0 }, startActivityAsync: async (action, params) => {
      operations.push(['picker', action, params]);
      return canceled ? { resultCode: 0 } : { resultCode: -1, data: destination };
    } },
    'react-native': { Platform: { OS: 'android' } }, './data': data,
  });
  assert.equal(await device.downloadDocumentFile(data.displayFile(row), 'signed'), true);
  assert.deepEqual(operations, [
    ['fetch', 'signed', temporary],
    ['picker', 'android.intent.action.CREATE_DOCUMENT', { category: 'android.intent.category.OPENABLE', type: 'application/pdf', extra: { 'android.intent.extra.TITLE': 'Test Title.pdf' }, flags: 3 }],
    ['write', destination, new Uint8Array(pdf)],
    ['delete', temporary],
  ]);
  operations.length = 0;
  canceled = true;
  assert.equal(await device.downloadDocumentFile(data.displayFile(row), 'signed'), false);
  assert.deepEqual(operations.map(operation => operation[0]), ['fetch', 'picker', 'delete']);
  operations.length = 0;
  canceled = false;
  failWrite = true;
  await assert.rejects(() => device.downloadDocumentFile(data.displayFile(row), 'signed'), /Storage unavailable/);
  assert.deepEqual(operations.slice(-2), [['delete', destination], ['delete', temporary]]);
});

test('iOS download preserves existing files in the selected folder, and web opens the attachment URL', async () => {
  const operations = [];
  const destination = {
    async write(bytes) { operations.push(['write', bytes]); },
  };
  class MockFile {
    exists = true;
    static async downloadFileAsync() { operations.push(['fetch']); }
    async bytes() { return new Uint8Array(pdf); }
    delete() { operations.push(['delete-cache']); }
  }
  const dependencies = {
    'expo-document-picker': {}, 'expo-image-picker': {}, 'expo-file-system': {
      File: MockFile, Paths: { cache: 'cache' }, Directory: { pickDirectoryAsync: async () => ({
        list: () => [{ name: 'Test Title.pdf' }],
        createFile: (name, mime) => { operations.push(['create', name, mime]); return destination; },
      }) },
    },
    'expo-file-system/legacy': {}, 'expo-crypto': { randomUUID: () => 'test' }, 'expo-sharing': {}, 'expo-web-browser': {}, 'expo-intent-launcher': {}, './data': data,
    'react-native': { Platform: { OS: 'ios' }, Linking: { openURL: async url => { operations.push(['browser', url]); } } },
  };
  const device = load('src/components/documents/device-files.ts', dependencies);
  assert.equal(await device.downloadDocumentFile(data.displayFile(row), 'signed'), true);
  assert.deepEqual(operations, [['fetch'], ['create', 'Test Title (2).pdf', 'application/pdf'], ['write', new Uint8Array(pdf)], ['delete-cache']]);
  operations.length = 0;
  dependencies['react-native'].Platform.OS = 'web';
  assert.equal(await device.downloadDocumentFile(data.displayFile(row), 'attachment'), true);
  assert.deepEqual(operations, [['browser', 'attachment']]);
});
