const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
class MockReconciliationError extends Error {
  constructor(status, message, fields = {}) { super(message); this.status = status; this.fields = fields; }
}

function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function('require', 'exports', outputText)((name) => {
    if (name.startsWith('@/assets/')) return 1;
    assert.ok(name in dependencies, `Missing mock dependency: ${name}`);
    return dependencies[name];
  }, exports);
  return exports;
}

const dateUtils = load('src/lib/date.ts');
const data = load('src/components/documents/data.ts', { '@/lib/date': dateUtils });
const remindersData = load('src/components/reminders/data.ts', { '@/lib/date': dateUtils });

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
    if (node.props.floatingAction) collectElements(node.props.floatingAction, out);
  }
  return out;
}

function collectText(node, out = []) {
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, out);
    return out;
  }
  if (node.props && node.props.children !== undefined) collectText(node.props.children, out);
  return out;
}

test('isFilenameLikeTitle distinguishes raw uploads from manual titles', () => {
  assert.equal(data.isFilenameLikeTitle('scan.pdf'), true);
  assert.equal(data.isFilenameLikeTitle('IMG_20261223_140213.jpg'), true);
  assert.equal(data.isFilenameLikeTitle('Screenshot_20261223.png'), true);
  assert.equal(data.isFilenameLikeTitle('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(data.isFilenameLikeTitle(''), true);
  assert.equal(data.isFilenameLikeTitle('Passport Copy'), false);
  assert.equal(data.isFilenameLikeTitle('Tax Invoice — Fictional Studio (03-11-2026)'), false);
});

test('suggestDocumentTitle builds readable titles from grounded fields and ignores dismissed or version rows', () => {
  const invoiceFields = [
    { id: '1', field_name: 'document_classification', field_value: 'tax_invoice', normalized_value: 'tax_invoice', review_status: 'pending', page_number: 1, confidence_score: 0.94 },
    { id: '2', field_name: 'document_parent_classification', field_value: 'invoice', normalized_value: 'invoice', review_status: 'pending', page_number: 1, confidence_score: 0.91 },
    { id: '3', field_name: 'vendor', field_value: 'Fictional Studio', normalized_value: 'Fictional Studio', review_status: 'pending', page_number: 1, confidence_score: 0.88 },
    { id: '4', field_name: 'invoice_date', field_value: '03/11/2026', normalized_value: '2026-11-03', review_status: 'pending', page_number: 1, confidence_score: 0.9 },
    { id: '5', field_name: 'document_analysis_version', field_value: '1.2', normalized_value: '1.2', review_status: 'pending', page_number: null, confidence_score: null },
  ];
  assert.equal(data.suggestDocumentTitle(invoiceFields), 'Tax Invoice — Fictional Studio (03-11-2026)');

  const idFields = [
    { id: '1', field_name: 'document_classification', field_value: 'aadhaar', normalized_value: 'aadhaar', review_status: 'pending', page_number: 1, confidence_score: 0.95 },
    { id: '2', field_name: 'full_name', field_value: 'Mira Vale', normalized_value: 'Mira Vale', review_status: 'dismissed', page_number: 1, confidence_score: 0.9 },
  ];
  assert.equal(data.suggestDocumentTitle(idFields), 'Aadhaar');

  const otherOnly = [
    { id: '1', field_name: 'document_classification', field_value: 'other', normalized_value: 'other', review_status: 'pending', page_number: 1, confidence_score: 0.4 },
  ];
  assert.equal(data.suggestDocumentTitle(otherOnly), null);
});

test('Upload screen removes pre-analysis filename editing and supports multi-file batch queueing', () => {
  const queued = [];
  const navigated = [];
  const picked = [
    { name: 'a.pdf', uri: 'file:///a.pdf', size: 100, mimeType: 'application/pdf' },
    { name: 'b.pdf', uri: 'file:///b.pdf', size: 200, mimeType: 'application/pdf' },
  ];
  const Upload = load('src/app/(app)/documents/upload.tsx', {
    react: { useState: initial => [Array.isArray(initial) ? picked : initial, () => {}], useRef: initial => ({ current: initial }), useEffect: () => {} },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': { router: { replace: r => navigated.push(['replace', r]), dismissTo: r => navigated.push(['dismissTo', r]) }, useLocalSearchParams: () => ({}) },
    'expo-crypto': { randomUUID: () => 'uuid-1' },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', View: 'View' },
    '@/components/button': { Button: 'Button' },
    '@/components/documents/data': data,
    '@/components/documents/device-files': { pickFiles: async () => ({ files: picked, errors: [] }), readPickedFile: async () => new ArrayBuffer(0), recoverImage: async () => null },
    '@/components/documents/ui': { DocumentScreen: 'DocumentScreen', FileRow: 'FileRow', Icon: 'Icon', icons: { cloud: 1 }, styles: { center: {}, label: {} } },
    '@/components/documents/vault': { useVault: () => ({ upload: async () => ({ id: 'doc-1' }), enqueueBatch: (...args) => queued.push(args), busy: false }) },
    '@/components/documents/service': { uploadErrorMessage: () => 'err' },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Spacing: { two: 8 }, Typography: { caption: {} } },
    '@/hooks/use-card-style': { useCardStyle: () => ({}) },
    '@/hooks/use-theme': { useTheme: () => ({ accent: '#0F766E', tile: '#eef' }) },
  }).default;

  const tree = Upload();
  const elements = collectElements(tree);
  assert.equal(elements.some(el => el.type === 'FormInput'), false, 'Upload must not include a filename/title input');
  const uploadBtn = elements.find(el => el.type === 'Button' && el.props?.label === 'Upload 2 Documents');
  assert.ok(uploadBtn, 'Batch button shows selected count');
  uploadBtn.props.onPress();
  assert.equal(queued.length, 1);
  assert.deepEqual(navigated, [['dismissTo', '/documents']]);
});

test('Vault renders single-row primary filters with filter sheet icon and highlights active hidden category', () => {
  const sampleFiles = [
    { id: '1', owner_user_id: 'u1', family_profile_id: null, title: 'ID', document_type: 'Personal', storage_path: 'u1/vault/1.pdf', mime_type: 'application/pdf', file_size_bytes: 100, processing_status: 'completed', uploaded_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', name: 'ID', category: 'Personal', size: '100 B' },
    { id: '2', owner_user_id: 'u1', family_profile_id: null, title: 'Policy', document_type: 'Insurance', storage_path: 'u1/vault/2.pdf', mime_type: 'application/pdf', file_size_bytes: 100, processing_status: 'completed', uploaded_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z', name: 'Policy', category: 'Insurance', size: '100 B' },
  ];

  let activeCategory = undefined;
  let queuedBatch = [];
  const navigated=[];
  const retried=[];
  const VaultList = load('src/app/(app)/documents/index.tsx', {
    react: { useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}], useCallback: cb => cb, useEffect: () => {}, useMemo: fn => fn(), useRef: initial => ({ current: initial }) },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': { router: { push: route => navigated.push(route) }, useFocusEffect: () => {}, useLocalSearchParams: () => ({ category: activeCategory }) },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Keyboard: { dismiss: () => {} }, Platform: { OS: 'android' }, Pressable: 'Pressable', View: 'View' },
    '@/auth/session': { useSession: () => ({ session: { user: { id: 'u1' } } }) },
    '@/components/button': { Button: 'Button' },
    '@/components/dashboard/controls': { Dialog: 'Dialog', Glyph: 'Glyph' },
    '@/components/empty-state': { EmptyState: 'EmptyState' },
    '@/components/documents/data': data,
    '@/components/documents/device-files': { shareDocumentFiles: async () => ({ shared: [], failed: [] }) },
    '@/components/documents/filter-sheet': { CategoryFilterSheet: 'CategoryFilterSheet' },
    '@/components/documents/processing': { searchDocuments: async () => [], vaultRowStatus: () => undefined },
    '@/components/documents/service': { signedDocumentUrl: async () => 'https://example.invalid/signed' },
    '@/components/documents/ui': { DocumentScreen: 'DocumentScreen', DocumentStatus: 'DocumentStatus', FileRow: 'FileRow', Icon: 'Icon', styles: { center: {}, row: {} } },
    '@/components/documents/vault': { useVault: () => ({ files: sampleFiles, loading: false, refreshing: false, processing: {}, batch: queuedBatch, checkProcessing: () => {}, refresh: () => {}, busy: false, remove: async () => true, cleanupPending: false, retryCleanup: () => {}, retryBatchItem: id => retried.push(id), dismissBatch: () => {}, dismissDuplicate: () => {} }) },
    '@/components/form-input': { FormInput: 'FormInput' },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Spacing: { two: 8 }, Typography: { caption: {}, compact: {}, heading: {} } },
    '@/hooks/use-card-style': { useCardStyle: () => ({}) },
    '@/hooks/use-theme': { useTheme: () => ({ button: '#0F766E', onButton: '#fff', divider: '#ccc', card: '#fff', icon: '#333', tile: '#eef', accent: '#0F766E' }) },
  }).default;

  const defaultTree = VaultList();
  const defaultElements = collectElements(defaultTree);
  const filterLabels = defaultElements
    .filter(el => el.type === 'Pressable' && el.props?.accessibilityLabel?.endsWith('documents'))
    .map(el => el.props.accessibilityLabel);
  assert.deepEqual(filterLabels, ['All, 2 documents', 'Personal, 1 documents', 'Finance, 0 documents']);
  const row = defaultElements.find(el => el.type === 'FileRow');
  row.props.onPress(); row.props.onReview();
  assert.deepEqual(navigated.map(route=>route.pathname), ['/documents/viewer','/documents/review']);
  assert.equal(navigated[1].params.id,row.props.file.id);
  const sheet = defaultElements.find(el => el.type === 'CategoryFilterSheet');
  assert.ok(sheet, 'CategoryFilterSheet must be mounted');
  assert.equal(sheet.props.counts.Insurance, 1);

  activeCategory = 'Insurance';
  const filteredTree = VaultList();
  const filteredElements = collectElements(filteredTree);
  const moreButton = filteredElements.find(el => el.type === 'Pressable' && el.props?.accessibilityLabel === 'More categories, Insurance selected');
  assert.ok(moreButton, 'Filter icon button must announce selected non-default category');
  assert.equal(moreButton.props.accessibilityState.selected, true);
  assert.ok(filteredElements.some(el => el.type === 'Pressable' && el.props?.accessibilityLabel === 'Clear Insurance filter'));
  const uploaded={id:'uploaded',documentId:'1',file:{name:'completed.pdf'},status:'uploaded'};
  const failed={id:'failed',file:{name:'failed.pdf'},status:'error',error:'Upload failed'};
  const duplicate={id:'duplicate',documentId:'2',file:{name:'duplicate.pdf'},status:'duplicate'};
  queuedBatch=[uploaded];
  let tree=VaultList();
  assert.doesNotMatch(textOf(tree),/document queued|Dismiss|completed.pdf/);
  queuedBatch=[uploaded,failed];
  tree=VaultList();assert.match(textOf(tree),/1 upload failed/);assert.doesNotMatch(textOf(tree),/completed.pdf/);
  press(tree,'Retry failed.pdf').props.onPress();assert.deepEqual(retried,['failed']);
  queuedBatch=[duplicate];
  tree=VaultList();assert.match(textOf(tree),/Already in Vault/);assert.doesNotMatch(textOf(tree),/Dismiss|document queued/);
  const duplicateAction=collectElements(tree).find(el=>el.type==='Pressable' && collectText(el).join(' ').includes('Open Existing Document'));
  duplicateAction.props.onPress();assert.equal(navigated.at(-1).params.id,'2');

});

function reviewHarness({file, fields, proposals = [], routineIds = [], processingState, activeTab = 'needs_review', showAll = false, reminderProposals = [], existingReminders = [], autoSkip, needsReview, focus = false, save = async () => ({saved:true})}) {
  const states = [{fields,suggestions:proposals,routine_fields:routineIds,snapshot:'a'.repeat(64),reminder_proposals:reminderProposals,needs_review:needsReview},activeTab,showAll,{},undefined,undefined,false,undefined,undefined,{},false,false];
  const refs = [];
  const navigation = [];
  let stateIndex=0, refIndex=0;
  const Review = load('src/app/(app)/documents/review.tsx', {
    react: {
      useState: () => {const i=stateIndex++;return [states[i],value=>{states[i]=typeof value==='function'?value(states[i]):value;}];},
      useRef: initial => {const i=refIndex++;if(!refs[i]) refs[i]={current:initial};return refs[i];},
      useCallback: cb => cb,
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': {router:{dismissTo:path=>navigation.push(path),replace:path=>navigation.push(path)},useFocusEffect:cb=>{if(focus)cb();},useLocalSearchParams:()=>({id:file.id,autoSkip})},
    'expo-crypto': {randomUUID:()=> 'request-id'},
    'react-native': {Keyboard:{dismiss:()=>{}},Pressable:'Pressable',View:'View'},
    '@/auth/session': {useSession:()=>({session:{user:{id:'u1'}}})},
    '@/components/button': {Button:'Button'},
    '@/components/dashboard/controls': {Glyph:'Glyph'},
    '@/components/documents/data':data,
    '@/components/documents/ui': {CategoryPicker:'CategoryPicker',DocumentScreen:'DocumentScreen',DocumentStatus:'DocumentStatus',icons:{check:1,edit:2},styles:{center:{},label:{}}},
    '@/components/documents/vault': {useVault:()=>({files:[file],refresh:async()=>{},processing:processingState?{[file.id]:processingState}:{},startProcessing:()=>{},checkProcessing:()=>{},version:1})},
    '@/components/documents/processing-card': {ProcessingCard:'ProcessingCard'},
    '@/components/documents/processing': {isProcessing:stage=>['extracting','analyzing','health_processing'].includes(stage)},
    '@/components/form-input': {FormInput:'FormInput'},
    '@/components/reminders/data': remindersData,
    '@/components/reminders/time-picker': {ReminderTimePicker:'ReminderTimePicker'},
    '@/components/profile/provider': {useProfile:()=>({reload:()=>{}})},
    '@/components/notifications/store': {useNotifications:()=>({markDocumentNotificationsRead:async()=>{}})},
    '@/components/reminders/store': {useReminders:()=>({items:existingReminders,refresh:async()=>{}})},
    '@/components/profile/reconciliation': {loadDocumentReconciliation:async()=>states[0],saveDocumentReview:save,ReconciliationError:MockReconciliationError},
    '@/components/themed-text': {ThemedText:'ThemedText'},
    '@/constants/theme': {Controls:{radius:14},Typography:{link:{}}},
    '@/hooks/use-card-style': {useCardStyle:()=>({})},
    '@/hooks/use-theme': {useTheme:()=>({success:'#0a0',error:'#c00',textSecondary:'#666',warning:'#a60',backgroundElement:'#eee',button:'#076',onButton:'#fff'})},
    '@/lib/date':dateUtils,
  }).default;
  return {render:()=>{stateIndex=0;refIndex=0;return Review();},navigation};
}
const reviewFile={id:'doc-1',owner_user_id:'u1',title:'scan_001.pdf',document_type:'Personal',category:'Personal',family_profile_id:null};
const reviewRow=(id,field_name,field_value,review_status='pending',normalized_value=field_value)=>({id,document_id:'doc-1',field_name,field_value,normalized_value,review_status,page_number:1,confidence_score:.9});
const reviewFields=[reviewRow('type','document_classification','driving_licence'),reviewRow('parent','document_parent_classification','identity_document'),reviewRow('name','full_name','Fictional Person','verified'),reviewRow('city','city','Mumbai'),reviewRow('date','date_of_birth','11/18/1990','pending',null),reviewRow('address','permanent_address','10 Fictional Road'),reviewRow('meta','page_count','1'),reviewRow('number','document_number','DOC123','verified')];
const reviewProposals=[{id:'name',state:'matching',current_value:'Fictional Person',value:'Fictional Person'},{id:'city',state:'conflict',current_value:'Pune',value:'Mumbai'},{id:'date',state:'needs_review',current_value:null,value:'11/18/1990'},{id:'address',state:'new',current_value:null,value:'10 Fictional Road'}];
const routineIds=['name','city','date','address','number'];
const elements=tree=>collectElements(tree);
const button=(tree,label)=>elements(tree).find(el=>el.type==='Button'&&el.props.label===label);
const input=(tree,label)=>elements(tree).find(el=>el.type==='FormInput'&&el.props.label===label);
const press=(tree,label)=>elements(tree).find(el=>el.type==='Pressable'&&el.props.accessibilityLabel===label);
const textOf=tree=>collectText(tree).join(' ');
const textPress=(tree,label)=>elements(tree).find(el=>el.type==='Pressable'&&textOf(el).includes(label));

test('processing-only review hides content and footer until completed',()=>{
 for(const processingState of [undefined,{stage:'uploaded'},{stage:'extracting',running:true},{stage:'text_ready'},{stage:'analyzing',running:true}]){
  const tree=reviewHarness({file:reviewFile,fields:[],processingState}).render();
  assert.ok(elements(tree).some(el=>el.type==='ProcessingCard'));
  assert.ok(!elements(tree).some(el=>el.type==='FormInput'||el.type==='CategoryPicker'));
  assert.equal(tree.props.footer,undefined);
 }
});

test('compact review retains title, type, category, editable saved fields and genuine matching tab',()=>{
 const h=reviewHarness({file:reviewFile,fields:reviewFields,proposals:reviewProposals,routineIds,processingState:{stage:'completed'}});
 let tree=h.render();const text=textOf(tree);
 assert.match(text,/Needs Review \(3\)/);assert.match(text,/Matched \(1\)/);assert.match(text,/Driving Licence/);
 assert.doesNotMatch(text,/Identity Document|Page Count|Confidence/);
 assert.equal(input(tree,'Document title').props.value,'scan_001.pdf');
 assert.equal(input(tree,'Permanent Address').props.value,'10 Fictional Road');
 assert.equal(input(tree,'Document Number'), undefined);
 assert.ok(button(tree,'Cancel')&&button(tree,'Save'));
 assert.ok(!elements(tree).some(el=>el.type==='Button'&&/Accept|Verify|Reject/.test(el.props.label)));
 assert.ok(elements(tree).some(el=>el.type==='CategoryPicker'&&el.props.value==='Personal'&&el.props.helperText==='Auto-detected'));
 assert.equal(elements(tree).some(el=>el.type==='ProcessingCard'),false);
 assert.equal(elements(tree).some(el=>el.type==='Button'&&/Reprocess/i.test(el.props.label??'')),false);
 elements(tree).find(el=>el.type==='CategoryPicker').props.change('Finance');tree=h.render();
 assert.ok(elements(tree).some(el=>el.type==='CategoryPicker'&&el.props.value==='Finance'&&el.props.helperText===undefined));
 button(tree,'Use suggested title').props.onPress();tree=h.render();assert.match(input(tree,'Document title').props.value,/Driving Licence/);
 textPress(tree,'Matched (1)').props.onPress();tree=h.render();assert.equal(input(tree,'Full Name').props.editable,true);
 textPress(tree,'Show All Extracted Details').props.onPress();tree=h.render();assert.ok(input(tree,'Page Count'));assert.equal(input(tree,'Document Number').props.editable,true);
});

test('removal and undo are local, all remaining fields save once, conflict resolution explicit, cancel does not save',async()=>{
 const calls=[];const options={file:reviewFile,fields:reviewFields,proposals:reviewProposals,routineIds,processingState:{stage:'completed'},save:async(...args)=>{calls.push(args);return {saved:true};}};
 const h=reviewHarness(options);let tree=h.render();
 press(tree,'Remove Permanent Address').props.onPress();tree=h.render();assert.ok(!input(tree,'Permanent Address'));
 press(tree,'Undo removal of Permanent Address').props.onPress();tree=h.render();assert.ok(input(tree,'Permanent Address'));assert.equal(calls.length,0);
 button(tree,'Save').props.onPress();tree=h.render();assert.equal(calls.length,0);assert.match(textOf(tree),/Resolve the highlighted fields/);
 textPress(tree,'Keep existing').props.onPress();tree=h.render();assert.ok(!input(tree,'City'));
 input(tree,'Date of Birth (DD-MM-YYYY)').props.onChangeText('18-11-1990');tree=h.render();
 input(tree,'Permanent Address').props.onChangeText('11 Fictional Road');tree=h.render();
 textPress(tree,'Matched (1)').props.onPress();tree=h.render();input(tree,'Full Name').props.onChangeText('Updated Person');tree=h.render();
 textPress(tree,'Use edited value').props.onPress();tree=h.render();
 assert.equal(calls.length,0);button(tree,'Save').props.onPress();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,1);const batch=calls[0][2];assert.equal(batch.changes.length,5);
 assert.deepEqual(batch.changes.find(x=>x.field_id==='city'),{field_id:'city',action:'remove'});
 assert.equal(batch.changes.find(x=>x.field_id==='address').value,'11 Fictional Road');
 assert.equal(batch.changes.find(x=>x.field_id==='name').replace,true);
 assert.equal(batch.changes.find(x=>x.field_id==='date').value,'1990-11-18');
 assert.deepEqual(h.navigation,['/documents']);
 const cancelled=reviewHarness(options);tree=cancelled.render();input(tree,'Permanent Address').props.onChangeText('Unsaved Road');tree=cancelled.render();press(tree,'Remove City').props.onPress();tree=cancelled.render();button(tree,'Cancel').props.onPress();
 assert.deepEqual(cancelled.navigation,['/documents']);assert.equal(calls.length,1);
});

test('duplicate reminder 409 is shown while keeping review open and editable',async()=>{
 const expiry=reviewRow('expiry','expiry_date','01-01-2038','pending','2038-01-01');
 const proposals=[{id:'expiry-reminder',title:'Licence Expiry',date:'2038-01-01',raw_date:'01-01-2038'}];
 const h=reviewHarness({file:reviewFile,fields:[expiry],routineIds:['expiry'],reminderProposals:proposals,processingState:{stage:'completed'},
   save:async()=>{throw new MockReconciliationError(409,'Reminder already exists.');}});
 let tree=h.render();
 button(tree,'Save').props.onPress();
 await new Promise(resolve=>setImmediate(resolve));
 tree=h.render();
 assert.match(textOf(tree),/Reminder already exists\./);
 assert.equal(input(tree,'Reminder title').props.editable,true);
 assert.equal(button(tree,'Save').props.disabled,false);
 assert.deepEqual(h.navigation,[]);
});

test('existing duplicate reminder shows inline under proposal without blocking Save',async()=>{
 const calls=[];
 const expiry=reviewRow('expiry','expiry_date','01-01-2038','pending','2038-01-01');
 const name=reviewRow('name','full_name','Fictional Person','pending');
 const proposals=[{id:'expiry-reminder',field_id:'expiry',title:'Licence Expiry',date:'2038-01-01',raw_date:'01-01-2038'}];
 const existingReminders=[{id:'rem-1',title:'  licence   expiry ',due:remindersData.dayNumberFromIso('2038-01-01'),familyProfileId:null}];
 const h=reviewHarness({
   file:reviewFile,
   fields:[name,expiry],
   proposals:[{id:'name',state:'new',current_value:null,value:'Fictional Person'}],
   routineIds:['name','expiry'],
   reminderProposals:proposals,
   existingReminders,
   processingState:{stage:'completed'},
   save:async(...args)=>{calls.push(args);return {saved:true};},
 });
 let tree=h.render();
 assert.match(textOf(tree),/Reminder already exists\./);
 assert.equal(button(tree,'Save').props.disabled,false);
 button(tree,'Save').props.onPress();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0][2].reminders,[{id:'expiry-reminder',action:'remove'}]);
 assert.deepEqual(calls[0][2].changes.find(x=>x.field_id==='name'),{field_id:'name',action:'accept',value:'Fictional Person',replace:false});
 assert.deepEqual(h.navigation,['/documents']);
});

test('CategoryPicker renders label and dropdown in one row with muted right-aligned helper caption below', () => {
  const { CategoryPicker } = load('src/components/documents/ui.tsx', {
    react: { useState: initial => [initial, () => {}] },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': { ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', View: 'View' },
    '@/components/button': { Button: 'Button' },
    '@/components/module-screen': { ModuleScreen: 'ModuleScreen', Icon: 'Icon', icons: {}, styles: { row: {}, label: {}, center: {} } },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Typography: { compact: { fontSize: 12 } } },
    '@/hooks/use-card-style': { useCardStyle: () => ({ borderRadius: 12 }) },
    '@/hooks/use-theme': { useTheme: () => ({ divider: '#ddd', textSecondary: '#666' }) },
    './data': data,
    './file-type': { fileType: () => ({ label: 'PDF' }) },
    './file-type-icon': { FileTypeIcon: 'FileTypeIcon' },
    './processing': { isProcessing: () => false, processingLabel: s => s, vaultRowStatus: () => undefined },
  });
  const autoTree = CategoryPicker({ value: 'Personal', change: () => {}, helperText: 'Auto-detected' });
  const [row, caption] = autoTree.props.children;
  assert.equal(row.props.style.flexDirection, 'row');
  assert.equal(row.props.style.alignItems, 'center');
  assert.equal(caption.type, 'ThemedText');
  assert.equal(caption.props.themeColor, 'textSecondary');
  assert.equal(caption.props.children, 'Auto-detected');
  assert.equal(caption.props.style[1].textAlign, 'right');

  const manualTree = CategoryPicker({ value: 'Finance', change: () => {} });
  assert.equal(manualTree.props.children[1], undefined);
});

test('vaultRowStatus hides repetitive completed/verified badges and shows only useful statuses', () => {
  const { vaultRowStatus } = load('src/components/documents/processing.ts', {
    '@/lib/api-url': { API_BASE_URL: 'https://api.example' },
    '@/lib/supabase': { supabase: { auth: { getSession: async () => ({}) } } },
  });
  assert.equal(vaultRowStatus('completed', { stage: 'completed', needsReview: false }), undefined);
  assert.equal(vaultRowStatus('completed', undefined), undefined);
  assert.equal(vaultRowStatus('completed', { stage: 'completed', needsReview: true }).label, 'Needs review');
  assert.equal(vaultRowStatus('uploaded', { stage: 'uploaded', queued: true }).label, 'Queued');
  assert.equal(vaultRowStatus('processing', { stage: 'analyzing', running: true }).label, 'Analysing…');
  assert.equal(vaultRowStatus('processing', { stage: 'extracting', running: true }).label, 'Extracting text…');
  assert.equal(vaultRowStatus('uploaded', undefined).label, 'Uploading…');
  assert.equal(vaultRowStatus('failed', undefined).label, 'Failed');
  assert.equal(vaultRowStatus('completed', { stage: 'analysis_failed' }).label, 'Failed');
  assert.equal(vaultRowStatus('completed', { stage: 'analysis_blocked' }).label, 'Needs attention');
});

test('detected reminder is editable and removable; saving uses one batch and cancel creates nothing',async()=>{
 const calls=[];
 const reminderProposals=[{id:'reminder-1',field_id:'expiry',title:'Licence expiry',date:'2035-01-01',raw_date:'01-01-2035'}];
 const expiryField={id:'expiry',field_name:'expiry_date',field_value:'01-01-2035',normalized_value:'2035-01-01',review_status:'pending',confidence_score:.9};
 const options={file:reviewFile,fields:[expiryField],routineIds:['expiry'],reminderProposals,processingState:{stage:'completed'},save:async(...args)=>{calls.push(args);return {saved:true};}};
 const h=reviewHarness(options);let tree=h.render();
 assert.match(textOf(tree),/Detected Reminder/);
 assert.match(textOf(tree),/Needs Review \(0\)/,'expiry date generating a reminder is not asked separately in Needs Review');
 assert.ok(!input(tree,'Expiry Date'),'expiry date stays hidden from Needs Review while preserved for save');
 input(tree,'Date (DD-MM-YYYY)').props.onChangeText('03-02-2035');tree=h.render();
 assert.equal(calls.length,0);
 press(tree,'Remove reminder Licence expiry').props.onPress();tree=h.render();
 assert.ok(!input(tree,'Date (DD-MM-YYYY)'));
 button(tree,'Save').props.onPress();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls[0][2].reminders,[{id:'reminder-1',action:'remove'}]);
 assert.deepEqual(calls[0][2].changes,[{field_id:'expiry',action:'accept',value:'2035-01-01',replace:false}],'expiry date is preserved internally on save');
 const accepted=reviewHarness(options);tree=accepted.render();
 input(tree,'Date (DD-MM-YYYY)').props.onChangeText('03-02-2035');tree=accepted.render();
 button(tree,'Save').props.onPress();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls[1][2].reminders,[{id:'reminder-1',action:'accept',date:'2035-02-03'}]);
 const canceled=reviewHarness(options);tree=canceled.render();button(tree,'Cancel').props.onPress();assert.equal(calls.length,2);
});

test('Needs Review tab has greater width prominence than Matched tab',()=>{
 const h=reviewHarness({file:reviewFile,fields:[],routineIds:[],processingState:{stage:'completed'}});
 const tree=h.render();
 const needsTab=textPress(tree,'Needs Review (0)');
 const matchedTab=textPress(tree,'Matched (0)');
 const flexOf=node=>[].concat(node.props.style).reduce((acc,item)=>item&&typeof item.flex==='number'?item.flex:acc,0);
 assert.ok(flexOf(needsTab)>flexOf(matchedTab));
});

test('only automatic review with a successful no-attention result opens viewer', async()=>{
 const options={file:reviewFile,fields:[],routineIds:[],processingState:{stage:'completed'},focus:true,needsReview:false};
 for(const [extra,expected] of [[{autoSkip:'1'},1],[{},0],[{autoSkip:'1',needsReview:true},0],[{autoSkip:'1',processingState:{stage:'completed',error:'failed'}},0]]){
   const h=reviewHarness({...options,...extra});h.render();await new Promise(resolve=>setImmediate(resolve));
   assert.equal(h.navigation.length,expected);
   if(expected)assert.equal(h.navigation[0].pathname,'/documents/viewer');
 }
});

test('single-upload duplicate offers Open Existing Document, and successful upload enables automatic review skipping',async()=>{
 const picked=[{name:'test.pdf',uri:'file:///test.pdf',size:100,mimeType:'application/pdf'}];
 for(const duplicate of [true,false]){
   const states=[picked,undefined,false,false,undefined,undefined],refs=[],navigation=[];
   let stateIndex=0,refIndex=0;
   class DuplicateDocumentError extends Error{constructor(){super('duplicate');this.file={id:'original'};}}
   const Upload=load('src/app/(app)/documents/upload.tsx',{
     react:{useState:()=>{const i=stateIndex++;return [states[i],v=>{states[i]=typeof v==='function'?v(states[i]):v;}];},useRef:initial=>{const i=refIndex++;return refs[i]??(refs[i]={current:initial});},useEffect:()=>{}},
     'react/jsx-runtime':require('react/jsx-runtime'),
     'expo-router':{router:{replace:r=>navigation.push(r)},useLocalSearchParams:()=>({})},
     'react-native':{ActivityIndicator:'ActivityIndicator',Pressable:'Pressable',View:'View'},
     '@/components/button':{Button:'Button'},
     '@/components/documents/data':data,
     '@/components/documents/device-files':{readPickedFile:async()=>new ArrayBuffer(100)},
     '@/components/documents/ui':{DocumentScreen:'DocumentScreen',FileRow:'FileRow',Icon:'Icon',icons:{cloud:1},styles:{center:{},label:{}}},
     '@/components/documents/vault':{useVault:()=>({upload:async()=>{if(duplicate)throw new DuplicateDocumentError();return {id:'new'};},busy:false})},
     '@/components/documents/service':{DuplicateDocumentError,uploadErrorMessage:()=> 'error'},
     '@/components/themed-text':{ThemedText:'ThemedText'},
     '@/constants/theme':{Spacing:{two:8},Typography:{caption:{}}},
     '@/hooks/use-card-style':{useCardStyle:()=>({})},
     '@/hooks/use-theme':{useTheme:()=>({accent:'#0a0',tile:'#eee'})},
   }).default;
   const render=()=>{stateIndex=0;refIndex=0;return Upload();};
   button(render(),'Upload').props.onPress();await new Promise(resolve=>setImmediate(resolve));
   if(duplicate){const tree=render();assert.match(textOf(tree),/already in your Vault/);button(tree,'Open Existing Document').props.onPress();assert.deepEqual(navigation,[{pathname:'/documents/viewer',params:{id:'original'}}]);}
   else assert.deepEqual(navigation,[{pathname:'/documents/review',params:{id:'new',autoSkip:'1'}}]);
 }
});

test('Needs Review is a separate card action below the viewer action',()=>{
 const calls=[];
 const {FileRow}=load('src/components/documents/ui.tsx',{
   react:{useState:initial=>[initial,()=>{}]},
   'react/jsx-runtime':require('react/jsx-runtime'),
   'react-native':{ActivityIndicator:'ActivityIndicator',Pressable:'Pressable',View:'View'},
   '@/components/button':{Button:'Button'},
   '@/components/module-screen':{ModuleScreen:'ModuleScreen',Icon:'Icon',icons:{},styles:{row:{},center:{}}},
   '@/components/themed-text':{ThemedText:'ThemedText'},
   '@/constants/theme':{Typography:{compact:{},link:{}}},
   '@/hooks/use-card-style':{useCardStyle:()=>({})},
   '@/hooks/use-theme':{useTheme:()=>({divider:'#ddd',textSecondary:'#666',warning:'#aa0',accent:'#0a0'})},
   './data':data,'./file-type':{fileType:()=>({label:'PDF'})},'./file-type-icon':{FileTypeIcon:'FileTypeIcon'},
   './processing':{vaultRowStatus:(_status,state)=>state?.needsReview?{label:'Needs review',tone:'warning'}:undefined},
 });
 const props={file:{name:'Ticket',category:'Other',size:'1 KB',mime_type:'application/pdf'},onPress:()=>calls.push('viewer'),onReview:()=>calls.push('review')};
 const tree=FileRow({...props,processingState:{stage:'completed',needsReview:true,expiryDate:'2000-01-01'}});
 assert.match(textOf(tree),/Expired on 01-01-2000/);
 assert.equal(tree.type,'View');
 const [main,review]=tree.props.children;
 assert.equal(main.type,'Pressable');assert.equal(review.type,'Pressable');
 assert.equal(review.props.accessibilityLabel,'Needs Review: Ticket');
 review.props.onPress();assert.deepEqual(calls,['review']);
 main.props.onPress();assert.deepEqual(calls,['review','viewer']);
 assert.equal(FileRow({...props,processingState:{stage:'completed',needsReview:false}}).type,'Pressable');
});

test('journey reminder clock time is validated and submitted with calendar date and local offset',async()=>{
 const calls=[];
 const h=reviewHarness({file:reviewFile,fields:[],routineIds:[],processingState:{stage:'completed'},
   reminderProposals:[{id:'journey',field_id:'date',title:'Bus journey',date:'2035-01-02',raw_date:'02-01-2035',time:'08:45',raw_time:'08:45'}],
   save:async(...args)=>{calls.push(args);return {saved:true};}});
 let tree=h.render();
 const picker=elements(tree).find(el=>el.type==='ReminderTimePicker');
 assert.ok(picker,'compact ReminderTimePicker replaces separate hour and minute inputs');
 assert.equal(picker.props.value,'08:45');
 assert.equal(picker.props.optional,false);
 picker.props.onChange('25:00');tree=h.render();
 button(tree,'Save').props.onPress();assert.equal(calls.length,0);
 tree=h.render();assert.match(textOf(tree),/Resolve the highlighted fields/);
 elements(tree).find(el=>el.type==='ReminderTimePicker').props.onChange('09:30');tree=h.render();
 button(tree,'Save').props.onPress();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,1);
 const reminder=calls[0][2].reminders[0];
 assert.equal(reminder.date,'2035-01-02');
 assert.match(reminder.scheduled_at,/^2035-01-02T09:30:00[+-]\d{2}:\d{2}$/);
});

test('reminder title and optional time are editable, and a past date is rejected before saving', async()=>{
 const calls=[];
 const h=reviewHarness({file:reviewFile,fields:[],routineIds:[],processingState:{stage:'completed'},
   reminderProposals:[{id:'event',field_id:'date',title:'Workshop Reminder',date:'2035-01-02',raw_date:'02-01-2035'}],
   save:async(...args)=>{calls.push(args);return {saved:true};}});
 let tree=h.render();
 assert.equal(input(tree,'Reminder title').props.value,'Workshop Reminder');
 const picker=elements(tree).find(el=>el.type==='ReminderTimePicker');
 assert.equal(picker.props.value,'');
 assert.equal(picker.props.optional,true);
 input(tree,'Reminder title').props.onChangeText('Edited Workshop');
 input(tree,'Date (DD-MM-YYYY)').props.onChangeText('01-01-2000');
 tree=h.render();button(tree,'Save').props.onPress();assert.equal(calls.length,0);
 tree=h.render();assert.match(textOf(tree),/future date and time/);
 input(tree,'Date (DD-MM-YYYY)').props.onChangeText('03-01-2035');
 elements(tree).find(el=>el.type==='ReminderTimePicker').props.onChange('09:30');
 tree=h.render();button(tree,'Save').props.onPress();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,1);
 assert.equal(calls[0][2].reminders[0].title,'Edited Workshop');
 assert.match(calls[0][2].reminders[0].scheduled_at,/^2035-01-03T09:30:00[+-]\d{2}:\d{2}$/);
});

test('review screen renders distinct Matched, New Information and Conflict status badges',()=>{
 const h=reviewHarness({file:reviewFile,fields:reviewFields,proposals:reviewProposals,routineIds,processingState:{stage:'completed'}});
 let tree=h.render();
 const text=textOf(tree);
 assert.match(text,/Conflict/);
 assert.match(text,/New Information/);
 assert.match(text,/Needs clarification/);
 textPress(tree,'Matched (1)').props.onPress();
 tree=h.render();
 assert.match(textOf(tree),/Matched/);
});

test('ReminderTimePicker displays 12-hour AM/PM clock, opens fixed-highlight wheel, and commits HH:mm time',()=>{
 const slots=[];
 let idx=0;
 const changes=[];
 const mod=load('src/components/reminders/time-picker.tsx',{
  react:{
    useState:initial=>{const i=idx++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
    useRef:initial=>{const i=idx++;if(!(i in slots))slots[i]={current:initial};return slots[i];},
    useEffect:()=>{},
  },
  'react/jsx-runtime':require('react/jsx-runtime'),
  'react-native':{Modal:'Modal',Pressable:'Pressable',ScrollView:'ScrollView',StyleSheet:{create:s=>s,absoluteFill:{},hairlineWidth:1},View:'View'},
  '@/components/button':{Button:'Button'},
  '@/components/dashboard/controls':{Glyph:'Glyph'},
  '@/components/themed-text':{ThemedText:'ThemedText'},
  '@/constants/theme':{Controls:{height:48,radius:14},Spacing:{two:8,three:16,four:24},Typography:{input:{},heading:{},wordmark:{},body:{},compact:{}}},
  '@/hooks/use-theme':{useTheme:()=>({accent:'#0d9488',input:'#fff',inputBorder:'#ccc',placeholder:'#666',text:'#111',textSecondary:'#666',scrim:'rgba(0,0,0,0.4)',card:'#fff',divider:'#ddd',shadow:'#000',tile:'#eef',backgroundElement:'#f5f5f5',button:'#0f766e',onButton:'#fff'})},
  './data': remindersData,
 });
 // 12-hour <-> 24-hour conversion edge cases including midnight and noon.
 assert.deepEqual(mod.to12Hour('00:15'),{hour:'12',minute:'15',period:'AM'});
 assert.deepEqual(mod.to12Hour('05:30'),{hour:'05',minute:'30',period:'AM'});
 assert.deepEqual(mod.to12Hour('12:00'),{hour:'12',minute:'00',period:'PM'});
 assert.deepEqual(mod.to12Hour('14:30'),{hour:'02',minute:'30',period:'PM'});
 assert.equal(mod.to24Hour('12','15','AM'),'00:15');
 assert.equal(mod.to24Hour('12','00','PM'),'12:00');
 assert.equal(mod.to24Hour('02','30','PM'),'14:30');
 assert.equal(mod.to24Hour('05','30','AM'),'05:30');
 assert.equal(mod.formatTime12Hour('08:45'),'8:45 AM');
 assert.equal(mod.formatTime12Hour('14:30'),'2:30 PM');
 assert.equal(mod.formatTime12Hour('00:00'),'12:00 AM');
 assert.equal(mod.formatTime12Hour('12:00'),'12:00 PM');
 // Continuous circular wheel wrap and recenter helpers for hour (12) and minute (60).
 assert.equal(mod.wrapWheelIndex(12,12),0);
 assert.equal(mod.wrapWheelIndex(-1,12),11);
 assert.equal(mod.wrapWheelIndex(60,60),0);
 assert.equal(mod.wrapWheelIndex(-1,60),59);
 assert.equal(mod.recenterWheelIndex(0,60),120);
 assert.equal(mod.recenterWheelIndex(120,60),120);
 assert.equal(mod.recenterWheelIndex(180,60),120);
 assert.equal(mod.recenterWheelIndex(119,60),179);
 assert.equal(mod.recenterWheelIndex(59,60),179);
 assert.equal(mod.recenterWheelIndex(24,12),24);
 assert.equal(mod.recenterWheelIndex(36,12),24);
 assert.equal(mod.recenterWheelIndex(23,12),35);

 const render=(props={value:'08:45',optional:true,onChange:v=>changes.push(v)})=>{idx=0;return mod.ReminderTimePicker(props);};
 const renderWithWheels=(props)=>{
   let tree=render(props);
   // Render function component WheelColumn children so their Pressable items can be inspected.
   const expand=node=>{
     if(!node||typeof node!=='object')return node;
     if(Array.isArray(node))return node.map(expand);
     if(typeof node.type==='function')return expand(node.type(node.props));
     if(node.props?.children)return {...node,props:{...node.props,children:expand(node.props.children)}};
     return node;
   };
   return expand(tree);
 };
 let tree=renderWithWheels();
 assert.ok(collectElements(tree).some(el=>el.type==='Glyph'&&el.props.ios==='clock'));
 assert.match(textOf(tree),/8:45 AM/);
 press(tree,'Reminder time: 8:45 AM').props.onPress();
 tree=renderWithWheels();
 // Ensure fixed selection highlight exists (pointerEvents="none") and wheels use 12-hour AM/PM.
 assert.ok(collectElements(tree).some(el=>el.props?.pointerEvents==='none'));
 press(tree,'Hour 02').props.onPress();
 tree=renderWithWheels();
 press(tree,'Minute 30').props.onPress();
 tree=renderWithWheels();
 press(tree,'Period PM').props.onPress();
 tree=renderWithWheels();
 button(tree,'Set Time').props.onPress();
 assert.deepEqual(changes,['14:30']);
});

test('reminder duplicate key normalizes title whitespace, case and family scope',()=>{
 const reminders=load('src/components/reminders/data.ts',{'@/lib/date':load('src/lib/date.ts')});
 assert.equal(reminders.normalizeReminderTitle('  Licence   Expiry '), 'licence expiry');
 assert.equal(
   reminders.reminderDuplicateKey('  Licence   Expiry ', 20000, null),
   reminders.reminderDuplicateKey('licence expiry', 20000, null),
 );
 assert.notEqual(
   reminders.reminderDuplicateKey('Licence Expiry', 20000, null),
   reminders.reminderDuplicateKey('Licence Expiry', 20000, 'fam-1'),
 );
 assert.notEqual(
   reminders.reminderDuplicateKey('Licence Expiry', 20000, null),
   reminders.reminderDuplicateKey('Licence Expiry', 20001, null),
 );
});

test('expiration label uses civil dates and only shows after the expiry day',()=>{
 assert.equal(data.expiredStatusLabel('2035-06-01','2035-06-02'),'Expired on 01-06-2035');
 assert.equal(data.expiredStatusLabel('2035-06-01','2035-06-01'),undefined);
 assert.equal(data.expiredStatusLabel('2035-06-01','2035-05-31'),undefined);
 assert.equal(data.expiredStatusLabel('invalid','2035-06-02'),undefined);
});

test('admit-card and travel titles use type, filename evidence, and reliable places',()=>{
 const field=(id,field_name,value)=>({id,field_name,field_value:value,normalized_value:value,review_status:'pending',confidence_score:.9});
 const generic=[field('class','document_classification','other'),field('name','full_name','Fictional Student')];
 assert.equal(data.suggestDocumentTitle(generic,'Entrance_AdmitCard2035.pdf'),'Admit Card');
 const admit=[field('class','document_classification','admit_card'),field('name','full_name','Fictional Student'),field('exam','exam_name','Fictional Entrance Test')];
 assert.equal(data.suggestDocumentTitle(admit,'file.pdf'),'Admit Card — Fictional Entrance Test');
 const bus=[field('class','document_classification','bus_ticket'),field('date','journey_date','2035-01-01'),field('booking','booking_reference','ABC12345'),field('point','boarding_point','Free travel is allowed only for eligible passengers')];
 assert.equal(data.suggestDocumentTitle(bus),'Bus Ticket');
 bus.push(field('destination','destination','Kannur'));
 assert.equal(data.suggestDocumentTitle(bus),'Bus Ticket — to Kannur');
 bus.push(field('origin','journey_origin','Kozhikode'));
 assert.equal(data.suggestDocumentTitle(bus),'Bus Ticket — Kozhikode to Kannur');
 assert.equal(data.suggestDocumentTitle([field('class','document_classification','passport'),field('name','full_name','Fictional Person')],'admit_card.pdf'),'Passport — Fictional Person');
});

 test('verified current-profile matches appear exclusively in Matched while saved document details remain editable',()=>{
 const fields=[reviewRow('match','full_name','Fictional Person','verified'),reviewRow('other','document_number','ABC123','verified')];
 const h=reviewHarness({file:reviewFile,fields,proposals:[{id:'match',state:'matching',current_value:'Fictional Person',value:'Fictional Person'}],
    routineIds:['match','other'],processingState:{stage:'completed'}});
 let tree=h.render();assert.match(textOf(tree),/Needs Review \(0\)/);assert.match(textOf(tree),/Matched \(1\)/);
 assert.ok(!input(tree,'Full Name'));assert.ok(!input(tree,'Document Number'));
 textPress(tree,'Matched (1)').props.onPress();tree=h.render();assert.equal(input(tree,'Full Name').props.value,'Fictional Person');
 textPress(tree,'Show All Extracted Details').props.onPress();tree=h.render();assert.ok(input(tree,'Document Number'));
 assert.equal(elements(tree).filter(el=>el.type==='FormInput'&&el.props.label==='Full Name').length,1);
});

test('Vault bulk selection supports long-press, Select All, Cancel, Share and Delete with partial failure handling', async () => {
  const sampleFiles = [
    { id: 'd1', owner_user_id: 'u1', family_profile_id: null, title: 'ID', document_type: 'Personal', storage_path: 'u1/vault/d1.pdf', mime_type: 'application/pdf', file_size_bytes: 100, processing_status: 'completed', uploaded_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', name: 'ID', category: 'Personal', size: '100 B' },
    { id: 'd2', owner_user_id: 'u1', family_profile_id: null, title: 'Receipt', document_type: 'Finance', storage_path: 'u1/vault/d2.pdf', mime_type: 'application/pdf', file_size_bytes: 100, processing_status: 'completed', uploaded_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z', name: 'Receipt', category: 'Finance', size: '100 B' },
    { id: 'd3', owner_user_id: 'u1', family_profile_id: null, title: 'Active Scan', document_type: 'Personal', storage_path: 'u1/vault/d3.pdf', mime_type: 'application/pdf', file_size_bytes: 100, processing_status: 'processing', uploaded_at: '2026-12-03T00:00:00Z', updated_at: '2026-12-03T00:00:00Z', name: 'Active Scan', category: 'Personal', size: '100 B' },
    { id: 'other', owner_user_id: 'u2', family_profile_id: null, title: 'Other Account', document_type: 'Personal', storage_path: 'u2/vault/other.pdf', mime_type: 'application/pdf', file_size_bytes: 100, processing_status: 'completed', uploaded_at: '2026-12-04T00:00:00Z', updated_at: '2026-12-04T00:00:00Z', name: 'Other Account', category: 'Personal', size: '100 B' },
  ];
  const slots = [];
  let slotIdx = 0;
  const deleted = [];
  const sharedBatches = [];
  const VaultList = load('src/app/(app)/documents/index.tsx', {
    react: {
      useState: initial => {
        const i = slotIdx++;
        if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
        return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
      },
      useRef: initial => {
        const i = slotIdx++;
        if (!(i in slots)) slots[i] = { current: initial };
        return slots[i];
      },
      useCallback: cb => cb,
      useEffect: () => {},
      useMemo: fn => fn(),
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': { router: { push: () => {} }, useFocusEffect: () => {}, useLocalSearchParams: () => ({}) },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Keyboard: { dismiss: () => {} }, Platform: { OS: 'android' }, Pressable: 'Pressable', View: 'View' },
    '@/auth/session': { useSession: () => ({ session: { user: { id: 'u1' } } }) },
    '@/components/button': { Button: 'Button' },
    '@/components/dashboard/controls': { Dialog: 'Dialog', Glyph: 'Glyph' },
    '@/components/empty-state': { EmptyState: 'EmptyState' },
    '@/components/documents/data': data,
    '@/components/documents/device-files': {
      shareDocumentFiles: async items => {
        sharedBatches.push(items.map(item => item.file.id));
        return { shared: [items[0].file.id], failed: items.slice(1).map(item => ({ id: item.file.id, name: item.file.name, reason: 'fail' })) };
      },
    },
    '@/components/documents/filter-sheet': { CategoryFilterSheet: 'CategoryFilterSheet' },
    '@/components/documents/processing': { searchDocuments: async () => [], vaultRowStatus: () => undefined },
    '@/components/documents/service': { signedDocumentUrl: async (uid, id) => `https://example.invalid/${uid}/${id}` },
    '@/components/documents/ui': { DocumentScreen: 'DocumentScreen', DocumentStatus: 'DocumentStatus', FileRow: 'FileRow', Icon: 'Icon', styles: { center: {}, row: {} } },
    '@/components/documents/vault': {
      useVault: () => ({
        files: sampleFiles, loading: false, refreshing: false, processing: {}, batch: [],
        checkProcessing: () => {}, refresh: () => {}, busy: false, cleanupPending: false,
        remove: async file => {
          if (file.id === 'd2') throw new Error('Delete failed');
          deleted.push(file.id);
          return true;
        },
        retryCleanup: () => {}, retryBatchItem: () => {}, dismissBatch: () => {}, dismissDuplicate: () => {},
      }),
    },
    '@/components/form-input': { FormInput: 'FormInput' },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Spacing: { two: 8 }, Typography: { caption: {}, heading: {}, compact: {} } },
    '@/hooks/use-card-style': { useCardStyle: () => ({}) },
    '@/hooks/use-theme': { useTheme: () => ({ accent: '#0F766E', button: '#0F766E', onButton: '#fff', error: '#dc2626', divider: '#ddd', card: '#fff', tile: '#eef', icon: '#333', textSecondary: '#666' }) },
  }).default;

  const render = () => { slotIdx = 0; return VaultList(); };
  let tree = render();
  const rows = node => collectElements(node).filter(el => el.type === 'FileRow');
  // Long-press enters multi-selection mode with that document pre-selected.
  rows(tree).find(row => row.props.file.id === 'd1').props.onLongPress();
  tree = render();
  assert.match(textOf(tree), /1\s+selected/);
  // Select All selects visible rows; cross-account doc is ignored by actions.
  press(tree, 'Select All').props.onPress();
  tree = render();
  assert.match(textOf(tree), /3\s+selected/, 'only authenticated owner documents count as selected');

  // Bulk share reports partial failure gracefully.
  button(tree.props.footer, 'Share').props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  tree = render();
  assert.deepEqual(sharedBatches[0].sort(), ['d1', 'd2', 'd3']);
  assert.match(textOf(tree), /Shared\s+1\s+document\.\s+2\s+could not be shared\./);

  // Confirm bulk deletion skips processing doc (d3), records failure (d2), deletes d1, keeps failed/skipped selected.
  press(tree.props.footer, 'Delete 3 selected documents').props.onPress();
  tree = render();
  const dialog = collectElements(tree).find(el => el.type === 'Dialog');
  assert.ok(dialog);
  assert.match(textOf(dialog), /Accepted profile information and linked reminders are preserved/);
  assert.match(textOf(dialog), /Documents still processing will be skipped/);
  button(dialog, 'Confirm Deletion').props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  tree = render();
  assert.deepEqual(deleted, ['d1']);
  assert.match(textOf(tree), /Deleted\s+1\s+document\.\s+2\s+could not be deleted\s+\(1 still processing\)\./);
  assert.match(textOf(tree), /2\s+selected/);

  // Cancel exits selection mode and restores normal Vault UI.
  press(tree, 'Cancel selection').props.onPress();
  tree = render();
  assert.equal(tree.props.footer, undefined);
  assert.ok(tree.props.floatingAction);
});

test('shareDocumentFiles cleans up temporary native files and handles partial failures', async () => {
  const shared = [];
  const deleted = [];
  const deviceFiles = load('src/components/documents/device-files.ts', {
    'expo-document-picker': {},
    'expo-image-picker': {},
    'expo-file-system': {
      Directory: class {},
      File: class {
        constructor(_dir, name) { this.uri = `file:///cache/${name}`; this.exists = true; this.size = 10; }
        delete() { deleted.push(this.uri); this.exists = false; }
        static async downloadFileAsync(url, target) {
          if (url.includes('fail')) throw new Error('download failed');
          target.exists = true;
          target.size = 10;
          return target;
        }
      },
      FileMode: {},
      Paths: { cache: '/cache' },
    },
    'expo-file-system/legacy': { copyAsync: async () => {} },
    'expo-crypto': { randomUUID: (() => { let n = 0; return () => `uuid-${++n}`; })() },
    'expo-sharing': {
      isAvailableAsync: async () => true,
      shareAsync: async (uri, opts) => { shared.push({ uri, opts }); },
    },
    'expo-intent-launcher': {},
    'expo-web-browser': {},
    'react-native': { Linking: { openURL: async () => {} }, Platform: { OS: 'android' } },
    './data': data,
  });
  const result = await deviceFiles.shareDocumentFiles([
    { file: { id: 'a', name: 'A.pdf', mime_type: 'application/pdf', file_size_bytes: 10 }, getUrl: async () => 'https://example.invalid/ok' },
    { file: { id: 'b', name: 'B.pdf', mime_type: 'application/pdf', file_size_bytes: 10 }, getUrl: async () => 'https://example.invalid/fail' },
  ]);
  assert.deepEqual(result.shared, ['a']);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].id, 'b');
  assert.equal(shared.length, 1);
  assert.equal(deleted.length, 2, 'temporary files are always cleaned up on success and failure');
});
