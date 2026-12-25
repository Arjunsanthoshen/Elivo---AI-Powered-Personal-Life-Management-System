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
    if (node.props.headerRight) collectElements(node.props.headerRight, out);
  }
  return out;
}

function collectText(node, out = []) {
  if (node === null || node === undefined || typeof node === 'boolean') return out;
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, out);
    return out;
  }
  if (node.props?.children) collectText(node.props.children, out);
  return out;
}

const dateUtils = load('src/lib/date.ts');
const remindersData = load('src/components/reminders/data.ts', { '@/lib/date': dateUtils });
const theme = {
  button: '#0f766e',
  onButton: '#fff',
  buttonGradient: '',
  summary: '#eee',
  divider: '#ddd',
  accent: '#0d9488',
  text: '#111',
  textSecondary: '#666',
  icon: '#111',
  error: '#c00',
  success: '#0a0',
  warning: '#a60',
  input: '#fff',
  inputBorder: '#ccc',
  placeholder: '#666',
  card: '#fff',
  tile: '#eef',
  shadow: 'rgba(0,0,0,0.1)',
  backgroundSelected: '#e2e8f0',
  backgroundElement: '#f1f5f9',
  navigation: '#fff',
  scrim: 'rgba(0,0,0,0.4)',
};

test('Reminders screen uses compact hero, floating + FAB, no bottom shortcuts, and quick completion without navigating', async () => {
  const routes = [];
  const toggled = [];
  let shouldFail = false;
  let stateIndex = 0;
  const states = [undefined];
  const item = {
    id: 'r1',
    title: 'Renew Insurance',
    due: remindersData.today() + 2,
    icon: 'card',
    timing: '1 day before due date',
    notes: '',
    time: '14:30',
    completed: false,
    persisted: true,
  };

  const RemindersScreen = load('src/app/(app)/reminders/index.tsx', {
    react: {
      useCallback: cb => cb,
      useState: initial => {
        const i = stateIndex++;
        if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial;
        return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }];
      },
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': { router: { push: route => routes.push(route) }, useFocusEffect: () => {} },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Platform: { OS: 'android' }, Pressable: 'Pressable', View: 'View' },
    '@/components/button': { Button: 'Button' },
    '@/components/dashboard/controls': { Glyph: 'Glyph' },
    '@/components/empty-state': { EmptyState: 'EmptyState' },
    '@/components/module-screen': { Icon: 'Icon', icons: { add: 1, plus: 2, check: 3 }, ModuleScreen: 'ModuleScreen', styles: { center: {}, row: {}, label: {} } },
    '@/components/reminders/data': remindersData,
    '@/components/reminders/notifications': { shouldShowNotificationWarning: () => false },
    '@/components/reminders/store': {
      useReminders: () => ({
        items: [item],
        completed: false,
        setCompleted: () => {},
        toggleComplete: async target => {
          toggled.push(target.id);
          if (shouldFail) throw new Error('Network error');
        },
        togglingIds: new Set(),
        refresh: async () => {},
        loading: false,
        error: undefined,
        notificationsEnabled: true,
        notificationPermission: 'granted',
        notificationPermissionInfo: { state: 'granted', canAskAgain: true, isExpoGo: false },
        requestNotificationPermission: async () => ({}),
        openNotificationSettings: async () => true,
      }),
    },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Spacing: { one: 4, two: 8, three: 16 }, Typography: { caption: {}, compact: {}, input: {} } },
    '@/hooks/use-card-style': { useCardStyle: () => ({ borderRadius: 14 }) },
    '@/hooks/use-theme': { useTheme: () => theme },
  }).default;

  const render = () => { stateIndex = 0; return RemindersScreen(); };
  let tree = render();

  // Compact hero, floating + button, no footer button, no bottom shortcuts.
  assert.equal(tree.props.hero, 'reminders');
  assert.equal(tree.props.heroSize, 'compact');
  assert.equal(tree.props.footer, undefined);
  assert.ok(tree.props.floatingAction);
  const text = collectText(tree).join(' ');
  assert.doesNotMatch(text, /Detected Deadlines/);
  assert.doesNotMatch(text, /Consistency Check/);
  assert.doesNotMatch(text, /Add Reminder/);
  assert.match(text, /2:30 PM/);
  assert.doesNotMatch(text, /14:30/);

  // Floating + opens Add Reminder details flow.
  const fab = collectElements(tree.props.floatingAction).find(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'Add Reminder');
  assert.ok(fab);
  fab.props.onPress();
  assert.deepEqual(routes, ['/reminders/details']);

  // Quick completion checkbox calls toggleComplete without navigating to details.
  const checkbox = collectElements(tree).find(el => el.type === 'Pressable' && el.props.accessibilityRole === 'checkbox');
  assert.ok(checkbox);
  checkbox.props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(toggled, ['r1']);
  assert.deepEqual(routes, ['/reminders/details']);

  // Tapping the card body navigates to details.
  const cardBody = collectElements(tree).find(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'Renew Insurance');
  assert.ok(cardBody);
  cardBody.props.onPress();
  assert.deepEqual(routes, ['/reminders/details', { pathname: '/reminders/details', params: { id: 'r1' } }]);

  // Failure on toggle shows error alert inline.
  shouldFail = true;
  checkbox.props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  tree = render();
  assert.match(collectText(tree).join(' '), /Network error/);
});

test('NavigationDrawer includes Consistency Check shortcut linking to /reminders/consistency', () => {
  const navigated = [];
  const slots = [];
  let idx = 0;
  const { NavigationDrawer } = load('src/components/navigation-drawer.tsx', {
    react: {
      useRef: initial => { const i = idx++; if (!(i in slots)) slots[i] = { current: initial }; return slots[i]; },
      useState: initial => { const i = idx++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-image': { Image: 'Image' },
    'expo-router': {
      router: { dismissTo: p => navigated.push(p), navigate: p => navigated.push(p) },
      usePathname: () => '/reminders',
    },
    'react-native': {
      Animated: { Value: class { interpolate() { return 0; } }, timing: () => ({ start: cb => cb?.({ finished: true }) }), multiply: () => 0, View: 'AnimatedView' },
      Easing: { out: x => x, in: x => x, cubic: x => x, quad: x => x },
      Modal: 'Modal',
      Platform: { OS: 'android' },
      Pressable: 'Pressable',
      ScrollView: 'ScrollView',
      StyleSheet: { create: s => s, absoluteFill: {}, hairlineWidth: 1 },
      useWindowDimensions: () => ({ width: 400 }),
      View: 'View',
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/dashboard/controls': { Glyph: 'Glyph' },
    '@/components/profile/provider': { useProfile: () => ({ profile: { data: { name: 'Alex' } } }) },
    '@/components/dashboard/preferences': { usePreferences: () => ({ prefs: { avatar: 0 } }) },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/dashboard': { avatars: [1] },
    '@/constants/theme': { Controls: { height: 48 }, Spacing: { two: 8, three: 16, four: 24 }, Typography: { wordmark: {}, button: {}, caption: {}, compact: {}, link: {} } },
    '@/hooks/use-theme': { useTheme: () => theme },
  });

  const onCloseCalls = [];
  const tree = NavigationDrawer({ onClose: () => onCloseCalls.push(true), onHelp: () => {}, onLogout: () => {} });
  assert.ok(!collectElements(tree).some(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'Reminders'), 'Sidebar must not contain Reminders');
  assert.ok(!collectElements(tree).some(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'Help & Support'), 'Sidebar must not contain Help & Support');
  const consistencyItem = collectElements(tree).find(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'Consistency Check');
  assert.ok(consistencyItem, 'Sidebar must contain Consistency Check');
  consistencyItem.props.onPress();
  assert.deepEqual(navigated, ['/reminders/consistency']);
  assert.equal(onCloseCalls.length, 1);
});

function detailsHarness({ existing, params = {}, save = async () => {}, toggleComplete = async () => {}, remove = async () => {} }) {
  const routes = [];
  const slots = [];
  const refs = [];
  let stateIndex = 0;
  let refIndex = 0;
  const ReminderDetails = load('src/app/(app)/reminders/details.tsx', {
    react: {
      useState: initial => {
        const i = stateIndex++;
        if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
        return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
      },
      useRef: initial => {
        const i = refIndex++;
        if (!refs[i]) refs[i] = { current: initial };
        return refs[i];
      },
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': {
      router: { dismissTo: p => routes.push(p), back: () => routes.push('back'), canGoBack: () => false },
      useLocalSearchParams: () => params,
    },
    'react-native': {
      ActivityIndicator: 'ActivityIndicator',
      Keyboard: { dismiss: () => {} },
      Platform: { OS: 'android' },
      Pressable: 'Pressable',
      TextInput: 'TextInput',
      View: 'View',
    },
    '@/components/button': { Button: 'Button' },
    '@/components/dashboard/controls': { Dialog: 'Dialog', Glyph: 'Glyph' },
    '@/components/documents/file-type-icon': { FileTypeIcon: 'FileTypeIcon' },
    '@/components/documents/vault': { useVault: () => ({ files: [] }) },
    '@/components/module-screen': { Icon: 'Icon', ModuleScreen: 'ModuleScreen', styles: { center: {}, row: {}, label: {} } },
    '@/components/reminders/calendar': { Calendar: 'Calendar' },
    '@/components/reminders/data': remindersData,
    '@/components/reminders/store': {
      useReminders: () => ({
        items: existing ? [existing] : [],
        deadlines: [],
        save,
        toggleComplete,
        remove,
        notificationsEnabled: true,
        notificationPermission: 'granted',
        notificationPermissionInfo: { state: 'granted', canAskAgain: true, isExpoGo: false },
        requestNotificationPermission: async () => ({}),
        openNotificationSettings: async () => true,
      }),
    },
    '@/components/reminders/notifications': { shouldShowNotificationWarning: () => false },
    '@/components/reminders/time-picker': { ReminderTimePicker: 'ReminderTimePicker' },
    '@/components/reminders/ui': { openFile: () => {}, Options: 'Options', ReminderMenu: 'ReminderMenu', Row: 'Row' },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Spacing: { two: 8 }, Typography: { caption: {}, input: {}, compact: {} } },
    '@/hooks/use-card-style': { useCardStyle: () => ({ borderRadius: 14 }) },
    '@/hooks/use-theme': { useTheme: () => theme, useAppearance: () => ({ scheme: 'light' }) },
  }).default;

  return {
    render: () => { stateIndex = 0; refIndex = 0; return ReminderDetails(); },
    routes,
  };
}

test('ReminderDetails uses compact hero, floating tick Save FAB, and hides overflow menu for new reminders', async () => {
  const saved = [];
  const h = detailsHarness({ save: async item => { saved.push(item); } });
  let tree = h.render();

  assert.equal(tree.props.hero, 'details');
  assert.equal(tree.props.heroSize, 'compact');
  assert.equal(tree.props.headerRight, undefined);
  assert.equal(tree.props.footer, undefined);
  assert.equal(tree.props.floatingActionDisabled, true);

  const titleInput = collectElements(tree).find(el => el.type === 'TextInput' && el.props.accessibilityLabel === 'Title');
  titleInput.props.onChangeText('Doctor visit');
  tree = h.render();
  assert.equal(tree.props.floatingActionDisabled, false);

  const saveFab = collectElements(tree.props.floatingAction).find(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'Save reminder');
  assert.ok(saveFab);
  assert.ok(collectElements(saveFab).some(el => el.type === 'Icon' && el.props.name === 'check'));
  saveFab.props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].title, 'Doctor visit');
  assert.deepEqual(h.routes, ['/reminders']);
});

test('ReminderDetails three-dot menu supports Mark as Complete/Reopen and Delete confirmation', async () => {
  const toggled = [];
  const removed = [];
  const existing = {
    id: 'rem-1',
    title: 'Car service',
    due: remindersData.today() + 5,
    icon: 'car',
    timing: '1 day before due date',
    notes: '',
    completed: false,
    persisted: true,
  };
  const h = detailsHarness({
    existing,
    params: { id: 'rem-1' },
    toggleComplete: async item => { toggled.push(item.id); },
    remove: async item => { removed.push(item.id); },
  });
  let tree = h.render();

  // No large inline Delete button or checkbox inside screen body.
  assert.ok(!collectElements(tree).some(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'Delete Reminder'));
  assert.ok(!collectElements(tree).some(el => el.type === 'Pressable' && el.props.accessibilityRole === 'checkbox'));

  // Three-dot menu button opens ReminderMenu.
  const menuBtn = collectElements(tree.props.headerRight).find(el => el.type === 'Pressable' && el.props.accessibilityLabel === 'Reminder actions');
  assert.ok(menuBtn);
  menuBtn.props.onPress();
  tree = h.render();
  let menu = collectElements(tree).find(el => el.type === 'ReminderMenu');
  assert.equal(menu.props.visible, true);
  assert.equal(menu.props.completed, false);

  // Mark as Complete invokes toggleComplete and flips state.
  menu.props.select('toggleComplete');
  await new Promise(resolve => setImmediate(resolve));
  tree = h.render();
  assert.deepEqual(toggled, ['rem-1']);
  assert.match(collectText(tree).join(' '), /Marked as completed\./);
  menu = collectElements(tree).find(el => el.type === 'ReminderMenu');
  assert.equal(menu.props.completed, true);

  // Delete Reminder opens confirmation Dialog before removing.
  menu.props.select('delete');
  tree = h.render();
  const dialog = collectElements(tree).find(el => el.type === 'Dialog' && el.props.title === 'Delete Reminder?');
  assert.ok(dialog);
  assert.deepEqual(removed, []);
  const confirmBtn = collectElements(dialog).find(el => el.type === 'Button' && el.props.label === 'Confirm Deletion');
  confirmBtn.props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(removed, ['rem-1']);
  assert.deepEqual(h.routes, ['/reminders']);
});
