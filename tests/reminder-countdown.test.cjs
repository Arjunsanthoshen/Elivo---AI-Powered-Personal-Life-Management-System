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

test('dueCountdownLabel formats today, tomorrow, multi-day, overdue and completed accurately', () => {
  const today = remindersData.dayNumberFromIso('2026-12-24');
  assert.equal(remindersData.dueCountdownLabel(today, today), 'Due today');
  assert.equal(remindersData.dueCountdownLabel(today + 1, today), 'Due in 1 day');
  assert.equal(remindersData.dueCountdownLabel(today + 2, today), 'Due in 2 days');
  assert.equal(remindersData.dueCountdownLabel(today + 14, today), 'Due in 14 days');
  assert.equal(remindersData.dueCountdownLabel(today - 1, today), 'Overdue by 1 day');
  assert.equal(remindersData.dueCountdownLabel(today - 5, today), 'Overdue by 5 days');
  assert.equal(remindersData.dueCountdownLabel(today - 1, today, true), 'Completed');
});

test('groupReminders places tomorrow under Due Tomorrow instead of Due in 14 Days', () => {
  const today = remindersData.dayNumberFromIso('2026-12-24');
  const make = (id, offset, completed = false) => ({
    id, title: id, due: today + offset, icon: 'date', timing: 'None', notes: '', completed,
  });
  const grouped = remindersData.groupReminders([
    make('yesterday', -1),
    make('today', 0),
    make('tomorrow', 1),
    make('week', 5),
    make('month', 20),
    make('later', 45),
  ], false, today);
  const labels = grouped.map(([label]) => label);
  assert.deepEqual(labels, ['Overdue', 'Due Today', 'Due Tomorrow', 'Next 14 Days', 'Next 30 Days', 'Due Later']);
  assert.ok(!labels.includes('Due in 14 Days'));
});

test('Asia/Kolkata timezone boundaries do not shift calendar day differences', () => {
  // 2026-12-24 23:30 IST = 2026-12-24 18:00 UTC -> tomorrow (25th) is 1 day away.
  const lateIst = remindersData.dayNumberInTimeZone(new Date('2026-12-24T18:00:00Z'), 'Asia/Kolkata');
  assert.equal(remindersData.formatDate(lateIst), '24-12-2026');
  assert.equal(remindersData.dueCountdownLabel(remindersData.dayNumberFromIso('2026-12-25'), lateIst), 'Due in 1 day');

  // 2026-12-25 00:15 IST = 2026-12-24 18:45 UTC -> already the 25th in IST, even though UTC is still the 24th.
  const afterMidnightIst = remindersData.dayNumberInTimeZone(new Date('2026-12-24T18:45:00Z'), 'Asia/Kolkata');
  assert.equal(remindersData.formatDate(afterMidnightIst), '25-12-2026');
  assert.equal(remindersData.dueCountdownLabel(remindersData.dayNumberFromIso('2026-12-25'), afterMidnightIst), 'Due today');
  assert.equal(remindersData.dueCountdownLabel(remindersData.dayNumberFromIso('2026-12-24'), afterMidnightIst), 'Overdue by 1 day');

  // 2026-12-24 01:00 IST = 2026-12-23 19:30 UTC -> already the 24th in IST, so 25th is 1 day away (not 2).
  const earlyIst = remindersData.dayNumberInTimeZone(new Date('2026-12-23T19:30:00Z'), 'Asia/Kolkata');
  assert.equal(remindersData.formatDate(earlyIst), '24-12-2026');
  assert.equal(remindersData.dueCountdownLabel(remindersData.dayNumberFromIso('2026-12-25'), earlyIst), 'Due in 1 day');

  // Leap year validation on ISO parser.
  assert.equal(remindersData.dayNumberFromIso('2026-02-29'), null);
  assert.notEqual(remindersData.dayNumberFromIso('2024-02-29'), null);
});

test('Reminders screen displays exact countdown for tomorrow and EmptyState when empty', () => {
  const routes = [];
  let completed = false;
  let items = [{
    id: 'r1',
    title: 'Pay bill',
    due: remindersData.today() + 1,
    icon: 'card',
    timing: '1 day before due date',
    notes: '',
    completed: false,
  }];
  const RemindersScreen = load('src/app/(app)/reminders/index.tsx', {
    react: { useCallback: cb => cb, useState: initial => [initial, () => {}] },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': { router: { push: route => routes.push(route) }, useFocusEffect: () => {} },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Platform: { OS: 'android' }, Pressable: 'Pressable', View: 'View' },
    '@/components/button': { Button: 'Button' },
    '@/components/dashboard/controls': { Glyph: 'Glyph' },
    '@/components/empty-state': { EmptyState: 'EmptyState' },
    '@/components/module-screen': { Icon: 'Icon', icons: { add: 1 }, ModuleScreen: 'ModuleScreen', styles: { center: {}, row: {}, label: {} } },
    '@/components/reminders/data': remindersData,
    '@/components/reminders/notifications': { shouldShowNotificationWarning: () => false },
    '@/components/reminders/store': { useReminders: () => ({ items, completed, setCompleted: val => { completed = val; }, toggleComplete: async () => {}, togglingIds: new Set(), refresh: async () => {} }) },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Spacing: { one: 4, two: 8, three: 16 }, Typography: { caption: {}, compact: {}, input: {} } },
    '@/hooks/use-card-style': { useCardStyle: () => ({ borderRadius: 14 }) },
    '@/hooks/use-theme': { useTheme: () => ({ button: '#0f766e', onButton: '#fff', buttonGradient: '', summary: '#eee', divider: '#ddd', accent: '#0d9488', textSecondary: '#666' }) },
  }).default;

  let tree = RemindersScreen();
  const text = collectText(tree).join(' ');
  assert.match(text, /Due Tomorrow/);
  assert.match(text, /Due in 1 day/);
  assert.doesNotMatch(text, /Due in 14 Days/);

  items = [];
  tree = RemindersScreen();
  const emptyUpcoming = collectElements(tree).find(el => el.type === 'EmptyState');
  assert.ok(emptyUpcoming);
  assert.equal(emptyUpcoming.props.actionLabel, 'Add Reminder');
  emptyUpcoming.props.onAction();
  assert.deepEqual(routes, ['/reminders/details']);

  completed = true;
  tree = RemindersScreen();
  const emptyCompleted = collectElements(tree).find(el => el.type === 'EmptyState');
  assert.ok(emptyCompleted);
  assert.equal(emptyCompleted.props.actionLabel, 'View Upcoming');
  emptyCompleted.props.onAction();
  assert.equal(completed, false);
});

test('family reminder and overview screens render EmptyState linking to Important Dates', () => {
  const member = { id: 'fam-1', name: 'Asha' };
  const routes = [];
  const commonDeps = {
    react: { useState: initial => [initial, () => {}], useCallback: cb => cb },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': { router: { push: route => routes.push(route) }, useFocusEffect: () => {}, useLocalSearchParams: () => ({ id: 'fam-1' }) },
    'react-native': { Pressable: 'Pressable', View: 'View' },
    '@/components/empty-state': { EmptyState: 'EmptyState' },
    '@/components/family/store': { useFamily: () => ({ getMember: () => member, documentsForMember: () => [], healthForMember: () => [], remindersByMember: {}, remoteLoading: false, remoteError: undefined, refresh: async () => {} }) },
    '@/components/family/ui': { FamilyHero: 'FamilyHero', FamilyInfoCard: 'FamilyInfoCard', FamilyReminderCard: 'FamilyReminderCard', FamilyScreen: 'FamilyScreen', ProfileHeading: 'ProfileHeading', SimpleDetailModal: 'SimpleDetailModal' },
    '@/components/family/data': { memberAge: () => 12 },
    '@/components/documents/ui': { DocumentStatus: 'DocumentStatus' },
    '@/components/documents/vault': { useVault: () => ({ loading: false, error: undefined }) },
    '@/components/profile/trusted-items': { TrustedItems: 'TrustedItems' },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Spacing: { two: 8 }, Typography: { heading: {}, button: {}, link: {} } },
  };

  const FamilyReminders = load('src/app/(app)/family/[id]/reminders.tsx', commonDeps).default;
  const remindersTree = FamilyReminders();
  const empty1 = collectElements(remindersTree).find(el => el.type === 'EmptyState');
  assert.ok(empty1);
  assert.equal(empty1.props.actionLabel, 'Add Important Date');
  empty1.props.onAction();

  const FamilyOverview = load('src/app/(app)/family/[id].tsx', commonDeps).default;
  const overviewTree = FamilyOverview();
  const empty2 = collectElements(overviewTree).find(el => el.type === 'EmptyState');
  assert.ok(empty2);
  assert.equal(empty2.props.actionLabel, 'Add Important Date');
  empty2.props.onAction();

  assert.deepEqual(routes, [
    { pathname: '/family/[id]/dates', params: { id: 'fam-1' } },
    { pathname: '/family/[id]/dates', params: { id: 'fam-1' } },
  ]);
});
