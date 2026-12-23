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
    if (name.startsWith('@/assets/')) return 1;
    assert.ok(name in dependencies, `Missing mock dependency: ${name}`);
    return dependencies[name];
  }, exports);
  return exports;
}

const dateUtils = load('src/lib/date.ts');
const data = load('src/components/documents/data.ts', { '@/lib/date': dateUtils });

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

test('Upload screen removes pre-analysis filename editing', () => {
  const Upload = load('src/app/(app)/documents/upload.tsx', {
    react: { useState: initial => [initial, () => {}], useRef: initial => ({ current: initial }), useEffect: () => {} },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': { router: { replace: () => {} }, useLocalSearchParams: () => ({}) },
    'expo-crypto': { randomUUID: () => 'uuid-1' },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', View: 'View' },
    '@/components/button': { Button: 'Button' },
    '@/components/documents/data': data,
    '@/components/documents/device-files': { pickFile: async () => null, readPickedFile: async () => new ArrayBuffer(0), recoverImage: async () => null },
    '@/components/documents/ui': { DocumentScreen: 'DocumentScreen', FileRow: 'FileRow', Icon: 'Icon', icons: { cloud: 1 }, styles: { center: {}, label: {} } },
    '@/components/documents/vault': { useVault: () => ({ upload: async () => ({ id: 'doc-1' }), busy: false }) },
    '@/components/documents/service': { uploadErrorMessage: () => 'err' },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Spacing: { two: 8 }, Typography: { caption: {} } },
    '@/hooks/use-card-style': { useCardStyle: () => ({}) },
    '@/hooks/use-theme': { useTheme: () => ({ accent: '#0F766E', tile: '#eef' }) },
  }).default;

  const tree = Upload();
  const elements = collectElements(tree);
  assert.equal(elements.some(el => el.type === 'FormInput'), false, 'Upload must not include a filename/title input');
});

test('Vault renders single-row primary filters with filter sheet icon and highlights active hidden category', () => {
  const sampleFiles = [
    { id: '1', owner_user_id: 'u1', family_profile_id: null, title: 'ID', document_type: 'Personal', storage_path: 'u1/vault/1.pdf', mime_type: 'application/pdf', file_size_bytes: 100, processing_status: 'completed', uploaded_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', name: 'ID', category: 'Personal', size: '100 B' },
    { id: '2', owner_user_id: 'u1', family_profile_id: null, title: 'Policy', document_type: 'Insurance', storage_path: 'u1/vault/2.pdf', mime_type: 'application/pdf', file_size_bytes: 100, processing_status: 'completed', uploaded_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z', name: 'Policy', category: 'Insurance', size: '100 B' },
  ];

  let activeCategory = undefined;
  const VaultList = load('src/app/(app)/documents/index.tsx', {
    react: { useState: initial => [initial, () => {}], useCallback: cb => cb },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': { router: { push: () => {} }, useFocusEffect: () => {}, useLocalSearchParams: () => ({ category: activeCategory }) },
    'react-native': { Keyboard: { dismiss: () => {} }, Pressable: 'Pressable', View: 'View' },
    '@/components/button': { Button: 'Button' },
    '@/components/dashboard/controls': { Glyph: 'Glyph' },
    '@/components/documents/data': data,
    '@/components/documents/filter-sheet': { CategoryFilterSheet: 'CategoryFilterSheet' },
    '@/components/documents/ui': { DocumentScreen: 'DocumentScreen', DocumentStatus: 'DocumentStatus', FileRow: 'FileRow', Icon: 'Icon', styles: { center: {}, row: {} } },
    '@/components/documents/vault': { useVault: () => ({ files: sampleFiles, loading: false, refreshing: false, processing: {}, checkProcessing: () => {}, refresh: () => {}, busy: false, cleanupPending: false, retryCleanup: () => {} }) },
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
});

function reviewHarness({file, fields, proposals = [], routineIds = [], processingState, activeTab = 'needs_review', showAll = false, save = async () => ({saved:true})}) {
  const states = [{fields,suggestions:proposals,routine_fields:routineIds,snapshot:'a'.repeat(64)},activeTab,showAll,{},undefined,undefined,false,undefined,undefined,{},false,false];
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
    'expo-router': {router:{dismissTo:path=>navigation.push(path)},useFocusEffect:()=>{},useLocalSearchParams:()=>({id:file.id})},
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
    '@/components/profile/provider': {useProfile:()=>({reload:()=>{}})},
    '@/components/profile/reconciliation': {loadDocumentReconciliation:async()=>states[0],saveDocumentReview:save,ReconciliationError:Error},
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
 assert.match(text,/Needs Review \(4\)/);assert.match(text,/Matched \(1\)/);assert.match(text,/Driving Licence/);
 assert.doesNotMatch(text,/Identity Document|Page Count|Confidence/);
 assert.equal(input(tree,'Document title').props.value,'scan_001.pdf');
 assert.equal(input(tree,'Permanent Address').props.value,'10 Fictional Road');
 assert.equal(input(tree,'Document Number').props.editable,true);
 assert.ok(button(tree,'Cancel')&&button(tree,'Save Changes'));
 assert.ok(!elements(tree).some(el=>el.type==='Button'&&/Accept|Verify|Reject/.test(el.props.label)));
 assert.ok(elements(tree).some(el=>el.type==='CategoryPicker'&&el.props.value==='Personal'&&el.props.helperText==='Auto-detected'));
 assert.equal(elements(tree).some(el=>el.type==='ProcessingCard'),false);
 assert.equal(elements(tree).some(el=>el.type==='Button'&&/Reprocess/i.test(el.props.label??'')),false);
 elements(tree).find(el=>el.type==='CategoryPicker').props.change('Finance');tree=h.render();
 assert.ok(elements(tree).some(el=>el.type==='CategoryPicker'&&el.props.value==='Finance'&&el.props.helperText===undefined));
 button(tree,'Use suggested title').props.onPress();tree=h.render();assert.match(input(tree,'Document title').props.value,/Driving Licence/);
 textPress(tree,'Matched (1)').props.onPress();tree=h.render();assert.equal(input(tree,'Full Name').props.editable,true);
 textPress(tree,'Show All Extracted Details').props.onPress();tree=h.render();assert.ok(input(tree,'Page Count'));
});

test('removal and undo are local, all remaining fields save once, conflict resolution explicit, cancel does not save',async()=>{
 const calls=[];const options={file:reviewFile,fields:reviewFields,proposals:reviewProposals,routineIds,processingState:{stage:'completed'},save:async(...args)=>{calls.push(args);return {saved:true};}};
 const h=reviewHarness(options);let tree=h.render();
 press(tree,'Remove Permanent Address').props.onPress();tree=h.render();assert.ok(!input(tree,'Permanent Address'));
 press(tree,'Undo removal of Permanent Address').props.onPress();tree=h.render();assert.ok(input(tree,'Permanent Address'));assert.equal(calls.length,0);
 button(tree,'Save Changes').props.onPress();tree=h.render();assert.equal(calls.length,0);assert.match(textOf(tree),/Resolve the highlighted fields/);
 textPress(tree,'Keep existing').props.onPress();tree=h.render();assert.ok(!input(tree,'City'));
 input(tree,'Date of Birth (DD-MM-YYYY)').props.onChangeText('18-11-1990');tree=h.render();
 input(tree,'Permanent Address').props.onChangeText('11 Fictional Road');tree=h.render();
 textPress(tree,'Matched (1)').props.onPress();tree=h.render();input(tree,'Full Name').props.onChangeText('Updated Person');tree=h.render();
 textPress(tree,'Use edited value').props.onPress();tree=h.render();
 assert.equal(calls.length,0);button(tree,'Save Changes').props.onPress();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,1);const batch=calls[0][2];assert.equal(batch.changes.length,5);
 assert.deepEqual(batch.changes.find(x=>x.field_id==='city'),{field_id:'city',action:'remove'});
 assert.equal(batch.changes.find(x=>x.field_id==='address').value,'11 Fictional Road');
 assert.equal(batch.changes.find(x=>x.field_id==='name').replace,true);
 assert.equal(batch.changes.find(x=>x.field_id==='date').value,'1990-11-18');
 assert.deepEqual(h.navigation,['/documents']);
 const cancelled=reviewHarness(options);tree=cancelled.render();input(tree,'Permanent Address').props.onChangeText('Unsaved Road');tree=cancelled.render();press(tree,'Remove City').props.onPress();tree=cancelled.render();button(tree,'Cancel').props.onPress();
 assert.deepEqual(cancelled.navigation,['/documents']);assert.equal(calls.length,1);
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
    './processing': { isProcessing: () => false, processingLabel: s => s },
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
