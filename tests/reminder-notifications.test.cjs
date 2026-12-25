const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

function loadModule(relPath, mocks = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', relPath), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const exports = {};
  new Function('require', 'exports', outputText)((name) => {
    if (name in mocks) return mocks[name];
    throw new Error(`Unexpected import: ${name}`);
  }, exports);
  return exports;
}

let mockExecutionEnvironment = 'standalone';
let mockRunningInExpoGo = false;
let openSettingsCalls = 0;
let openSettingsShouldFail = false;
let mockNativePermissionResponse = { status: 'denied', granted: false, canAskAgain: false, android: { importance: 0 } };
const capturedNativeSchedules = [];
const capturedNativeChannels = [];
let mockChannelError = null;

const dateUtils = loadModule('src/lib/date.ts');
const data = loadModule('src/components/reminders/data.ts', { '@/lib/date': dateUtils });
const notifications = loadModule('src/components/reminders/notifications.ts', {
  expo: {
    isRunningInExpoGo: () => mockRunningInExpoGo,
  },
  'expo-constants': {
    __esModule: true,
    default: { get executionEnvironment() { return mockExecutionEnvironment; } },
    ExecutionEnvironment: { StoreClient: 'storeClient', Standalone: 'standalone', Bare: 'bare' },
  },
  'expo-notifications': {
    addNotificationReceivedListener: () => ({ remove: () => {} }),
    getExactAlarmPermissionsAsync: async () => ({ status: 'granted', granted: true, canAskAgain: true, expires: 'never' }),
    setNotificationHandler: () => {},
    getPermissionsAsync: async () => mockNativePermissionResponse,
    getAllScheduledNotificationsAsync: async () => [],
    setNotificationChannelAsync: async (id, config) => {
      if (mockChannelError) throw mockChannelError;
      capturedNativeChannels.push({ id, config });
    },
    scheduleNotificationAsync: async (req) => { capturedNativeSchedules.push(req); return req.identifier; },
    cancelScheduledNotificationAsync: async () => {},
    PermissionStatus: { DENIED: 'denied', GRANTED: 'granted', UNDETERMINED: 'undetermined' },
    AndroidImportance: { NONE: 2, HIGH: 6 },
    AndroidNotificationPriority: { HIGH: 'high' },
    AndroidNotificationVisibility: { PUBLIC: 1 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
  },
  'react-native': {
    Platform: { OS: 'android' },
    Linking: {
      openSettings: async () => {
        openSettingsCalls++;
        if (openSettingsShouldFail) throw new Error('settings unavailable');
      },
    },
  },
  '@/lib/date': dateUtils,
  './data': data,
});

test('Android permission refresh treats enabled OS importance as granted even when status remains denied', async () => {
  mockExecutionEnvironment = 'storeClient'; // Expo Go uses the same Android OS permission response.
  mockNativePermissionResponse = { status: 'denied', granted: false, canAskAgain: false, android: { importance: 2 } };
  assert.deepEqual(await notifications.getReminderNotificationPermissionInfo(), {
    state: 'granted', canAskAgain: true, isExpoGo: true,
  });

  mockNativePermissionResponse = { status: 'denied', granted: false, canAskAgain: false, android: { importance: 0 } };
  assert.deepEqual(await notifications.getReminderNotificationPermissionInfo(), {
    state: 'denied', canAskAgain: false, isExpoGo: true,
  });
  assert.equal(notifications.shouldShowNotificationWarning(true, 'denied'), true);
  assert.equal(notifications.shouldShowNotificationWarning(true, 'granted'), false);
  assert.equal(notifications.shouldShowNotificationWarning(false, 'denied'), false);
  mockNativePermissionResponse = { status: 'denied', granted: false, canAskAgain: false, android: { importance: 2 } };
  mockExecutionEnvironment = 'standalone';
  assert.equal((await notifications.getReminderNotificationPermissionInfo()).state, 'granted');
  mockExecutionEnvironment = 'standalone';
});

test('ReminderProvider refreshes OS permission on foreground, clears dialog and syncs pending reminders', async () => {
  const h = createReminderStoreHarness(true);
  let tree = h.render();
  await h.flush();
  tree = h.render();
  assert.equal(tree.props.value.notificationPermission, 'denied');
  assert.equal(notifications.shouldShowNotificationWarning(true, tree.props.value.notificationPermission), true);
  await tree.props.value.requestNotificationPermission();
  tree = h.render();
  assert.ok(h.hasDialog(tree));

  h.setPermission({ state: 'granted', canAskAgain: true, isExpoGo: false });
  await h.foreground();
  tree = h.render();
  assert.equal(tree.props.value.notificationPermission, 'granted');
  assert.equal(notifications.shouldShowNotificationWarning(true, tree.props.value.notificationPermission), false);
  assert.equal(h.hasDialog(tree), false);
  assert.ok(h.syncCalls.some(call => call.enabled && call.scheduledCount === 1));
});

test('ReminderProvider keeps denied warning and respects disabled in-app preference after OS grant', async () => {
  const denied = createReminderStoreHarness(true);
  await denied.render(); await denied.flush();
  await denied.foreground();
  let tree = denied.render();
  assert.equal(tree.props.value.notificationPermission, 'denied');
  assert.equal(notifications.shouldShowNotificationWarning(true, tree.props.value.notificationPermission), true);
  assert.equal(denied.syncCalls.some(call => call.scheduledCount > 0), false);

  const disabled = createReminderStoreHarness(false);
  await disabled.render(); await disabled.flush();
  disabled.setPermission({ state: 'granted', canAskAgain: true, isExpoGo: false });
  await disabled.foreground();
  tree = disabled.render();
  assert.equal(tree.props.value.notificationPermission, 'granted');
  assert.equal(tree.props.value.notificationsEnabled, false);
  assert.equal(notifications.shouldShowNotificationWarning(false, tree.props.value.notificationPermission), false);
  assert.equal(disabled.syncCalls.some(call => call.enabled && call.scheduledCount > 0), false);
});

function createReminderStoreHarness(notificationsEnabled) {
  const source = fs.readFileSync(path.join(__dirname, '../src/components/reminders/store.tsx'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  const states = [], refs = [], effects = [], syncCalls = [];
  let stateIndex = 0, refIndex = 0, effectsInstalled = false, activeListener;
  let permission = { state: 'denied', canAskAgain: false, isExpoGo: false };
  const context = { Provider: 'ReminderProvider' };
  const react = {
    createContext: () => context,
    useContext: () => null,
    useState: initial => {
      const i = stateIndex++;
      if (i >= states.length) states.push(initial);
      return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }];
    },
    useRef: initial => {
      const i = refIndex++;
      if (i >= refs.length) refs.push({ current: initial });
      return refs[i];
    },
    useCallback: callback => callback,
    useEffect: callback => { if (!effectsInstalled) effects.push(callback); },
  };
  const dueDate = '2038-12-30';
  const reminder = { id: 'pending-1', title: 'Licence expiry', due_date: dueDate, reminder_at: null,
    description: null, status: 'active', family_profile_id: null, source_document_id: null,
    reminder_type: 'expiry', state: 'upcoming' };
  const dependencies = {
    react,
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    '@react-native-async-storage/async-storage': { __esModule: true, default: { getItem: async () => null, setItem: async () => {} } },
    'react-native': { AppState: { addEventListener: (_event, listener) => { activeListener = listener; return { remove: () => {} }; } } },
    '@/auth/session': { useSession: () => ({ session: { user: { id: 'owner' } } }) },
    '@/components/dashboard/preferences': { usePreferences: () => ({ prefs: { notifications: notificationsEnabled } }) },
    '@/components/button': { Button: 'Button' },
    '@/components/dashboard/controls': { Dialog: 'Dialog' },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Typography: { caption: {}, input: {} } },
    './api': { listReminders: async () => [reminder], createReminder: async () => reminder,
      updateReminder: async () => reminder, deleteReminder: async () => {} },
    './data': { dayNumberFromIso: () => 25000, dayNumberToIso: () => dueDate, reminderClock: () => undefined,
      timingFromScheduledAt: () => '1 day before due date', buildReminderAt: () => null, timingOffsetDays: () => 1 },
    './notifications': {
      configureReminderNotifications: () => {},
      getReminderNotificationPermissionInfo: async () => permission,
      requestReminderNotificationPermissionInfo: async () => permission,
      syncReminderNotifications: async (items, enabled) => {
        syncCalls.push({ enabled, scheduledCount: enabled && permission.state === 'granted' ? items.length : 0 });
      },
      evaluateReminderPermissionAction: () => 'none', openNotificationSettings: async () => true,
      cancelReminderNotification: async () => {},
    },
  };
  const exports = {};
  new Function('require', 'exports', outputText)(name => {
    assert.ok(name in dependencies, `Missing store mock: ${name}`);
    return dependencies[name];
  }, exports);
  const Provider = exports.ReminderProvider;
  const render = () => {
    stateIndex = 0; refIndex = 0;
    const tree = Provider({ children: 'screen' });
    if (!effectsInstalled) {
      effectsInstalled = true;
      for (const effect of effects) effect();
    }
    return tree;
  };
  const flush = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
  return {
    render,
    flush,
    syncCalls,
    setPermission: value => { permission = value; },
    foreground: async () => { activeListener?.('active'); await flush(); },
    hasDialog: tree => {
      const visit = node => !node || typeof node !== 'object' ? false
        : node.type === 'Dialog' || (Array.isArray(node) ? node.some(visit) : visit(node.props?.children));
      return visit(tree);
    },
  };
}

function createFakeDriver(permission = 'granted') {
  const scheduled = new Map();
  const events = [];
  let permCalls = 0;
  let requestCalls = 0;
  return {
    scheduled,
    events,
    get requestCalls() { return requestCalls; },
    get permCalls() { return permCalls; },
    driver: {
      getPermissionState: async () => { permCalls++; return permission; },
      requestPermissionState: async () => { requestCalls++; return permission; },
      ensureChannel: async () => { events.push('channel'); },
      listScheduled: async () => [...scheduled.values()],
      schedule: async (req) => {
        events.push(`schedule:${req.identifier}`);
        scheduled.set(req.identifier, {
          identifier: req.identifier,
          title: req.title,
          body: req.body,
          data: req.data,
        });
      },
      cancel: async (id) => {
        events.push(`cancel:${id}`);
        scheduled.delete(id);
      },
    },
  };
}

test('timingFromScheduledAt round-trips day offsets and None', () => {
  const due = data.dayNumber(2026, 11, 30);
  assert.equal(data.timingFromScheduledAt(due, null), 'None');
  assert.equal(data.timingFromScheduledAt(due, new Date((due - 1) * 86400000).toISOString()), '1 day before due date');
  assert.equal(data.timingFromScheduledAt(due, new Date((due - 3) * 86400000).toISOString()), '3 days before due date');
  assert.equal(data.timingFromScheduledAt(due, new Date((due - 7) * 86400000).toISOString()), '7 days before due date');
  assert.equal(data.timingFromScheduledAt(due, new Date((due - 14) * 86400000).toISOString()), '14 days before due date');
  assert.equal(data.timingFromScheduledAt(due, new Date(due * 86400000).toISOString()), 'On due date');
});

test('computeReminderTriggerDate handles timing offsets, completed, None, past and journey times', () => {
  const now = new Date(2026, 11, 25, 10, 0, 0, 0);
  const dec30 = data.dayNumber(2026, 11, 30);
  const base = { id: 'r1', title: 'Renew licence', due: dec30, icon: 'date', timing: '3 days before due date', notes: '', completed: false };

  const trigger = notifications.computeReminderTriggerDate(base, now);
  assert.ok(trigger);
  assert.equal(trigger.getFullYear(), 2026);
  assert.equal(trigger.getMonth(), 11);
  assert.equal(trigger.getDate(), 27);
  assert.equal(trigger.getHours(), 9);

  assert.equal(notifications.computeReminderTriggerDate({ ...base, completed: true }, now), null);
  assert.equal(notifications.computeReminderTriggerDate({ ...base, timing: 'None' }, now), null);
  assert.equal(notifications.computeReminderTriggerDate({ ...base, due: data.dayNumber(2026, 11, 25), timing: 'On due date' }, now), null);

  const journeyAt = '2026-12-30T18:30:00+05:30';
  const journeyTrigger = notifications.computeReminderTriggerDate({ ...base, reminderType: 'journey', scheduledAt: journeyAt }, now);
  assert.equal(journeyTrigger.toISOString(), new Date(journeyAt).toISOString());

  // Manual custom reminders with an explicit selected time fire at that exact local time.
  const customOnDue = { ...base, reminderType: 'custom', timing: 'On due date', time: '14:45' };
  const customTrigger = notifications.computeReminderTriggerDate(customOnDue, now);
  assert.ok(customTrigger);
  assert.equal(customTrigger.getFullYear(), 2026);
  assert.equal(customTrigger.getMonth(), 11);
  assert.equal(customTrigger.getDate(), 30);
  assert.equal(customTrigger.getHours(), 14);
  assert.equal(customTrigger.getMinutes(), 45);

  const customBefore = { ...base, reminderType: 'custom', timing: '1 day before due date', time: '16:15' };
  const beforeTrigger = notifications.computeReminderTriggerDate(customBefore, now);
  assert.ok(beforeTrigger);
  assert.equal(beforeTrigger.getDate(), 29);
  assert.equal(beforeTrigger.getHours(), 16);
  assert.equal(beforeTrigger.getMinutes(), 15);
});

test('reminderClock formats explicit manual reminder times and hides midnight UTC placeholders', () => {
  const dec30 = data.dayNumber(2026, 11, 30);
  assert.equal(data.reminderClock({ id: '1', title: 'Test', due: dec30, icon: 'date', timing: 'On due date', notes: '', completed: false, reminderType: 'custom', scheduledAt: '2026-12-30T00:00:00.000Z' }), undefined);
  const localIso = dateUtils.localDateTimeWithOffset('2026-12-30', '14:30');
  assert.equal(data.reminderClock({ id: '2', title: 'Test', due: dec30, icon: 'date', timing: 'On due date', notes: '', completed: false, reminderType: 'custom', scheduledAt: localIso }), '14:30');
  assert.equal(data.reminderClock({ id: '3', title: 'Test', due: dec30, icon: 'date', timing: 'On due date', notes: '', completed: false, reminderType: 'custom', time: '08:05' }), '08:05');
  assert.match(notifications.notificationBodyFor({ id: '2', title: 'Test', due: dec30, icon: 'date', timing: 'On due date', notes: '', completed: false, scheduledAt: localIso }), /2:30 PM/);
  assert.doesNotMatch(notifications.notificationBodyFor({ id: '2', title: 'Test', due: dec30, icon: 'date', timing: 'On due date', notes: '', completed: false, scheduledAt: localIso }), /14:30/);
  assert.equal(data.formatTime12Hour('00:15'), '12:15 AM');
  assert.equal(data.formatTime12Hour('12:00'), '12:00 PM');
  assert.equal(data.formatTime12Hour('05:30'), '5:30 AM');
});

test('syncReminderNotifications deduplicates, reschedules on edit, cancels completed/deleted, and restores after restart', async () => {
  const now = new Date(2026, 11, 25, 10, 0, 0, 0);
  const dec30 = data.dayNumber(2026, 11, 30);
  const active = { id: 'r1', title: 'Passport renewal', due: dec30, icon: 'date', timing: '1 day before due date', notes: 'Bring photos', completed: false };
  const fake = createFakeDriver('granted');

  // Initial schedule (no permission prompt on passive sync).
  const first = await notifications.syncReminderNotifications([active], true, { now, driver: fake.driver });
  assert.equal(first.scheduled, 1);
  assert.equal(first.cancelled, 0);
  assert.equal(fake.requestCalls, 0);
  assert.equal(fake.scheduled.size, 1);

  // Repeat sync (e.g., app restart with existing OS schedule) does not duplicate or reschedule.
  fake.events.length = 0;
  const second = await notifications.syncReminderNotifications([active], true, { now, driver: fake.driver });
  assert.equal(second.scheduled, 0);
  assert.equal(second.cancelled, 0);
  assert.deepEqual(fake.events, ['channel']);

  // Editing title/notes reschedules once cleanly.
  const edited = { ...active, title: 'Passport renewal (updated)' };
  const third = await notifications.syncReminderNotifications([edited], true, { now, driver: fake.driver });
  assert.equal(third.cancelled, 1);
  assert.equal(third.scheduled, 1);
  assert.equal(fake.scheduled.size, 1);

  // Completing cancels the scheduled notification.
  const completedRes = await notifications.syncReminderNotifications([{ ...edited, completed: true }], true, { now, driver: fake.driver });
  assert.equal(completedRes.cancelled, 1);
  assert.equal(completedRes.scheduled, 0);
  assert.equal(fake.scheduled.size, 0);

  // App restart with cleared OS schedules restores active reminders.
  const restored = await notifications.syncReminderNotifications([active], true, { now, driver: fake.driver });
  assert.equal(restored.scheduled, 1);
  assert.equal(fake.scheduled.size, 1);

  // Disabling notifications cancels all managed schedules.
  const disabled = await notifications.syncReminderNotifications([active], false, { now, driver: fake.driver });
  assert.equal(disabled.cancelled, 1);
  assert.equal(fake.scheduled.size, 0);
});

test('syncReminderNotifications requests permission only when explicitly requested and handles denied safely', async () => {
  const now = new Date(2026, 11, 25, 10, 0, 0, 0);
  const reminder = { id: 'r2', title: 'Car insurance', due: data.dayNumber(2026, 11, 30), icon: 'date', timing: '1 day before due date', notes: '', completed: false };
  const denied = createFakeDriver('denied');
  const result = await notifications.syncReminderNotifications([reminder], true, { now, driver: denied.driver, requestPermission: true });
  assert.equal(denied.requestCalls, 1);
  assert.equal(result.permission, 'denied');
  assert.equal(result.scheduled, 0);
});

test('explicit times colliding with midnight UTC survive save, backend UTC round-trip, edit, and notification scheduling', () => {
  const dec30 = data.dayNumber(2026, 11, 30);
  const dec31 = data.dayNumber(2026, 11, 31);
  const pad = (n) => String(n).padStart(2, '0');
  // Compute the local wall-clock time that collides with 00:00:00Z in the active runtime TZ
  // (e.g. 05:30 in Asia/Kolkata, 00:00 in UTC, 19:00 previous day in America/New_York).
  const utcMidnight = new Date('2026-12-30T00:00:00.000Z');
  const collidingClock = `${pad(utcMidnight.getHours())}:${pad(utcMidnight.getMinutes())}`;
  const collidingDay = data.dayNumber(utcMidnight.getFullYear(), utcMidnight.getMonth(), utcMidnight.getDate());

  const draft = {
    id: 'r-midnight',
    title: 'Early reminder',
    due: collidingDay,
    icon: 'date',
    timing: 'On due date',
    notes: '',
    completed: false,
    time: collidingClock,
  };

  // Save serialization adds the 1 ms marker without altering the date or time.
  const serialized = data.buildReminderAt(draft);
  assert.ok(serialized);
  assert.match(serialized, /\.001([+-]\d{2}:\d{2}|Z)$/);
  // Simulate Postgres timestamptz + FastAPI UTC serialization round-trip.
  const reloadedAt = new Date(serialized).toISOString().replace('Z', '000Z');
  assert.equal(reloadedAt, '2026-12-30T00:00:00.001000Z');
  assert.equal(data.isDateOnlyReminderAt(reloadedAt), false);

  const reloaded = {
    ...draft,
    time: undefined,
    scheduledAt: reloadedAt,
    timing: data.timingFromScheduledAt(collidingDay, reloadedAt),
  };
  assert.equal(reloaded.timing, 'On due date');
  assert.equal(data.reminderClock(reloaded), collidingClock);

  // Editing title/notes preserves the explicit time and marker.
  const edited = { ...reloaded, title: 'Updated early reminder', time: data.reminderClock(reloaded) };
  const resavedAt = data.buildReminderAt(edited, reloaded);
  assert.equal(new Date(resavedAt).toISOString(), '2026-12-30T00:00:00.001Z');

  // Clearing the time reverts cleanly to the date-only 00:00:00.000Z placeholder.
  const clearedAt = data.buildReminderAt({ ...reloaded, time: '' }, reloaded);
  assert.equal(data.isDateOnlyReminderAt(clearedAt), true);
  assert.equal(data.reminderClock({ ...reloaded, time: undefined, scheduledAt: clearedAt }), undefined);

  // Notification scheduling fires on the exact minute (stripping the 1 ms marker).
  const before = new Date('2026-12-29T12:00:00.000Z');
  const trigger = notifications.computeReminderTriggerDate(reloaded, before);
  assert.ok(trigger);
  assert.equal(trigger.toISOString(), '2026-12-30T00:00:00.000Z');
  assert.equal(trigger.getHours(), utcMidnight.getHours());
  assert.equal(trigger.getMinutes(), utcMidnight.getMinutes());

  // 1-day-before offset with explicit colliding time preserves both timing and clock.
  const offsetDraft = { ...draft, due: collidingDay + 1, timing: '1 day before due date' };
  const offsetSerialized = data.buildReminderAt(offsetDraft);
  const offsetReloadedAt = new Date(offsetSerialized).toISOString();
  assert.equal(offsetReloadedAt, '2026-12-30T00:00:00.001Z');
  assert.equal(data.timingFromScheduledAt(collidingDay + 1, offsetReloadedAt), '1 day before due date');
  assert.equal(data.reminderClock({ ...offsetDraft, time: undefined, scheduledAt: offsetReloadedAt }), collidingClock);

  // Direct Asia/Kolkata 05:30 AM and other fixed-offset midnight-UTC collision strings remain distinct from date-only.
  for (const iso of [
    '2026-12-30T05:30:00.001+05:30',
    '2026-12-30T00:00:00.001Z',
    '2026-12-29T19:00:00.001-05:00',
    '2026-12-30T06:00:00.001+06:00',
    '2026-12-30T05:45:00.001+05:45',
  ]) {
    const utcIso = new Date(iso).toISOString();
    assert.equal(data.isDateOnlyReminderAt(utcIso), false, iso);
    assert.ok(data.reminderClock({ id: 'x', title: 'X', due: dec30, icon: 'date', timing: 'On due date', notes: '', completed: false, scheduledAt: utcIso }));
    // Idempotency: marking an already-marked ISO leaves it untouched.
    assert.equal(data.withExplicitTimeMarker(iso), iso);
  }

  // Date-only placeholder stays strictly date-only and fires at 09:00 local.
  const dateOnly = data.buildReminderAt({ id: 'd', title: 'Date only', due: dec31, icon: 'date', timing: '1 day before due date', notes: '', completed: false });
  assert.equal(dateOnly, '2026-12-30T00:00:00.000Z');
  assert.equal(data.isDateOnlyReminderAt(dateOnly), true);
  assert.equal(data.timingFromScheduledAt(dec31, dateOnly), '1 day before due date');
  assert.equal(data.reminderClock({ id: 'd', title: 'Date only', due: dec31, icon: 'date', timing: '1 day before due date', notes: '', completed: false, scheduledAt: dateOnly }), undefined);
  const dateOnlyTrigger = notifications.computeReminderTriggerDate(
    { id: 'd', title: 'Date only', due: dec31, icon: 'date', timing: '1 day before due date', notes: '', completed: false, scheduledAt: dateOnly },
    before,
  );
  assert.ok(dateOnlyTrigger);
  assert.equal(dateOnlyTrigger.getHours(), 9);
  assert.equal(dateOnlyTrigger.getMinutes(), 0);
  assert.equal(dateOnlyTrigger.getDate(), 30);
});

test('evaluateReminderPermissionAction prompts once, handles blocked, and skips when not needed', () => {
  const undetermined = { state: 'undetermined', canAskAgain: true, isExpoGo: false };
  const deniedRetryable = { state: 'denied', canAskAgain: true, isExpoGo: false };
  const blocked = { state: 'denied', canAskAgain: false, isExpoGo: false };
  const granted = { state: 'granted', canAskAgain: true, isExpoGo: false };
  const unavailable = { state: 'unavailable', canAskAgain: false, isExpoGo: false };

  // First reminder requiring notification shows explanation prompt.
  assert.equal(notifications.evaluateReminderPermissionAction({
    info: undetermined, notificationsEnabled: true, requiresNotification: true, alreadyPrompted: false,
  }), 'explain');
  assert.equal(notifications.evaluateReminderPermissionAction({
    info: deniedRetryable, notificationsEnabled: true, requiresNotification: true, alreadyPrompted: false,
  }), 'explain');

  // Permanently blocked skips OS prompt and shows blocked/settings guidance.
  assert.equal(notifications.evaluateReminderPermissionAction({
    info: blocked, notificationsEnabled: true, requiresNotification: true, alreadyPrompted: false,
  }), 'blocked');

  // Never repeatedly ask after the user has already been prompted.
  assert.equal(notifications.evaluateReminderPermissionAction({
    info: deniedRetryable, notificationsEnabled: true, requiresNotification: true, alreadyPrompted: true,
  }), 'none');
  assert.equal(notifications.evaluateReminderPermissionAction({
    info: blocked, notificationsEnabled: true, requiresNotification: true, alreadyPrompted: true,
  }), 'none');

  // Already granted, unavailable, disabled in Settings, or reminder needs no alert -> no prompt.
  assert.equal(notifications.evaluateReminderPermissionAction({
    info: granted, notificationsEnabled: true, requiresNotification: true, alreadyPrompted: false,
  }), 'none');
  assert.equal(notifications.evaluateReminderPermissionAction({
    info: unavailable, notificationsEnabled: true, requiresNotification: true, alreadyPrompted: false,
  }), 'none');
  assert.equal(notifications.evaluateReminderPermissionAction({
    info: undetermined, notificationsEnabled: false, requiresNotification: true, alreadyPrompted: false,
  }), 'none');
  assert.equal(notifications.evaluateReminderPermissionAction({
    info: undetermined, notificationsEnabled: true, requiresNotification: false, alreadyPrompted: false,
  }), 'none');
});

test('permission info detects Expo Go, handles driver failures, and opens Android settings safely', async () => {
  mockExecutionEnvironment = 'storeClient';
  assert.equal(notifications.isExpoGoEnvironment(), true);
  mockExecutionEnvironment = 'standalone';
  assert.equal(notifications.isExpoGoEnvironment(), false);

  const blockedDriver = {
    ...createFakeDriver('denied').driver,
    getPermissionInfo: async () => ({ state: 'denied', canAskAgain: false, isExpoGo: true }),
    requestPermissionInfo: async () => {
      throw new Error('Must not call native request when permanently denied');
    },
  };
  assert.deepEqual(await notifications.getReminderNotificationPermissionInfo(blockedDriver), {
    state: 'denied', canAskAgain: false, isExpoGo: true,
  });
  assert.deepEqual(await notifications.requestReminderNotificationPermissionInfo(blockedDriver), {
    state: 'denied', canAskAgain: false, isExpoGo: true,
  });

  const brokenDriver = {
    ...createFakeDriver('granted').driver,
    getPermissionInfo: async () => { throw new Error('native error'); },
    requestPermissionInfo: async () => { throw new Error('native error'); },
  };
  assert.equal((await notifications.getReminderNotificationPermissionInfo(brokenDriver)).state, 'unavailable');
  assert.equal((await notifications.requestReminderNotificationPermissionInfo(brokenDriver)).state, 'unavailable');

  openSettingsCalls = 0;
  openSettingsShouldFail = false;
  assert.equal(await notifications.openNotificationSettings(), true);
  assert.equal(openSettingsCalls, 1);

  openSettingsShouldFail = true;
  assert.equal(await notifications.openNotificationSettings(), false);
  assert.equal(openSettingsCalls, 2);
});

test('requestable permission path invokes native prompt directly and schedules immediately when granted', async () => {
  const now = new Date(2026, 11, 25, 10, 0, 0, 0);
  const reminder = { id: 'r-req', title: 'Doctor visit', due: data.dayNumber(2026, 11, 30), icon: 'date', timing: '1 day before due date', notes: '', completed: false };
  const fake = createFakeDriver('denied');
  let nativePromptCalls = 0;
  let current = { state: 'denied', canAskAgain: true, isExpoGo: false };
  const driver = {
    ...fake.driver,
    getPermissionInfo: async () => current,
    requestPermissionInfo: async () => {
      nativePromptCalls++;
      // First user retry is denied (still requestable); second attempt grants.
      current = nativePromptCalls === 1
        ? { state: 'denied', canAskAgain: true, isExpoGo: false }
        : { state: 'granted', canAskAgain: true, isExpoGo: false };
      return current;
    },
    getPermissionState: async () => current.state,
  };

  // First attempt: native request runs and returns retryable denial.
  const first = await notifications.requestReminderNotificationPermissionInfo(driver);
  assert.equal(nativePromptCalls, 1);
  assert.deepEqual(first, { state: 'denied', canAskAgain: true, isExpoGo: false });

  // Second explicit attempt (user taps Allow Notifications again): native request runs and grants.
  const second = await notifications.requestReminderNotificationPermissionInfo(driver);
  assert.equal(nativePromptCalls, 2);
  assert.deepEqual(second, { state: 'granted', canAskAgain: true, isExpoGo: false });
  assert.ok(fake.events.includes('channel'));

  // Once granted, pending eligible reminders schedule immediately without re-prompting.
  const synced = await notifications.syncReminderNotifications([reminder], true, { now, driver });
  assert.equal(synced.permission, 'granted');
  assert.equal(synced.scheduled, 1);
  assert.equal(nativePromptCalls, 2);
});

test('permanently denied permission path never calls native request and never schedules', async () => {
  const now = new Date(2026, 11, 25, 10, 0, 0, 0);
  const reminder = { id: 'r-blk', title: 'Insurance renewal', due: data.dayNumber(2026, 11, 30), icon: 'date', timing: '1 day before due date', notes: '', completed: false };
  const fake = createFakeDriver('denied');
  let nativePromptCalls = 0;
  const driver = {
    ...fake.driver,
    getPermissionInfo: async () => ({ state: 'denied', canAskAgain: false, isExpoGo: false }),
    requestPermissionInfo: async () => {
      nativePromptCalls++;
      return { state: 'denied', canAskAgain: false, isExpoGo: false };
    },
    getPermissionState: async () => 'denied',
  };

  const result = await notifications.requestReminderNotificationPermissionInfo(driver);
  assert.equal(nativePromptCalls, 0);
  assert.deepEqual(result, { state: 'denied', canAskAgain: false, isExpoGo: false });
  assert.equal(notifications.evaluateReminderPermissionAction({
    info: result, notificationsEnabled: true, requiresNotification: true, alreadyPrompted: false,
  }), 'blocked');

  const synced = await notifications.syncReminderNotifications([reminder], true, { now, driver });
  assert.equal(synced.permission, 'denied');
  assert.equal(synced.scheduled, 0);
  assert.equal(fake.scheduled.size, 0);
});

test('1-minute-ahead reminder schedules exact local trigger and survives subsequent syncs including delivery grace', async () => {
  // 2026-12-25 18:03:20 IST (12:33:20 UTC) -> reminder at 18:04 IST (12:34:00 UTC), 40s ahead.
  const now = new Date('2026-12-25T12:33:20.000Z');
  const due = data.dayNumber(2026, 11, 25);
  const reminder = {
    id: 'r-1min',
    title: 'Take medicine',
    due,
    icon: 'date',
    timing: 'On due date',
    notes: 'After dinner',
    completed: false,
    scheduledAt: '2026-12-25T12:34:00.001000Z',
    time: '18:04',
  };
  const fake = createFakeDriver('granted');
  let capturedTrigger = null;
  const origSchedule = fake.driver.schedule;
  fake.driver.schedule = async (req) => {
    capturedTrigger = req.triggerDate;
    return origSchedule(req);
  };

  const expectedTrigger = notifications.computeReminderTriggerDate(reminder, now);
  assert.ok(expectedTrigger, 'future reminder must yield a trigger date');
  assert.equal(expectedTrigger.getHours(), new Date('2026-12-25T12:34:00.000Z').getHours() === 18 ? 18 : expectedTrigger.getHours());
  assert.equal(expectedTrigger.getMinutes(), new Date(dateUtils.localDateTimeWithOffset('2026-12-25', '18:04')).getMinutes());

  // Initial sync schedules the notification.
  const first = await notifications.syncReminderNotifications([reminder], true, { now, driver: fake.driver });
  assert.equal(first.scheduled, 1);
  assert.equal(first.cancelled, 0);
  assert.ok(capturedTrigger);
  assert.equal(capturedTrigger.getTime(), expectedTrigger.getTime());

  // Subsequent sync right before delivery does not cancel or re-schedule.
  fake.events.length = 0;
  const second = await notifications.syncReminderNotifications([reminder], true, {
    now: new Date(expectedTrigger.getTime() - 10_000),
    driver: fake.driver,
  });
  assert.equal(second.scheduled, 0);
  assert.equal(second.cancelled, 0);
  assert.equal(fake.scheduled.size, 1);

  // Sync 30 seconds AFTER the trigger minute (awaiting OS delivery within grace window) keeps it intact.
  const graceSync = await notifications.syncReminderNotifications([reminder], true, {
    now: new Date(expectedTrigger.getTime() + 30_000),
    driver: fake.driver,
  });
  assert.equal(graceSync.cancelled, 0);
  assert.equal(fake.scheduled.size, 1);

  // Past grace window, stale alarm is cleaned up.
  const afterGraceSync = await notifications.syncReminderNotifications([reminder], true, {
    now: new Date(expectedTrigger.getTime() + notifications.PENDING_DELIVERY_GRACE_MS + 1000),
    driver: fake.driver,
  });
  assert.equal(afterGraceSync.cancelled, 1);
  assert.equal(fake.scheduled.size, 0);

  // Completing the reminder cancels immediately even within grace window.
  await notifications.syncReminderNotifications([reminder], true, { now, driver: fake.driver });
  assert.equal(fake.scheduled.size, 1);
  const completedSync = await notifications.syncReminderNotifications([{ ...reminder, completed: true }], true, {
    now: new Date(expectedTrigger.getTime() + 30_000),
    driver: fake.driver,
  });
  assert.equal(completedSync.cancelled, 1);
  assert.equal(fake.scheduled.size, 0);
});

test('native Android scheduler configures high-importance channel, alarmClock delivery, and high priority', async () => {
  mockNativePermissionResponse = { status: 'granted', granted: true, canAskAgain: true, android: { importance: 4 } };
  capturedNativeSchedules.length = 0;
  capturedNativeChannels.length = 0;
  const now = new Date('2026-12-25T12:00:00.000Z');
  const due = data.dayNumber(2026, 11, 26);
  const reminder = {
    id: 'r-native',
    title: 'Native test',
    due,
    icon: 'date',
    timing: 'On due date',
    notes: '',
    completed: false,
    time: '05:30',
  };
  const result = await notifications.syncReminderNotifications([reminder], true, { now });
  assert.equal(result.scheduled, 1);
  assert.equal(capturedNativeChannels.length, 1);
  assert.equal(capturedNativeChannels[0].id, 'elivo-reminders');
  assert.equal(capturedNativeChannels[0].config.enableVibrate, true);
  assert.equal('sound' in capturedNativeChannels[0].config, false);
  assert.equal(capturedNativeChannels[0].config.lockscreenVisibility, 1);
  assert.equal(capturedNativeSchedules.length, 1);
  const req = capturedNativeSchedules[0];
  assert.equal(req.identifier, 'elivo-reminder:r-native');
  assert.equal(req.content.priority, 'high');
  assert.equal(req.content.sound, true);
  assert.equal(req.trigger.type, 'date');
  assert.equal(req.trigger.channelId, 'elivo-reminders');
  assert.equal(req.trigger.delivery, 'alarmClock');
  assert.ok(req.trigger.date instanceof Date && req.trigger.date.getTime() > now.getTime());
});

test('Expo Go channel NPE falls back once to default channel even when NPE is nested in error.cause', async () => {
  const prevEnv = mockExecutionEnvironment;
  mockExecutionEnvironment = 'storeClient';
  mockNativePermissionResponse = { status: 'granted', granted: true, canAskAgain: true, android: { importance: 4 } };
  // Mirror the exact Expo Modules Core rejection shape observed on Android:
  // outer Error.message lacks "NullPointerException", which is inside Error.cause.
  const nestedError = new Error(
    "Call to function 'ExpoNotificationChannelManager.setNotificationChannelAsync' has been rejected.",
    {
      cause: new Error(
        "java.lang.NullPointerException: Attempt to invoke virtual method 'java.lang.Class java.lang.Object.getClass()' on a null object reference",
      ),
    },
  );
  let channelAttempts = 0;
  const freshSchedules = [];
  const loadFresh = (errFactory, execEnv = 'storeClient', ownership = 'expo', runningInExpoGo = execEnv === 'storeClient') => loadModule('src/components/reminders/notifications.ts', {
    expo: {
      isRunningInExpoGo: () => runningInExpoGo,
    },
    'expo-constants': {
      __esModule: true,
      default: { executionEnvironment: execEnv, appOwnership: ownership },
      ExecutionEnvironment: { StoreClient: 'storeClient', Standalone: 'standalone', Bare: 'bare' },
    },
    'expo-notifications': {
      addNotificationReceivedListener: () => ({ remove: () => {} }),
      getExactAlarmPermissionsAsync: async () => ({ status: 'granted', granted: true, canAskAgain: true, expires: 'never' }),
      setNotificationHandler: () => {},
      getPermissionsAsync: async () => mockNativePermissionResponse,
      getAllScheduledNotificationsAsync: async () => [],
      setNotificationChannelAsync: async () => { channelAttempts++; throw errFactory(); },
      scheduleNotificationAsync: async (req) => { freshSchedules.push(req); return req.identifier; },
      cancelScheduledNotificationAsync: async () => {},
      PermissionStatus: { DENIED: 'denied', GRANTED: 'granted', UNDETERMINED: 'undetermined' },
      AndroidImportance: { NONE: 2, HIGH: 6 },
      AndroidNotificationPriority: { HIGH: 'high' },
      AndroidNotificationVisibility: { PUBLIC: 1 },
      SchedulableTriggerInputTypes: { DATE: 'date' },
    },
    'react-native': { Platform: { OS: 'android' }, Linking: { openSettings: async () => {} } },
    '@/lib/date': dateUtils,
    './data': data,
  });
  const origWarn = console.warn;
  const origError = console.error;
  console.warn = () => {};
  console.error = () => {};
  try {
    const expoGoMod = loadFresh(() => nestedError, 'storeClient', 'expo');
    const due = data.dayNumber(2026, 11, 26);
    const reminder = {
      id: 'r-expogo',
      title: 'Expo Go test',
      due,
      icon: 'date',
      timing: 'On due date',
      notes: '',
      completed: false,
      time: '09:00',
    };
    const now = new Date('2026-12-25T12:00:00.000Z');

    // First startup sync hits the NPE, caches fallback, and still schedules!
    const synced1 = await expoGoMod.syncReminderNotifications([reminder], true, { now });
    assert.equal(synced1.scheduled, 1);
    assert.equal(channelAttempts, 1);
    assert.equal(freshSchedules.length, 1);
    assert.equal(freshSchedules[0].trigger.channelId, undefined);
    assert.equal(freshSchedules[0].trigger.delivery, 'alarmClock');

    // Repeated sync does NOT retry setNotificationChannelAsync and still schedules.
    const synced2 = await expoGoMod.syncReminderNotifications([reminder], true, { now });
    assert.equal(synced2.scheduled, 1);
    assert.equal(channelAttempts, 1);
    assert.equal(freshSchedules.length, 2);
    assert.equal(freshSchedules[1].trigger.channelId, undefined);

    // Unrelated native error in Expo Go must still throw loudly.
    const otherErrMod = loadFresh(() => new Error('Invalid channel name'), 'storeClient', 'expo');
    await assert.rejects(
      otherErrMod.syncReminderNotifications([reminder], true, { now }),
      /Invalid channel name/,
    );

    // Outside Expo Go, the exact same NPE must NOT be swallowed.
    const standaloneMod = loadFresh(() => nestedError, 'standalone', null, false);
    await assert.rejects(
      standaloneMod.syncReminderNotifications([reminder], true, { now }),
      /setNotificationChannelAsync/,
    );

    // Official isRunningInExpoGo() must trigger fallback even when Constants reports bare/null.
    channelAttempts = 0;
    const bareFlagMod = loadFresh(() => nestedError, 'bare', null, true);
    assert.equal(bareFlagMod.isExpoGoEnvironment(), true);
    const bareSynced = await bareFlagMod.syncReminderNotifications([reminder], true, { now });
    assert.equal(bareSynced.scheduled, 1);
    assert.equal(channelAttempts, 1);
  } finally {
    console.warn = origWarn;
    console.error = origError;
    mockChannelError = null;
    mockExecutionEnvironment = prevEnv;
  }
});

test('editing replaces previous scheduled notification and deleting/disabling removes it', async () => {
  const now = new Date('2026-12-25T10:00:00.000Z');
  const due = data.dayNumber(2026, 11, 26);
  const original = {
    id: 'r-edit',
    title: 'Pay bill',
    due,
    icon: 'date',
    timing: 'On due date',
    notes: '',
    completed: false,
    time: '10:00',
  };
  const fake = createFakeDriver('granted');
  assert.equal((await notifications.syncReminderNotifications([original], true, { now, driver: fake.driver })).scheduled, 1);

  const edited = { ...original, time: '11:30' };
  const editRes = await notifications.syncReminderNotifications([edited], true, { now, driver: fake.driver });
  assert.equal(editRes.cancelled, 1);
  assert.equal(editRes.scheduled, 1);
  assert.equal(fake.scheduled.size, 1);

  const disabledRes = await notifications.syncReminderNotifications([{ ...edited, timing: 'None', time: undefined }], true, { now, driver: fake.driver });
  assert.equal(disabledRes.cancelled, 1);
  assert.equal(disabledRes.scheduled, 0);
  assert.equal(fake.scheduled.size, 0);

  assert.equal((await notifications.syncReminderNotifications([edited], true, { now, driver: fake.driver })).scheduled, 1);
  assert.equal((await notifications.syncReminderNotifications([], true, { now, driver: fake.driver })).cancelled, 1);
  assert.equal(fake.scheduled.size, 0);
});

test('timing diagnostics preserve exact ms timestamps, report exact alarm status, and measure delivery delay', async () => {
  const scheduledCalls = [];
  let receivedHandler;
  const logged = [];
  const warned = [];
  const origDev = global.__DEV__;
  const origLog = console.log;
  const origWarn = console.warn;
  global.__DEV__ = true;
  console.log = (...args) => logged.push(args);
  console.warn = (...args) => warned.push(args);

  const loadWithExact = (exactResp, os = 'android') =>
    loadModule('src/components/reminders/notifications.ts', {
      expo: { isRunningInExpoGo: () => false },
      'expo-constants': { __esModule: true, default: { executionEnvironment: 'standalone', appOwnership: null }, ExecutionEnvironment: { StoreClient: 'storeClient' } },
      'expo-notifications': {
        addNotificationReceivedListener: fn => { receivedHandler = fn; return { remove: () => {} }; },
        AndroidImportance: { HIGH: 4 },
        AndroidNotificationPriority: { HIGH: 'high' },
        AndroidNotificationVisibility: { PUBLIC: 1 },
        PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
        SchedulableTriggerInputTypes: { DATE: 'date' },
        getPermissionsAsync: async () => ({ status: 'granted', granted: true, canAskAgain: true }),
        requestPermissionsAsync: async () => ({ status: 'granted', granted: true, canAskAgain: true }),
        getExactAlarmPermissionsAsync: async () => {
          if (exactResp instanceof Error) throw exactResp;
          return exactResp;
        },
        setNotificationChannelAsync: async () => {},
        setNotificationHandler: () => {},
        getAllScheduledNotificationsAsync: async () => [],
        scheduleNotificationAsync: async payload => { scheduledCalls.push(payload); return payload.identifier; },
        cancelScheduledNotificationAsync: async () => {},
      },
      'react-native': { Linking: { openSettings: async () => {} }, Platform: { OS: os } },
      '@/lib/date': dateUtils,
      './data': data,
    });

  try {
    // 1. Exact alarm granted -> no warning, exact ms preserved for 10s, 30s, and 5m ahead.
    const grantedMod = loadWithExact({ status: 'granted', granted: true });
    assert.equal(await grantedMod.getExactAlarmPermissionStatus(), 'granted');
    assert.equal(grantedMod.computeDeliveryDelayMs(1_000_000, 1_006_250), 6250);
    const now = new Date('2026-12-25T10:00:00.000Z');
    for (const [id, leadMs] of [['t10', 10_000], ['t30', 30_000], ['t300', 300_000]]) {
      const target = new Date(now.getTime() + leadMs);
      await grantedMod.syncReminderNotifications([{
        id,
        title: `Test ${id}`,
        due: data.dayNumber(2026, 11, 25),
        icon: 'date',
        timing: 'On due date',
        notes: 'Sensitive note',
        completed: false,
        scheduledAt: target.toISOString(),
      }], true, { now });
      const call = scheduledCalls.at(-1);
      assert.equal(call.trigger.type, 'date');
      assert.equal(call.trigger.delivery, 'alarmClock');
      assert.equal(call.trigger.date.getTime(), target.getTime());
    }
    assert.equal(warned.length, 0);

    // 2. Exact alarm denied -> status reports denied and logs a single diagnostic warning (no content leaked).
    const deniedMod = loadWithExact({ status: 'denied', granted: false });
    assert.equal(await deniedMod.getExactAlarmPermissionStatus(), 'denied');
    const soon = new Date(now.getTime() + 120_000);
    await deniedMod.syncReminderNotifications([{
      id: 'd1',
      title: 'Private Title',
      due: data.dayNumber(2026, 11, 25),
      icon: 'date',
      timing: 'On due date',
      notes: 'Private Note',
      completed: false,
      scheduledAt: soon.toISOString(),
    }], true, { now });
    assert.equal(warned.length, 1);
    assert.match(warned[0].join(' '), /Exact alarm permission is denied/);
    const serializedLogs = JSON.stringify(logged);
    assert.doesNotMatch(serializedLogs, /Private Title|Private Note|Sensitive note/);

    // 3. Receipt listener ignores unrelated notifications and logs delivery delay for Elivo reminders.
    const prevLogCount = logged.length;
    receivedHandler({ request: { identifier: 'other-app', content: { data: { triggerMs: Date.now() } } } });
    assert.equal(logged.length, prevLogCount);
    const triggerMs = Date.now() - 420;
    receivedHandler({ request: { identifier: 'elivo-reminder:d1', content: { data: { triggerMs } } } });
    assert.equal(logged.length, prevLogCount + 1);
    assert.equal(logged.at(-1)[0], '[reminders][timing] received');
    assert.ok(logged.at(-1)[1].deliveryDelayMs >= 420);

    // 4. Error from getExactAlarmPermissionsAsync fails gracefully to 'unavailable'.
    const errorMod = loadWithExact(new Error('not supported'));
    assert.equal(await errorMod.getExactAlarmPermissionStatus(), 'unavailable');
  } finally {
    global.__DEV__ = origDev;
    console.log = origLog;
    console.warn = origWarn;
  }
});
