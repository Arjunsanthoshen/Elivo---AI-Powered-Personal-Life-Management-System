const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function('require', 'exports', outputText)(name => { assert.ok(name in dependencies, name); return dependencies[name]; }, exports);
  return exports;
}

const dateUtils = load('src/lib/date.ts');
const family = load('src/components/family/data.ts', { '@/lib/date': dateUtils });
const resume = load('src/constants/resume.ts', { '@/lib/date': dateUtils });

test('legacy family cleanup removes only exact demo IDs and preserves genuine profiles and dates', () => {
  const genuine = { id: 'member-real', name: 'Anika Rao', relationship: 'Sister' };
  const uploadedFamily = { id: 'real-server-id', name: 'Ravi Rao', relationship: 'Son' };
  const dates = [{ id: 'user-date', memberId: 'anika-rao', title: 'User-entered appointment', date: '2026-12-01' }, { id: 'other-date', memberId: genuine.id, title: 'Birthday', date: '2026-11-12' }];
  const stored = { members: [{ id: 'anika-rao' }, genuine, uploadedFamily, { id: 'ravi-rao' }], dates, unrelatedPreference: true };
  const cleaned = family.removeLegacyFamilyMocks(stored);
  assert.deepEqual(cleaned.members, [genuine, uploadedFamily]);
  assert.deepEqual(cleaned.dates, dates);
  assert.equal(cleaned.unrelatedPreference, true);
  assert.equal(family.removeLegacyFamilyMocks(cleaned), cleaned);
});

test('family documents require both the authenticated owner and exact family profile ID', () => {
  const own = { id: 'own', owner_user_id: 'a', family_profile_id: 'family-1', title: 'Blood Test Report.pdf' };
  const records = [own, { ...own, id: 'foreign', owner_user_id: 'b' }, { ...own, id: 'personal', family_profile_id: null }, { ...own, id: 'different', family_profile_id: 'family-2' }];
  assert.deepEqual(family.filesForFamilyMember(records, 'a', 'family-1'), [own]);
  assert.deepEqual(family.filesForFamilyMember(records, 'a', 'family-3'), []);
  assert.deepEqual(family.filesForFamilyMember(records, undefined, 'family-1'), []);
});

test('empty resume sections omit all fabricated qualifications from PDF output', () => {
  const sections = resume.getResumeSections();
  assert.equal(sections.length, 4);
  assert.ok(sections.every(section => section.entries.length === 0));
  const html = resume.buildResumeHtml('Real Owner', 'Target role', sections);
  assert.match(html, /Real Owner/);
  assert.doesNotMatch(html, /<section>|Anika Rao|Rivermere|CampusHub|Cloudify/);
});

test('resume preview and export use actual profile education with HTML escaping', () => {
  const sections = resume.getResumeSections([{ id: 'real', label: 'Degree', value: 'Degree <A>', organization: 'School & College', end_date: '2026-06-01' }]);
  assert.deepEqual(sections[0].entries, [{ title: 'Degree <A>', detail: 'School & College', date: '01-06-2026' }]);
  const html = resume.buildResumeHtml('Owner & Co', 'Target <role>', sections);
  assert.match(html, /Owner &amp; Co/);
  assert.match(html, /Degree &lt;A&gt;/);
  assert.match(html, /School &amp; College/);
  assert.doesNotMatch(html, /<h2>Skills|<h2>Projects|<h2>Internships/);
});

const documentData = load('src/components/documents/data.ts', { '@/lib/date': dateUtils });
const health = load('src/components/health/data.ts', { '@/components/documents/data': documentData, '@/lib/date': dateUtils });
test('completed health documents with no verified values are never labeled verified', () => {
  assert.equal(health.computeOverallStatus('completed', []).status, 'processed');
  assert.equal(health.computeOverallStatus('completed', [{ review_status: 'dismissed' }]).status, 'processed');
  assert.equal(health.computeOverallStatus('completed', [{ review_status: 'verified' }]).status, 'verified');
  assert.equal(health.computeOverallStatus('completed', [{ review_status: 'pending' }]).status, 'pending');
  assert.equal(health.formatFileSize(null), 'Size unavailable');
});

test('Vault floating action is a sibling of the scroll view for empty, short and long lists', () => {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/components/module-screen.tsx'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const dependencies = {
    react: { useState: initial => [initial, () => {}] },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-image': { Image: 'Image' },
    'react-native': {
      KeyboardAvoidingView: 'KeyboardAvoidingView', Platform: { OS: 'android' }, RefreshControl: 'RefreshControl',
      ScrollView: 'ScrollView', StyleSheet: { create: object => object }, View: 'View',
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/app-header': { AppHeader: 'AppHeader' },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Controls: { height: 48, radius: 14 }, Spacing: { one: 4, two: 8, three: 16, five: 32 }, Typography: { wordmark: {}, caption: {}, link: {} } },
    '@/hooks/use-theme': { useTheme: () => ({ background: '#fff', shadow: '#000', button: '#0aa', accent: '#0aa' }) },
  };
  const exports = {};
  new Function('require', 'exports', outputText)(name => {
    if (name.startsWith('@/assets/')) return 1;
    assert.ok(name in dependencies, name);
    return dependencies[name];
  }, exports);
  const { jsx } = dependencies['react/jsx-runtime'];
  for (const count of [0, 1, 100]) {
    const action = jsx('Button', { label: 'Add Document' });
    const rows = Array.from({ length: count }, (_, index) => jsx('FileRow', { id: index }, index));
    const screen = exports.ModuleScreen({ hero: 'vault', children: rows, floatingAction: action });
    assert.equal(screen.type, 'SafeAreaView');
    const [scroll, floating] = screen.props.children.props.children;
    assert.equal(scroll.type, 'ScrollView');
    assert.deepEqual(scroll.props.children.props.children[2], rows);
    assert.equal(scroll.props.children.props.style[1].paddingBottom, 96);
    assert.equal(scroll.props.children.props.children[3], false);
    assert.equal(floating.props.style.position, 'absolute');
    assert.equal(floating.props.style.alignItems, 'flex-end');
    assert.equal(floating.props.style.bottom, 16);
    assert.equal(floating.props.children.props.children, action);
  }
});

test('Vault upload control is a circular plus button with an accessible name', () => {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/app/(app)/documents/index.tsx'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const routes = [];
  const dependencies = {
    react: { useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}], useRef: initial => ({ current: initial }), useCallback: callback => callback, useEffect: () => {}, useMemo: fn => fn() },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': { router: { push: route => routes.push(route) }, useFocusEffect: () => {}, useLocalSearchParams: () => ({}) },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Keyboard: { dismiss: () => {} }, Platform: { OS: 'android' }, Pressable: 'Pressable', View: 'View' },
    '@/auth/session': { useSession: () => ({ session: { user: { id: 'owner' } } }) },
    '@/components/button': { Button: 'Button' },
    '@/components/dashboard/controls': { Dialog: 'Dialog', Glyph: 'Glyph' },
    '@/components/empty-state': { EmptyState: 'EmptyState' },
    '@/components/documents/data': documentData,
    '@/components/documents/device-files': { shareDocumentFiles: async () => ({ shared: [], failed: [] }) },
    '@/components/documents/filter-sheet': { CategoryFilterSheet: 'CategoryFilterSheet' },
    '@/components/documents/processing': { searchDocuments: async () => [], vaultRowStatus: () => undefined },
    '@/components/documents/service': { signedDocumentUrl: async () => 'https://example.invalid/signed' },
    '@/components/documents/ui': { DocumentScreen: 'DocumentScreen', DocumentStatus: 'DocumentStatus', FileRow: 'FileRow', Icon: 'Icon', styles: { center: {} } },
    '@/components/documents/vault': { useVault: () => ({ files: [], processing: {}, batch: [], checkProcessing: () => {}, refresh: () => {}, remove: async () => true, retryBatchItem: () => {}, dismissBatch: () => {} }) },
    '@/components/form-input': { FormInput: 'FormInput' },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Spacing: { two: 8 }, Typography: {} },
    '@/hooks/use-card-style': { useCardStyle: () => ({}) },
    '@/hooks/use-theme': { useTheme: () => ({ button: '#0F766E', onButton: '#fff' }) },
  };
  const exports = {};
  new Function('require', 'exports', outputText)(name => {
    if (name.startsWith('@/assets/')) return 1;
    assert.ok(name in dependencies, name);
    return dependencies[name];
  }, exports);
  const action = exports.default().props.floatingAction;
  assert.equal(action.type, 'Pressable');
  assert.equal(action.props.accessibilityRole, 'button');
  assert.equal(action.props.accessibilityLabel, 'Add Document');
  const [, style] = action.props.style({ pressed: false });
  assert.equal(style.width, 56);
  assert.equal(style.height, style.width);
  assert.equal(style.borderRadius, style.width / 2);
  assert.equal(style.backgroundColor, '#0F766E');
  assert.equal(action.props.children.type, 'Icon');
  assert.equal(action.props.children.props.name, 'plus');
  assert.equal(action.props.children.props.color, 'onButton');
  action.props.onPress();
  assert.deepEqual(routes, ['/documents/upload']);
});

const fileTypes = load('src/components/documents/file-type.ts');
const fileFormats = [
  ['application/pdf', 'pdf', 'PDF'],
  ['application/msword', 'word', 'DOC'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'word', 'DOCX'],
  ['application/vnd.ms-excel', 'excel', 'XLS'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'excel', 'XLSX'],
  ['application/vnd.ms-powerpoint', 'powerpoint', 'PPT'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'powerpoint', 'PPTX'],
  ['image/jpeg', 'image', 'JPG'], ['image/png', 'image', 'PNG'], ['image/webp', 'image', 'WEBP'],
  ['text/plain', 'text', 'TXT'], ['application/zip', 'unknown', 'FILE'],
];

test('file type presentation recognizes MIME and extension without changing upload validation', () => {
  for (const [mime, kind, label] of fileFormats) {
    assert.deepEqual(fileTypes.fileType(mime, 'Renamed document'), { kind, label });
  }
  assert.deepEqual(fileTypes.fileType('APPLICATION/PDF; charset=utf-8', 'misleading.xlsx'), { kind: 'pdf', label: 'PDF' });
  assert.deepEqual(fileTypes.fileType('application/octet-stream', 'renamed.txt', 'owner/vault/file.DOCX'), { kind: 'word', label: 'DOCX' });
  assert.deepEqual(fileTypes.fileType(undefined, 'Budget.XLSX'), { kind: 'excel', label: 'XLSX' });
  assert.deepEqual(fileTypes.fileType('', 'Slides.PPT'), { kind: 'powerpoint', label: 'PPT' });
  assert.deepEqual(fileTypes.fileType(undefined, 'notes.TXT'), { kind: 'text', label: 'TXT' });
  assert.deepEqual(fileTypes.fileType(undefined, 'photo.webp'), { kind: 'image', label: 'WEBP' });
  assert.deepEqual(fileTypes.fileType('application/octet-stream', 'unknown.constructor'), { kind: 'unknown', label: 'FILE' });
  assert.equal(documentData.supportedMime('report.docx', fileFormats[2][0]), undefined);
  assert.equal(documentData.supportedMime('sheet.xlsx', fileFormats[4][0]), undefined);
  assert.equal(documentData.supportedMime('slides.pptx', fileFormats[6][0]), undefined);
  assert.equal(documentData.supportedMime('notes.txt', 'text/plain'), undefined);
});

test('all seven file icon designs are distinct with readable labels in light and dark themes', () => {
  let scheme = 'light';
  const { FileTypeIcon } = load('src/components/documents/file-type-icon.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'), 'react-native': { View: 'View' },
    '@/components/dashboard/controls': { Glyph: 'Glyph' }, '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/hooks/use-theme': { useAppearance: () => ({ scheme }) }, './file-type': fileTypes,
  });
  function luminance(hex) {
    const channels = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255)
      .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }
  for (scheme of ['light', 'dark']) {
    const glyphs = new Map();
    for (const [mime, kind, label] of fileFormats) {
      const badge = FileTypeIcon({ mimeType: mime });
      const [glyph, caption] = badge.props.children;
      assert.equal(badge.props.style.width, 48);
      assert.equal(badge.props.style.height, 48);
      assert.equal(caption.props.children, label);
      glyphs.set(kind, `${glyph.props.ios}/${glyph.props.icon}`);
      const tones = [luminance(badge.props.style.backgroundColor), luminance(caption.props.style.color)].sort((a, b) => b - a);
      assert.ok((tones[0] + 0.05) / (tones[1] + 0.05) >= 4.5, `${scheme} ${kind} label contrast`);
    }
    assert.equal(new Set(glyphs.values()).size, 7);
  }
});

test('viewer action menu floats under the header and dismisses on outside press, back and selection', () => {
  const events = [];
  let hardwareBack;
  const { ViewerMenu } = load('src/components/documents/viewer-menu.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'), react: { useCallback: callback => callback },
    'expo-router': { useFocusEffect: callback => callback() },
    'react-native': {
      BackHandler: { addEventListener: (event, callback) => { assert.equal(event, 'hardwareBackPress'); hardwareBack = callback; return { remove: () => {} }; } },
      Pressable: 'Pressable', ScrollView: 'ScrollView', View: 'View',
      StyleSheet: { create: styles => styles, hairlineWidth: 1, absoluteFill: {} },
    },
    '@/components/dashboard/controls': { Glyph: 'Glyph' }, '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Controls: { radius: 14 } },
    '@/hooks/use-theme': { useTheme: () => ({ card: '#fff', divider: '#ddd', shadow: '#000', icon: '#111', error: '#b32636' }) },
  });
  const render = (canDelete, canReprocess = canDelete) => ViewerMenu({ top: 56, close: () => events.push('close'), select: action => events.push(action), canDelete, canReprocess });
  const overlay = render(true);
  assert.equal(overlay.props.style.position, 'absolute');
  assert.ok(overlay.props.style.zIndex > 0);
  const [backdrop, anchor] = overlay.props.children;
  assert.equal(anchor.props.style[1].top, 56);
  assert.equal(anchor.props.style[0].alignItems, 'flex-end');
  const rows = anchor.props.children.props.children.props.children;
  assert.deepEqual(rows.map(row => row.props.accessibilityLabel), ['Share', 'Download', 'Review extracted information', 'Reprocess document', 'Edit document', 'Delete document']);
  assert.equal(rows[5].props.style({ pressed: false })[1].borderTopWidth, 1);
  assert.equal(rows[5].props.children[0].props.color, '#b32636');
  backdrop.props.onPress();
  assert.equal(hardwareBack(), true);
  rows[1].props.onPress();
  assert.deepEqual(events, ['close', 'close', 'close', 'download']);
  const processingRows = render(false).props.children[1].props.children.props.children.props.children;
  assert.equal(processingRows[3].props.disabled, true);
  assert.equal(processingRows[5].props.disabled, true);
});

test('viewer keeps preview and opening controls while overflow actions retain existing handlers', async () => {
  const values = [];
  let index = 0;
  const events = [];
  const file = documentData.displayFile({
    id: 'doc-id', owner_user_id: 'owner', title: 'Long real report.pdf', document_type: 'Health',
    mime_type: 'application/pdf', storage_path: 'owner/vault/report.pdf', file_size_bytes: 2048,
    uploaded_at: '2026-12-01T00:00:00Z', processing_status: 'uploaded', family_profile_id: null,
  });
  const { default: Viewer } = load('src/app/(app)/documents/viewer.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: {
      useState: initial => {
        const slot = index++;
        if (!(slot in values)) values[slot] = initial;
        return [values[slot], value => { values[slot] = typeof value === 'function' ? value(values[slot]) : value; }];
      },
      useCallback: callback => callback, useEffect: () => {}, useRef: initial => {
        const slot = index++;
        if (!(slot in values)) values[slot] = { current: initial };
        return values[slot];
      },
    },
    'expo-image': { Image: 'Image' },
    'expo-router': { router: { push: route => events.push(['navigate', route]), dismissTo: route => events.push(['dismiss', route]) }, useFocusEffect: () => {}, useLocalSearchParams: () => ({ id: file.id }) },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Platform: { OS: 'android' }, Pressable: 'Pressable', ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: styles => styles, hairlineWidth: 1, absoluteFill: {} } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/auth/session': { useSession: () => ({ session: { user: { id: 'owner' } } }) },
    '@/components/button': { Button: 'Button' }, '@/components/dashboard/controls': { Dialog: 'Dialog', Glyph: 'Glyph' },
    '@/components/documents/data': documentData, '@/components/documents/file-type': fileTypes,
    '@/components/documents/processing': { processingLabel: status => status },
    '@/components/documents/file-type-icon': { FileTypeIcon: 'FileTypeIcon' },
    '@/components/documents/image-preview': { DocumentImagePreview: 'DocumentImagePreview' },
    '@/components/documents/pdf-preview': { DocumentPdfPreview: 'DocumentPdfPreview' },
    '@/components/documents/device-files': {
      downloadDocumentFile: async (record, url) => { events.push(['download', record.id, url]); return true; },
      openDocumentFile: async (record, url) => { events.push(['open', record.id, url]); },
      shareDocumentFile: async (record, url) => { events.push(['share', record.id, url]); },
    },
    '@/components/documents/service': { signedDocumentUrl: async (owner, id) => { assert.equal(owner, 'owner'); assert.equal(id, file.id); return 'private-link'; } },
    '@/components/documents/ui': { CategoryPicker: 'CategoryPicker', DocumentStatus: 'DocumentStatus', icons: {} },
    '@/components/documents/vault': { useVault: () => ({ files: [file], processing: {}, checkProcessing: () => {}, startProcessing: (...args) => events.push(['reprocess', ...args]), refresh: () => {}, edit: async (...args) => events.push(['edit', ...args]), remove: async record => events.push(['delete', record.id]) }) },
    '@/components/documents/viewer-menu': { ViewerMenu: 'ViewerMenu' }, '@/components/form-input': { FormInput: 'FormInput' },
    '@/components/themed-text': { ThemedText: 'ThemedText' }, '@/constants/theme': { MaxContentWidth: 800, Spacing: { two: 8, three: 16 }, Typography: {} },
    '@/hooks/use-card-style': { useCardStyle: () => ({}) }, '@/hooks/use-theme': { useTheme: () => ({}) },
  });
  const render = () => { index = 0; return Viewer(); };
  const screenOf = tree => tree.props.children[0];
  const mainOf = tree => screenOf(tree).props.children[0];
  const menuOf = tree => screenOf(tree).props.children[1];
  const openMenu = tree => { mainOf(tree).props.children[0].props.openMenu(); return render(); };
  let tree = render();
  const initialPreview = mainOf(tree).props.children[1].props.children[1];
  assert.equal(initialPreview.props.children[0].type, 'DocumentPdfPreview');
  assert.deepEqual(initialPreview.props.children[1].props.children.map(control => control.props.accessibilityLabel), ['Open document', 'Zoom PDF']);
  assert.equal(menuOf(tree), false);
  tree = openMenu(tree);
  assert.deepEqual(mainOf(tree).props.children[1].props.children[1].props.style, initialPreview.props.style);
  assert.equal(menuOf(tree).type, 'ViewerMenu');
  menuOf(tree).props.close(); menuOf(tree).props.select('share');
  await new Promise(setImmediate);
  tree = openMenu(render());
  menuOf(tree).props.close(); menuOf(tree).props.select('download');
  await new Promise(setImmediate);
  tree = openMenu(render());
  menuOf(tree).props.close(); menuOf(tree).props.select('review');
  tree = openMenu(render());
  menuOf(tree).props.close(); menuOf(tree).props.select('reprocess');
  tree = openMenu(render());
  menuOf(tree).props.close(); menuOf(tree).props.select('delete');
  tree = render();
  assert.equal(tree.props.children[1].props.title, 'Delete Document?');
  assert.deepEqual(events, [
    ['share', 'doc-id', 'private-link'], ['download', 'doc-id', 'private-link'],
    ['navigate', { pathname: '/documents/review', params: { id: 'doc-id' } }],
    ['reprocess', 'doc-id', true],
  ]);
  const confirm = tree.props.children[1].props.children[0].props.children[1];
  assert.equal(confirm.props.label, 'Confirm Deletion');
  confirm.props.onPress();
  await new Promise(setImmediate);
  assert.deepEqual(events.slice(-2), [['delete', 'doc-id'], ['dismiss', '/documents']]);

  file.mime_type = 'image/png';
  let imagePreview = mainOf(render()).props.children[1].props.children[1];
  assert.equal(imagePreview.props.children[0].type, 'DocumentImagePreview');
  const controls = imagePreview.props.children[1].props.children;
  assert.deepEqual(controls.map(control => control.props.accessibilityLabel), ['Open document', 'Zoom image']);
  controls[1].props.onPress();
  imagePreview = mainOf(render()).props.children[1].props.children[1];
  assert.equal(imagePreview.props.children[0].props.zoom, true);
  assert.equal(imagePreview.props.children[1].props.children[1].props.accessibilityLabel, 'Reset zoom');
});

test('image preview renews expired links on focus and resume, retries image failures once, and offers Retry on failure', async (t) => {
  t.mock.timers.enable({apis:['setTimeout']});
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const values = [];
  let index = 0;
  let effectDeps;
  let effectCleanup;
  let focusCallback;
  let appStateCallback;
  let signedRequests = 0;
  const removed = [];
  const imageFile = { id: 'image-id', mime_type: 'image/jpeg', file_size_bytes: Math.round(5.6 * 1024 * 1024), name: 'Photo' };
  const { DocumentImagePreview } = load('src/components/documents/image-preview.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: {
      useState: initial => {
        const slot = index++;
        if (!(slot in values)) {
          values[slot] = { value: initial, set: next => { values[slot].value = typeof next === 'function' ? next(values[slot].value) : next; } };
        }
        return [values[slot].value, values[slot].set];
      },
      useEffect: (effect, deps) => {
        if (!effectDeps || deps.some((dep, i) => dep !== effectDeps[i])) {
          effectCleanup?.();
          effectDeps = deps;
          effectCleanup = effect();
        }
      },
      useCallback: callback => callback,
      useRef: initial => {const slot=index++;if(!(slot in values))values[slot]={current:initial};return values[slot];},
    },
    'expo-image': { Image: 'Image' },
    'expo-router': { useFocusEffect: callback => { focusCallback = callback; } },
    'react-native': {
      ActivityIndicator: 'ActivityIndicator', Platform: { OS: 'android' }, View: 'View', StyleSheet: { create: styles => styles, absoluteFill: {} },
      AppState: { addEventListener: (event, callback) => { appStateCallback = callback; return { remove: () => { appStateCallback = undefined; } }; } },
    },
    '@/hooks/use-theme': { useTheme: () => ({ accent: '#0d9488' }) },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    './device-files': { downloadLocalDocument: async (file, url) => {
      assert.equal(file.file_size_bytes, imageFile.file_size_bytes);
      return { uri: `file:///cache/${url}.jpg`, exists: true, delete() { removed.push(url); this.exists = false; } };
    } },
    './service': { PREVIEW_SECONDS: 300, signedDocumentUrl: async (owner, id) => {
      assert.equal(owner, 'owner'); assert.equal(id, 'image-id');
      if (++signedRequests === 3) throw new Error('Network unavailable');
      return `signed-${signedRequests}`;
    } },
    './ui': { DocumentStatus: 'DocumentStatus' },
  });
  const render = (zoom = false) => { index = 0; return DocumentImagePreview({ userId: 'owner', file: imageFile, zoom }); };
  const settle = () => new Promise(setImmediate);
  const children = tree => tree.props.children;
  const errorStatus = tree => children(tree)[2]?.props?.children;
  render(); await settle();
  let tree = render();
  assert.equal(children(tree)[0].props.source.uri, 'file:///cache/signed-1.jpg');
  assert.equal(errorStatus(tree), undefined);
  children(tree)[0].props.onError();
  render(); await settle();
  tree = render();
  assert.equal(children(tree)[0].props.source.uri, 'file:///cache/signed-2.jpg');
  assert.equal(errorStatus(tree), undefined);
  children(tree)[0].props.onError();
  tree = render();
  assert.equal(signedRequests, 2);
  assert.equal(errorStatus(tree).type, 'DocumentStatus');
  errorStatus(tree).props.retry();
  render(); await settle();
  tree = render();
  assert.match(errorStatus(tree).props.error, /Couldn’t retrieve/);
  errorStatus(tree).props.retry();
  render(); await settle();
  tree = render();
  children(tree)[0].props.onLoad();
  tree = render(true);
  assert.equal(children(tree)[0].props.contentFit, 'cover');
  assert.equal(children(tree)[1], false);
  assert.equal(signedRequests, 4);

  // A still-valid link is reused while the screen is focused.
  let cleanup = focusCallback();
  appStateCallback('active');
  render(); assert.equal(signedRequests, 4);
  now += 300_001;
  appStateCallback('active'); appStateCallback('active');
  cleanup();
  render(); await settle();
  tree = render();
  assert.equal(children(tree)[0].props.source.uri, 'file:///cache/signed-5.jpg');
  assert.equal(signedRequests, 5);
  now += 300_001;
  cleanup = focusCallback();
  cleanup?.();
  render(); await settle();
  tree = render();
  assert.equal(children(tree)[0].props.source.uri, 'file:///cache/signed-6.jpg');
  assert.equal(errorStatus(tree), undefined);
  t.mock.timers.tick(45_001);
  tree=render();
  assert.match(errorStatus(tree).props.error,/timed out/);
  effectCleanup?.();
  assert.deepEqual(removed, ['signed-1', 'signed-2', 'signed-4', 'signed-5', 'signed-6']);
});

test('PDF preview loading bar fills monotonically from empty through the first rendered page', async (t) => {
  t.mock.timers.enable({apis:['setTimeout']});
  let instance;
  let index = 0;
  let finishSigning;
  let stateWrites = 0;
  let finishDownload;
  let downloadSignal;
  let lateProgress;
  let deleted = 0;
  const signed = new Promise(resolve => { finishSigning = resolve; });
  const animations = [];
  const theme = { accent: '#0d9488', divider: '#ddd', backgroundElement: '#fff', text: '#111' };
  function mount(Component, props) {
    const slots = [];
    return {
      render(next = props) { instance = slots; index = 0; return Component(next); },
      cleanup() { for (const slot of slots) slot?.cleanup?.(); },
    };
  }
  function sameDeps(a, b) { return a && a.length === b.length && a.every((value, i) => value === b[i]); }
  let evictions = [];
  const cachedEntries = new Map();
  const { DocumentPdfPreview } = load('src/components/documents/pdf-preview.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: {
      useState: initial => {
        const slots = instance, slot = index++;
        if (!(slot in slots)) slots[slot] = { value: typeof initial === 'function' ? initial() : initial };
        return [slots[slot].value, next => { stateWrites++; slots[slot].value = typeof next === 'function' ? next(slots[slot].value) : next; }];
      },
      useRef: initial => {
        const slot = index++;
        if (!(slot in instance)) instance[slot] = { current: initial };
        return instance[slot];
      },
      useCallback: (callback, deps) => {
        const slot = index++;
        if (!sameDeps(instance[slot]?.deps, deps)) instance[slot] = { value: callback, deps };
        return instance[slot].value;
      },
      useEffect: (effect, deps) => {
        const slot = index++;
        if (!sameDeps(instance[slot]?.deps, deps)) {
          instance[slot]?.cleanup?.();
          instance[slot] = { deps, cleanup: effect() };
        }
      },
    },
    'react-native': {
      View: 'View', Platform: { OS: 'android' }, useWindowDimensions: () => ({ scale: 3 }),
      StyleSheet: { create: styles => styles, absoluteFill: {} }, Easing: { out: value => value, cubic: value => value },
      Animated: {
        Value: class { constructor(value) { this.initial = value; } }, View: 'AnimatedView',
        timing: (value, options) => ({ start: () => { animations.push(options); }, stop() {} }),
        loop: () => { throw new Error('Progress must not loop'); },
      },
    },
    '@/components/themed-text': { ThemedText: 'ThemedText' }, '@/hooks/use-theme': { useTheme: () => theme },
    './pdf-cache': {
      pdfCacheKey: (userId, file) => `${userId}:${file.id}:${file.storage_path ?? ''}`,
      getCachedPdf: key => cachedEntries.get(key),
      setCachedPdf: (key, encoded, size) => cachedEntries.set(key, { encoded, size }),
      evictPdfCache: (userId, fileId) => evictions.push([userId, fileId]),
    },
    './pdf-canvas': { __esModule: true, default: 'PdfCanvas' },
    './device-files': {
      downloadLocalDocument: (_file, _url, signal, progress) => {
        downloadSignal = signal; lateProgress = progress;
        return new Promise(resolve => { finishDownload = resolve; });
      },
    },
    './ui': { DocumentStatus: 'DocumentStatus' },
    './service': { signedDocumentUrl: () => signed },
  });
  const root = mount(DocumentPdfPreview, { userId: 'owner', file: { id: 'pdf', storage_path: 'owner/vault/pdf.pdf', mime_type: 'application/pdf', file_size_bytes: 1000 }, zoom: false });
  const attemptElement = root.render();
  const timedOut = mount(attemptElement.type, attemptElement.props);
  timedOut.render();
  t.mock.timers.tick(60_001);
  assert.match(timedOut.render().props.children[2].props.children.props.error,/could not be previewed/);
  timedOut.cleanup();
  const attempt = mount(attemptElement.type, attemptElement.props);
  let preview = attempt.render();
  const overlay = tree => tree.props.children[1];
  const barOf = tree => {
    const [label, bar] = overlay(tree).props.children;
    assert.equal(label.props.children, 'Loading PDF…');
    return bar;
  };
  let bar = barOf(preview);
  assert.equal(bar.props.percent, 5);
  const loadingBar = mount(bar.type, bar.props);
  let renderedBar = loadingBar.render();
  assert.equal(renderedBar.props.accessibilityRole, 'progressbar');
  assert.equal(renderedBar.props.children.type, 'AnimatedView');
  assert.equal(renderedBar.props.children.props.style[0].transformOrigin, 'left center');
  assert.equal(renderedBar.props.children.props.style[1].transform[0].scaleX.initial, 0);
  assert.equal(animations[0].toValue, 0.05);
  finishSigning('private-pdf');
  await new Promise(setImmediate);
  preview = attempt.render();
  const canvas = preview.props.children[0];
  assert.equal(canvas.props.density, 3);
  assert.equal(canvas.props.dom, undefined, 'native PDF preview no longer uses Expo DOM runtime');
  assert.equal(barOf(preview).props.percent, 12);
  await canvas.props.onProgress('transfer', 500, 1000);
  bar = barOf(attempt.render());
  assert.equal(bar.props.percent, 50);
  renderedBar = loadingBar.render(bar.props);
  assert.equal(renderedBar.props.accessibilityValue.now, 50);
  assert.equal(animations.at(-1).toValue, 0.5);
  assert.equal(animations.at(-1).useNativeDriver, true);
  await canvas.props.onProgress('transfer', 1000, 1000);
  assert.equal(barOf(attempt.render()).props.percent, 85);
  await canvas.props.onProgress('transfer', 0, 1000);
  assert.equal(barOf(attempt.render()).props.percent, 85);
  await canvas.props.onProgress('parse');
  assert.equal(barOf(attempt.render()).props.percent, 90);
  await canvas.props.onProgress('page');
  assert.equal(barOf(attempt.render()).props.percent, 95);
  await canvas.props.onReady();
  // A ready canvas must be shown even if the native progress animation never finishes.
  assert.equal(overlay(attempt.render()), false);
  loadingBar.cleanup();

  // The native download can settle after the screen has been closed.
  const transfer = canvas.props.prepareLocal();
  await new Promise(setImmediate);
  assert.ok(finishDownload);
  attempt.cleanup();
  assert.equal(downloadSignal.aborted, true);
  const writesAfterUnmount = stateWrites;
  lateProgress({ bytesWritten: 1000, totalBytes: 1000 });
  finishDownload({ size: 1000, exists: true, base64: async () => 'synthetic', delete: () => { deleted++; } });
  await assert.rejects(transfer, /PDF unavailable/);
  assert.equal(deleted, 1);
  await canvas.props.onProgress('page');
  await canvas.props.onReady();
  await canvas.props.onFailure();
  assert.equal(await canvas.props.readChunk(0), '');
  assert.equal(stateWrites, writesAfterUnmount, 'late native callbacks cannot update an unmounted attempt');

  const retryElement = root.render();
  const retryAttempt = mount(retryElement.type, retryElement.props);
  retryAttempt.render();
  await new Promise(setImmediate);
  const oldCanvas = retryAttempt.render().props.children[0];
  await oldCanvas.props.onFailure();
  const failed = retryAttempt.render();
  assert.equal(failed.props.children[0], false);
  const retryStatus = failed.props.children[2].props.children;
  assert.ok(retryStatus.props.error.includes('could not be previewed'));
  retryStatus.props.retry();
  assert.deepEqual(evictions, [['owner', 'pdf']], 'retry clears cached PDF bytes before re-downloading');
  const newAttempt = root.render();
  assert.notEqual(newAttempt.key, retryElement.key);
  const writesAfterFailure = stateWrites;
  await oldCanvas.props.onReady();
  await oldCanvas.props.onProgress('page');
  await oldCanvas.props.onFailure();
  assert.equal(stateWrites, writesAfterFailure);
  retryAttempt.cleanup();
  root.cleanup();
});

test('PDF preview uses session cache without re-signing or re-downloading', async () => {
  let instance, index;
  let signedCalls = 0, downloadCalls = 0;
  const cachedEntries = new Map([['owner:pdf:owner/vault/pdf.pdf', { encoded: 'AQID', size: 3 }]]);
  function sameDeps(a, b) { return a && a.length === b.length && a.every((v, i) => v === b[i]); }
  function mount(Component, props) {
    const slots = [];
    return {
      render(next = props) { instance = slots; index = 0; return Component(next); },
      cleanup() { for (const slot of slots) slot?.cleanup?.(); },
    };
  }
  const { DocumentPdfPreview } = load('src/components/documents/pdf-preview.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: {
      useState: initial => {
        const slots = instance, slot = index++;
        if (!(slot in slots)) slots[slot] = { value: typeof initial === 'function' ? initial() : initial };
        return [slots[slot].value, next => { slots[slot].value = typeof next === 'function' ? next(slots[slot].value) : next; }];
      },
      useRef: initial => {
        const slot = index++;
        if (!(slot in instance)) instance[slot] = { current: initial };
        return instance[slot];
      },
      useCallback: (cb, deps) => {
        const slot = index++;
        if (!sameDeps(instance[slot]?.deps, deps)) instance[slot] = { value: cb, deps };
        return instance[slot].value;
      },
      useEffect: (effect, deps) => {
        const slot = index++;
        if (!sameDeps(instance[slot]?.deps, deps)) {
          instance[slot]?.cleanup?.();
          instance[slot] = { deps, cleanup: effect() };
        }
      },
    },
    'react-native': {
      View: 'View', Platform: { OS: 'android' }, useWindowDimensions: () => ({ scale: 3 }),
      StyleSheet: { create: styles => styles, absoluteFill: {} }, Easing: { out: v => v, cubic: v => v },
      Animated: { Value: class {}, View: 'AnimatedView', timing: () => ({ start() {}, stop() {} }) },
    },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/hooks/use-theme': { useTheme: () => ({ accent: '#0d9488', divider: '#ddd', backgroundElement: '#fff', text: '#111' }) },
    './pdf-cache': {
      pdfCacheKey: (userId, file) => `${userId}:${file.id}:${file.storage_path}`,
      getCachedPdf: key => cachedEntries.get(key),
      setCachedPdf: () => {},
      evictPdfCache: () => {},
    },
    './pdf-canvas': { __esModule: true, default: 'PdfCanvas' },
    './device-files': { downloadLocalDocument: () => { downloadCalls++; throw new Error('Should not download'); } },
    './ui': { DocumentStatus: 'DocumentStatus' },
    './service': { signedDocumentUrl: () => { signedCalls++; throw new Error('Should not sign'); } },
  });
  const root = mount(DocumentPdfPreview, { userId: 'owner', file: { id: 'pdf', storage_path: 'owner/vault/pdf.pdf', mime_type: 'application/pdf', file_size_bytes: 3 }, zoom: false });
  const attemptEl = root.render();
  const attempt = mount(attemptEl.type, attemptEl.props);
  try {
    const tree = attempt.render();
    const canvas = tree.props.children[0];
    assert.equal(canvas.type, 'PdfCanvas');
    const meta = await canvas.props.prepareLocal();
    assert.equal(meta.encodedLength, 4);
    assert.equal(meta.size, 3);
    assert.equal(await canvas.props.readChunk(0), 'AQID');
    assert.equal(signedCalls, 0);
    assert.equal(downloadCalls, 0);
  } finally {
    attempt.cleanup();
    root.cleanup();
  }
});

test('native PDF canvas uses react-native-webview directly with ack-driven transfer and strict navigation', async () => {
  const fs = require('node:fs');
  const nativeSource = fs.readFileSync('src/components/documents/pdf-canvas.tsx', 'utf8');
  const previewSource = fs.readFileSync('src/components/documents/pdf-preview.tsx', 'utf8');
  const webSource = fs.readFileSync('src/components/documents/pdf-canvas.web.tsx', 'utf8');
  const viewerHtml = fs.readFileSync('assets/pdf-viewer.html', 'utf8');
  assert.doesNotMatch(nativeSource, /['"]use dom['"]|expo\/dom|\$\$EXPO_DOM_HOST_OS/);
  assert.doesNotMatch(previewSource, /['"]use dom['"]|expo\/dom|useExpoDOMWebView|\$\$EXPO_DOM_HOST_OS/);
  assert.doesNotMatch(webSource, /['"]use dom['"]|expo\/dom|\$\$EXPO_DOM_HOST_OS/);
  assert.match(viewerHtml, /connect-src 'none'/);
  assert.match(viewerHtml, /globalThis\.__elivoPdfjs/);
  assert.doesNotMatch(viewerHtml, /\$\$EXPO_DOM_HOST_OS|<script[^>]+src=/i);

  let instance, index;
  const injected = [];
  const progressEvents = [];
  let prepareCalls = 0, readCalls = 0, readyCalls = 0, failCalls = 0;
  function sameDeps(a, b) { return a && a.length === b.length && a.every((v, i) => v === b[i]); }
  function mount(Component, props) {
    const slots = [];
    return {
      render(next = props) { instance = slots; index = 0; return Component(next); },
      cleanup() { for (const slot of slots) slot?.cleanup?.(); },
    };
  }
  const PdfCanvas = load('src/components/documents/pdf-canvas.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: {
      useState: initial => {
        const slots = instance, slot = index++;
        if (!(slot in slots)) slots[slot] = { value: typeof initial === 'function' ? initial() : initial };
        return [slots[slot].value, next => { slots[slot].value = typeof next === 'function' ? next(slots[slot].value) : next; }];
      },
      useRef: initial => {
        const slot = index++;
        if (!(slot in instance)) instance[slot] = { current: initial };
        return instance[slot];
      },
      useEffect: (effect, deps) => {
        const slot = index++;
        if (!sameDeps(instance[slot]?.deps, deps)) {
          instance[slot]?.cleanup?.();
          instance[slot] = { deps, cleanup: effect() };
        }
      },
    },
    'react-native-webview': { WebView: 'WebView' },
    './pdf-cache': { getPdfViewerHtmlUri: async () => 'file:///cache/elivo-pdf-viewer.html' },
  }).default;

  const baseProps = {
    expectedSize: 3, density: 2, zoom: false, background: '#fff', color: '#111', accent: '#0d9488',
    prepareLocal: async () => { prepareCalls++; return { encodedLength: 4, size: 3, chunkSize: 4 }; },
    readChunk: async () => { readCalls++; return 'AQID'; },
    onProgress: async (phase, b, t) => { progressEvents.push([phase, b, t]); },
    onReady: async () => { readyCalls++; },
    onFailure: async () => { failCalls++; },
  };
  const mounted = mount(PdfCanvas, baseProps);
  assert.equal(mounted.render(baseProps), null);
  await new Promise(setImmediate);
  let view = mounted.render(baseProps);
  assert.equal(view.type, 'WebView');
  assert.equal(view.props.source.uri, 'file:///cache/elivo-pdf-viewer.html');
  assert.equal(view.props.nestedScrollEnabled, true);
  assert.equal(view.props.allowUniversalAccessFromFileURLs, false);
  assert.equal(view.props.allowFileAccessFromFileURLs, false);
  assert.equal(view.props.onShouldStartLoadWithRequest({ url: 'file:///cache/elivo-pdf-viewer.html' }), true);
  assert.equal(view.props.onShouldStartLoadWithRequest({ url: 'about:blank' }), true);
  assert.equal(view.props.onShouldStartLoadWithRequest({ url: 'https://evil.example/steal' }), false);

  // Re-create the effect slot after attaching the fake WebView ref to mirror React commit order.
  const webRefSlot = instance.find(slot => slot && 'current' in slot && slot.current === null);
  webRefSlot.current = { injectJavaScript: code => injected.push(code) };
  mounted.render({ ...baseProps, zoom: false });
  // Ensure the dispose effect captures the attached ref on unmount.
  const disposeEffectSlot = instance.find(slot => slot && Array.isArray(slot.deps) && slot.deps.length === 1 && slot.deps[0] === 'file:///cache/elivo-pdf-viewer.html');
  assert.ok(disposeEffectSlot);
  disposeEffectSlot.deps = ['prev'];
  mounted.render({ ...baseProps, zoom: false });

  // Repeated viewerReady messages must not restart loading.
  view.props.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'viewerReady' }) } });
  view.props.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'viewerReady' }) } });
  await new Promise(setImmediate);
  assert.equal(prepareCalls, 1);
  assert.match(injected.at(-1), /__elivoPdf\.init/);

  // Malformed message is ignored safely.
  view.props.onMessage({ nativeEvent: { data: '{not-json' } });
  assert.equal(failCalls, 0);

  // Ack-driven chunk transfer + progress + ready.
  view.props.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'needChunk', offset: 0 }) } });
  await new Promise(setImmediate);
  assert.equal(readCalls, 1);
  assert.match(injected.at(-1), /__elivoPdf\.receiveChunk\(0,"AQID"\)/);
  view.props.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'progress', phase: 'parse' }) } });
  view.props.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'ready', numPages: 2 }) } });
  assert.equal(readyCalls, 1);
  assert.deepEqual(progressEvents, [['parse', undefined, undefined]]);

  // Toggling zoom or theme updates in-place without re-downloading.
  const countBeforeZoom = injected.length;
  mounted.render({ ...baseProps, zoom: true, background: '#000' });
  assert.equal(prepareCalls, 1);
  assert.ok(injected.slice(countBeforeZoom).some(code => code.includes('setZoom(true)')));
  assert.ok(injected.slice(countBeforeZoom).some(code => code.includes('setTheme')));

  // Cleanup disposes the viewer and blocks late messages.
  mounted.cleanup();
  assert.match(injected.at(-1), /__elivoPdf\.dispose/);
  view.props.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'error' }) } });
  assert.equal(failCalls, 0);
});

test('PDF cache enforces LRU bounds, key isolation and owner eviction', () => {
  const cache = load('src/components/documents/pdf-cache.ts', {
    'expo-file-system': { File: class {}, Paths: { cache: '/tmp' } },
    'react-native': { Image: { resolveAssetSource: () => null }, Platform: { OS: 'android' } },
  });
  for (let i = 1; i <= 6; i++) {
    cache.setCachedPdf(cache.pdfCacheKey('u1', { id: `doc${i}`, storage_path: `u1/doc${i}.pdf` }), 'AQID', 3);
  }
  assert.equal(cache.getCachedPdf(cache.pdfCacheKey('u1', { id: 'doc1', storage_path: 'u1/doc1.pdf' })), undefined, 'oldest entry evicted at max 5');
  assert.equal(cache.getCachedPdf(cache.pdfCacheKey('u1', { id: 'doc6', storage_path: 'u1/doc6.pdf' })).size, 3);
  assert.notEqual(
    cache.pdfCacheKey('u1', { id: 'doc6', storage_path: 'u1/doc6.pdf', updated_at: 'v1' }),
    cache.pdfCacheKey('u1', { id: 'doc6', storage_path: 'u1/doc6.pdf', updated_at: 'v2' }),
  );
  cache.setCachedPdf(cache.pdfCacheKey('u2', { id: 'doc6', storage_path: 'u2/doc6.pdf' }), 'AQID', 3);
  cache.evictPdfCache('u1', 'doc6');
  assert.equal(cache.getCachedPdf(cache.pdfCacheKey('u1', { id: 'doc6', storage_path: 'u1/doc6.pdf' })), undefined);
  assert.equal(cache.getCachedPdf(cache.pdfCacheKey('u2', { id: 'doc6', storage_path: 'u2/doc6.pdf' })).size, 3, 'other accounts stay isolated');
  cache.clearPdfCache();
  assert.equal(cache.getCachedPdf(cache.pdfCacheKey('u2', { id: 'doc6', storage_path: 'u2/doc6.pdf' })), undefined);
});

test('PDF web renderer ignores rejected progress notifications and stops bridge reads after unmount', async () => {
  const originalFetch = global.fetch;
  const originalLocation = global.location;
  const cleanups = [];
  let opened = 0, destroyed = 0, progress = 0, failures = 0, reads = 0;
  let resolveLocal;
  const fakeDocument = { numPages: 1 };
  const PdfCanvas = load('src/components/documents/pdf-canvas.web.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: {
      useState: initial => [initial, () => {}],
      useRef: initial => ({ current: initial }),
      useEffect: effect => { const cleanup = effect(); if (cleanup) cleanups.push(cleanup); },
    },
    'pdfjs-dist/legacy/build/pdf.mjs': {
      getDocument: ({ data }) => {
        assert.deepEqual([...data], [1, 2, 3]); opened++;
        return { promise: Promise.resolve(fakeDocument), destroy: async () => { destroyed++; } };
      },
    },
    'pdfjs-dist/legacy/build/pdf.worker.mjs': {},
  }).default;
  const props = {
    url: 'https://example.invalid/synthetic.pdf', expectedSize: 3, density: 1,
    zoom: false, background: '#fff', color: '#111', accent: '#333',
    prepareLocal: () => new Promise(resolve => { resolveLocal = resolve; }),
    readChunk: async () => { reads++; return 'AQID'; },
    onProgress: async () => { progress++; throw new Error('Native view disposed'); },
    onReady: async () => {},
    onFailure: async () => { failures++; throw new Error('Native view disposed'); },
  };
  try {
    global.location = { protocol: 'https:' };
    global.fetch = async () => ({
      ok: true, headers: { get: () => '3' }, body: null,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    });
    PdfCanvas(props);
    await new Promise(setImmediate);
    assert.equal(opened, 1);
    assert.ok(progress >= 3);
    assert.equal(failures, 0, 'rejected UI notifications do not break PDF loading');
    cleanups.splice(0).forEach(cleanup => cleanup());
    assert.equal(destroyed, 1);

    global.location = { protocol: 'file:' };
    PdfCanvas(props);
    await new Promise(setImmediate);
    assert.ok(resolveLocal);
    cleanups.splice(0).forEach(cleanup => cleanup());
    resolveLocal({ encodedLength: 4, size: 3, chunkSize: 4 });
    await new Promise(setImmediate);
    assert.equal(reads, 0, 'an obsolete local transfer cannot start more native actions');
    assert.equal(opened, 1);
    assert.equal(failures, 0);
  } finally {
    cleanups.forEach(cleanup => cleanup());
    global.fetch = originalFetch;
    if (originalLocation === undefined) delete global.location;
    else global.location = originalLocation;
  }
});
test('synced family birthday changes replace only the automatic date and preserve manual events', () => {
  const dates=[{id:'date-f1',memberId:'f1',title:'Birthday',date:'2000-01-01'},{id:'manual',memberId:'f1',title:'School event',date:'2027-01-01'},{id:'date-f2',memberId:'f2',title:'Birthday',date:'2001-01-01'}];
  assert.deepEqual(family.datesForSyncedMember(dates,'f1',{id:'f1',birthday:'2000-02-02'}),[dates[1],{id:'date-f1',memberId:'f1',title:'Birthday',date:'2000-02-02'}]);
  assert.deepEqual(family.datesForSyncedMember(dates,'f1'),dates.slice(0,2));
});
