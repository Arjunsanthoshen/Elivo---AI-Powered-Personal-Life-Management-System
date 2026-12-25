const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

function loadModule(relPath, mocks = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', relPath), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function('require', 'exports', outputText)((name) => {
    if (name in mocks) return mocks[name];
    throw new Error(`Unexpected import: ${name}`);
  }, exports);
  return exports;
}

const dateUtils = loadModule('src/lib/date.ts');
const types = loadModule('src/components/notifications/types.ts', {
  '@/lib/date': dateUtils,
});

function makeNotification(overrides = {}) {
  return {
    id: 'n1',
    eventKey: 'document_processing:doc-1:started:run-1',
    type: 'document_processing_started',
    title: 'Document processing started',
    message: 'Your document is being analysed.',
    documentId: 'doc-1',
    actionLabel: 'View Document',
    actionRoute: '/documents/viewer',
    readAt: null,
    createdAt: '2026-12-25T10:00:00.000Z',
    synced: false,
    ...overrides,
  };
}

test('document notification builders create exact titles, messages, routes, and unique event keys', () => {
  const started = types.documentProcessingStartedNotification('doc-1', 'run-1');
  const review = types.documentReadyForReviewNotification('doc-1', 'run-1');
  const done = types.documentAnalyzedNotification('doc-1', 'run-1');
  const failed = types.documentProcessingFailedNotification('doc-1', 'run-1');

  assert.equal(started.title, 'Document processing started');
  assert.equal(started.type, 'document_processing_started');
  assert.deepEqual(types.resolveNotificationTarget(started), { pathname: '/documents/viewer', params: { id: 'doc-1' } });

  assert.equal(review.title, 'Document ready for review');
  assert.equal(review.actionLabel, 'Open Review');
  assert.deepEqual(types.resolveNotificationTarget(review), { pathname: '/documents/review', params: { id: 'doc-1' } });

  assert.equal(done.title, 'Document analysed');
  assert.equal(done.actionLabel, 'View Document');
  assert.deepEqual(types.resolveNotificationTarget(done), { pathname: '/documents/viewer', params: { id: 'doc-1' } });

  assert.equal(failed.title, 'Document processing failed');
  assert.equal(failed.actionLabel, 'Retry');
  assert.deepEqual(types.resolveNotificationTarget(failed), { pathname: '/documents/review', params: { id: 'doc-1' } });

  // All four event keys for the same run are distinct.
  assert.equal(new Set([started.eventKey, review.eventKey, done.eventKey, failed.eventKey]).size, 4);
  // Disallowed external routes are rejected safely.
  assert.equal(types.resolveNotificationTarget({ actionRoute: 'https://evil.example', documentId: 'doc-1' }), null);
});

test('upsertNotification deduplicates by eventKey and preserves read state', () => {
  const first = makeNotification();
  const res1 = types.upsertNotification([], first);
  assert.equal(res1.inserted, true);
  assert.equal(res1.items.length, 1);

  const readList = types.markNotificationReadLocal(res1.items, first.id, '2026-12-25T10:01:00.000Z');
  assert.equal(types.countUnreadNotifications(readList), 0);

  // Re-emitting the same eventKey does not duplicate or un-read it.
  const dup = types.upsertNotification(readList, makeNotification({ id: 'n-remote', synced: true }));
  assert.equal(dup.inserted, false);
  assert.equal(dup.items.length, 1);
  assert.equal(dup.items[0].readAt, '2026-12-25T10:01:00.000Z');
  assert.equal(dup.items[0].synced, true);
});

test('mergeNotificationLists reconciles remote and local caches without duplicates or lost reads', () => {
  const remote = [
    makeNotification({ id: 'r1', eventKey: 'k1', createdAt: '2026-12-25T10:00:00.000Z', readAt: null, synced: true }),
  ];
  const local = [
    makeNotification({ id: 'l1', eventKey: 'k1', createdAt: '2026-12-25T10:00:00.000Z', readAt: '2026-12-25T10:02:00.000Z', synced: false }),
    makeNotification({ id: 'l2', eventKey: 'k2', createdAt: '2026-12-25T10:05:00.000Z', readAt: null, synced: false }),
  ];
  const merged = types.mergeNotificationLists(remote, local);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].eventKey, 'k2');
  assert.equal(merged[1].eventKey, 'k1');
  assert.equal(merged[1].readAt, '2026-12-25T10:02:00.000Z');
  assert.equal(types.countUnreadNotifications(merged), 1);
});

test('FIFO toast queue prevents overlapping/lost popups and dismissing toast keeps notification in center', () => {
  const n1 = makeNotification({ id: '1', eventKey: 'e1' });
  const n2 = makeNotification({ id: '2', eventKey: 'e2' });
  let center = [];
  let queue = [];

  center = types.upsertNotification(center, n1).items;
  queue = types.enqueueToast(queue, n1);
  center = types.upsertNotification(center, n2).items;
  queue = types.enqueueToast(queue, n2);
  // Duplicate enqueue ignored.
  queue = types.enqueueToast(queue, n1);

  assert.equal(queue.length, 2);
  assert.equal(queue[0].eventKey, 'e1');
  // Dismissing active toast advances to n2 while both remain stored in center.
  queue = types.dequeueToast(queue, 'e1');
  assert.equal(queue.length, 1);
  assert.equal(queue[0].eventKey, 'e2');
  assert.equal(center.length, 2);

  // Dismissing/marking all read in center works independently.
  const allRead = types.markAllNotificationsReadLocal(center);
  assert.equal(types.countUnreadNotifications(allRead), 0);
  const afterRemove = types.removeNotificationLocal(allRead, '1');
  assert.equal(afterRemove.length, 1);
  assert.equal(afterRemove[0].id, '2');
});

test('formatNotificationBadge and formatNotificationTime produce concise UI labels', () => {
  assert.equal(types.formatNotificationBadge(0), '');
  assert.equal(types.formatNotificationBadge(3), '3');
  assert.equal(types.formatNotificationBadge(12), '9+');

  const now = new Date('2026-12-25T12:00:00.000Z');
  assert.equal(types.formatNotificationTime('2026-12-25T11:59:40.000Z', now), 'Just now');
  assert.equal(types.formatNotificationTime('2026-12-25T11:55:00.000Z', now), '5m ago');
  assert.equal(types.formatNotificationTime('2026-12-25T09:00:00.000Z', now), '3h ago');
  assert.equal(types.formatNotificationTime('2026-12-24T12:00:00.000Z', now), 'Yesterday');
  assert.equal(types.formatNotificationTime('2026-12-22T12:00:00.000Z', now), '3d ago');
  assert.equal(types.formatNotificationTime('2026-12-01T12:00:00.000Z', now), '01-12-2026');
});

test('notifications API client attaches auth header, retries 401 once, and maps snake_case rows', async () => {
  const apiSource = fs.readFileSync(path.join(__dirname, '../src/components/notifications/api.ts'), 'utf8');
  const { outputText } = ts.transpileModule(apiSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const calls = [];
  let refreshes = 0;
  const responses = [
    { status: 401, body: {} },
    {
      status: 200,
      body: {
        items: [{
          id: '11111111-1111-1111-1111-111111111111',
          event_key: 'document_processing:d1:completed:r1',
          type: 'document_analyzed',
          title: 'Document analysed',
          message: 'Your document has been successfully analysed.',
          document_id: 'd1',
          action_label: 'View Document',
          action_route: '/documents/viewer',
          read_at: null,
          created_at: '2026-12-25T10:00:00.000Z',
        }],
        unread_count: 1,
      },
    },
  ];
  const exports = {};
  const fetch = async (url, req) => {
    calls.push({ url, req });
    const next = responses.shift();
    return { ok: next.status >= 200 && next.status < 300, status: next.status, json: async () => next.body };
  };
  new Function('require', 'exports', 'fetch', outputText)((name) => {
    if (name === '@/lib/api-url') return { API_BASE_URL: 'http://local:8000' };
    if (name === '@/lib/supabase') {
      return {
        supabase: {
          auth: {
            getSession: async () => ({ data: { session: { user: { id: 'owner-1' }, access_token: 't1' } } }),
            refreshSession: async () => {
              refreshes++;
              return { data: { session: { user: { id: 'owner-1' }, access_token: 't2' } } };
            },
          },
        },
      };
    }
    if (name === './types') return types;
    throw new Error(`Unexpected import: ${name}`);
  }, exports, fetch);

  const items = await exports.listNotifications('owner-1');
  assert.equal(refreshes, 1);
  assert.equal(calls[1].req.headers.Authorization, 'Bearer t2');
  assert.equal(items.length, 1);
  assert.equal(items[0].eventKey, 'document_processing:d1:completed:r1');
  assert.equal(items[0].actionRoute, '/documents/viewer');
  assert.equal(items[0].synced, true);
});

test('document-scoped read helper marks only matching document and rollback restores failed updates', () => {
  const list = [
    makeNotification({ id: 'n1', eventKey: 'e1', documentId: 'doc-a', readAt: null }),
    makeNotification({ id: 'n2', eventKey: 'e2', documentId: 'doc-a', readAt: null }),
    makeNotification({ id: 'n3', eventKey: 'e3', documentId: 'doc-b', readAt: null }),
  ];

  // Reviewing doc-a marks both doc-a notifications read and leaves doc-b unread.
  const afterDocA = types.markDocumentNotificationsReadLocal(list, 'doc-a', '2026-12-25T12:00:00.000Z');
  assert.equal(types.countUnreadNotifications(afterDocA), 1);
  assert.ok(afterDocA[0].readAt);
  assert.ok(afterDocA[1].readAt);
  assert.equal(afterDocA[2].readAt, null);

  // Rolling back after a backend failure restores only the failed IDs back to unread.
  const rolledBack = types.rollbackNotificationsReadLocal(afterDocA, ['n1', 'n2']);
  assert.equal(types.countUnreadNotifications(rolledBack), 3);
  assert.equal(rolledBack[0].readAt, null);
  assert.equal(rolledBack[1].readAt, null);

  // mergeNotificationLists respects authoritative backend unread status when not in-flight.
  const remoteUnread = [makeNotification({ id: 'n1', eventKey: 'e1', documentId: 'doc-a', readAt: null, synced: true })];
  const localRead = [makeNotification({ id: 'n1', eventKey: 'e1', documentId: 'doc-a', readAt: '2026-12-25T12:00:00.000Z', synced: true })];
  assert.equal(types.mergeNotificationLists(remoteUnread, localRead, new Set())[0].readAt, null);
  assert.equal(
    types.mergeNotificationLists(remoteUnread, localRead, new Set(['e1']))[0].readAt,
    '2026-12-25T12:00:00.000Z',
  );
});

test('markDocumentNotificationsReadRemote posts to /api/notifications/documents/:id/read', async () => {
  const apiSource = fs.readFileSync(path.join(__dirname, '../src/components/notifications/api.ts'), 'utf8');
  const { outputText } = ts.transpileModule(apiSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const calls = [];
  const exports = {};
  const fetch = async (url, req) => {
    calls.push({ url, req });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        items: [{
          id: '11111111-1111-1111-1111-111111111111',
          event_key: 'document_processing:doc-1:review_ready:r1',
          type: 'document_ready_for_review',
          title: 'Document ready for review',
          message: 'Needs review.',
          document_id: 'doc-1',
          action_label: 'Open Review',
          action_route: '/documents/review',
          read_at: '2026-12-25T12:00:00.000Z',
          created_at: '2026-12-25T10:00:00.000Z',
        }],
        unread_count: 0,
      }),
    };
  };
  new Function('require', 'exports', 'fetch', outputText)((name) => {
    if (name === '@/lib/api-url') return { API_BASE_URL: 'http://local:8000' };
    if (name === '@/lib/supabase') {
      return {
        supabase: {
          auth: {
            getSession: async () => ({ data: { session: { user: { id: 'owner-1' }, access_token: 't1' } } }),
            refreshSession: async () => ({ data: { session: { user: { id: 'owner-1' }, access_token: 't1' } } }),
          },
        },
      };
    }
    if (name === './types') return types;
    throw new Error(`Unexpected import: ${name}`);
  }, exports, fetch);

  const items = await exports.markDocumentNotificationsReadRemote('owner-1', 'doc-1');
  assert.equal(calls[0].url, 'http://local:8000/api/notifications/documents/doc-1/read');
  assert.equal(calls[0].req.method, 'POST');
  assert.ok(items[0].readAt);
});

test('AppHeader shows red dot only when unread notifications exist', () => {
  function collect(node, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) { node.forEach(c => collect(c, out)); return out; }
    out.push(node);
    if (node.props?.children) collect(node.props.children, out);
    return out;
  }
  const renderHeader = (unreadCount) => {
    const Header = loadModule('src/components/app-header.tsx', {
      react: { useState: init => [init, () => {}] },
      'react/jsx-runtime': require('react/jsx-runtime'),
      'expo-image': { Image: 'Image' },
      'expo-router': { router: { push: () => {}, back: () => {}, canGoBack: () => false, replace: () => {} }, usePathname: () => '/dashboard' },
      'react-native': { Keyboard: { dismiss: () => {} }, Pressable: 'Pressable', StyleSheet: { create: s => s }, View: 'View' },
      '@/components/dashboard/help': { HelpContent: 'HelpContent' },
      '@/components/navigation-drawer': { NavigationDrawer: 'NavigationDrawer' },
      '@/components/dashboard/controls': { Dialog: 'Dialog' },
      '@/components/dashboard/logout': { Logout: 'Logout' },
      '@/components/documents/vault': { useVault: () => ({ startProcessing: () => {} }) },
      '@/components/notifications/center': { NotificationCenterModal: 'NotificationCenterModal' },
      '@/components/notifications/store': { useNotifications: () => ({ unreadCount, refresh: async () => {} }) },
      '@/components/themed-text': { ThemedText: 'ThemedText' },
      '@/constants/theme': { Typography: { wordmark: {} } },
      '@/hooks/use-theme': { useTheme: () => ({ icon: '#111', error: '#B32636', background: '#fff' }) },
      '@/assets/images/dashboard/menu.png': 1,
      '@/assets/images/dashboard/bell.png': 2,
      '@/assets/images/elivo.png': 3,
      '@/assets/images/documents/back.png': 4,
    }).AppHeader;
    return Header({});
  };

  const withUnread = collect(renderHeader(2));
  const dot = withUnread.find(el => el.props?.accessibilityLabel === 'Unread notifications');
  assert.ok(dot, 'red dot must render when unreadCount > 0');
  assert.equal(dot.props.style[1].backgroundColor, '#B32636');

  const allRead = collect(renderHeader(0));
  assert.equal(allRead.find(el => el.props?.accessibilityLabel === 'Unread notifications'), undefined);
});

test('NotificationCenterModal renders red dot beside unread items only and marks read on click', () => {
  const marked = [];
  const navigated = [];
  function collect(node, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) { node.forEach(c => collect(c, out)); return out; }
    out.push(node);
    if (node.props?.children) collect(node.props.children, out);
    return out;
  }
  const Center = loadModule('src/components/notifications/center.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': { router: { push: t => navigated.push(t) } },
    'expo-symbols': { SymbolView: 'SymbolView' },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Modal: 'Modal', Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: s => s, absoluteFill: {} }, View: 'View' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/button': { Button: 'Button' },
    '@/components/empty-state': { EmptyState: 'EmptyState' },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/constants/theme': { Controls: { maxWidth: 420 }, Typography: { heading: {}, compact: {}, caption: {} } },
    '@/hooks/use-theme': { useTheme: () => ({ scrim: '#000', card: '#fff', summary: '#eef', divider: '#ddd', tile: '#e2f5f2', accent: '#0d9488', icon: '#111', textSecondary: '#666', warning: '#995600', success: '#0f766e', error: '#B32636', info: '#006da2' }) },
    './store': {
      useNotifications: () => ({
        items: [
          makeNotification({ id: 'u1', eventKey: 'eu1', type: 'document_ready_for_review', documentId: 'doc-1', actionLabel: 'Open Review', actionRoute: '/documents/review', readAt: null }),
          makeNotification({ id: 'r1', eventKey: 'er1', type: 'document_analyzed', documentId: 'doc-2', actionLabel: 'View Document', actionRoute: '/documents/viewer', readAt: '2026-12-25T10:05:00.000Z' }),
        ],
        unreadCount: 1,
        error: undefined,
        markAsRead: async id => { marked.push(id); },
        markAllAsRead: async () => {},
        dismiss: async () => {},
        clearAll: async () => {},
      }),
    },
    './types': types,
  }).NotificationCenterModal;

  const tree = Center({ visible: true, onClose: () => {} });
  const nodes = collect(tree);
  const dots = nodes.filter(el => el.props?.accessibilityLabel === 'Unread');
  assert.equal(dots.length, 1, 'only unread notification shows red dot');
  assert.equal(dots[0].props.style[1].backgroundColor, '#B32636');

  const openReviewChip = nodes.find(el => el.type === 'Pressable' && el.props?.style?.[0] === undefined && el.props?.children?.props?.children === 'Open Review');
  // Trigger the itemBody press handler for the unread notification.
  const pressables = nodes.filter(el => el.type === 'Pressable' && el.props?.onPress);
  const unreadBody = pressables.find(el => collect(el).some(c => c.props?.accessibilityLabel === 'Unread'));
  assert.ok(unreadBody || openReviewChip);
  unreadBody.props.onPress();
  assert.deepEqual(marked, ['u1']);
  assert.deepEqual(navigated, [{ pathname: '/documents/review', params: { id: 'doc-1' } }]);
});
