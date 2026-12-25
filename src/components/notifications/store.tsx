import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { useSession } from '@/auth/session';
import {
  clearNotificationsRemote,
  createNotification,
  deleteNotificationRemote,
  listNotifications,
  markAllNotificationsReadRemote,
  markDocumentNotificationsReadRemote,
  markNotificationReadRemote,
} from './api';
import {
  countUnreadNotifications,
  dequeueToast,
  enqueueToast,
  markAllNotificationsReadLocal,
  markDocumentNotificationsReadLocal,
  markNotificationReadLocal,
  MAX_CACHED_NOTIFICATIONS,
  mergeNotificationLists,
  removeNotificationLocal,
  rollbackNotificationsReadLocal,
  upsertNotification,
  type AppNotification,
  type NewAppNotification,
} from './types';

const STORAGE_PREFIX = 'elivo.notifications.center.v1:';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type NotificationCenterContextValue = {
  items: AppNotification[];
  unreadCount: number;
  loading: boolean;
  error?: string;
  activeToast: AppNotification | null;
  notify: (input: NewAppNotification) => AppNotification | null;
  refresh: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markDocumentNotificationsRead: (documentId: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  dismiss: (id: string) => Promise<void>;
  clearAll: () => Promise<void>;
  dismissToast: (eventKey?: string) => void;
};

const NotificationCenterContext = createContext<NotificationCenterContextValue | null>(null);

function parseStored(raw: string | null): AppNotification[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is AppNotification => (
        Boolean(
          item
          && typeof item === 'object'
          && typeof item.id === 'string'
          && typeof item.eventKey === 'string'
          && typeof item.type === 'string'
          && typeof item.title === 'string'
          && typeof item.message === 'string'
          && typeof item.createdAt === 'string',
        )
      ))
      .slice(0, MAX_CACHED_NOTIFICATIONS);
  } catch {
    return [];
  }
}

export function NotificationCenterProvider({ children }: PropsWithChildren) {
  const owner = useSession().session?.user.id ?? '';
  const storageKey = owner ? `${STORAGE_PREFIX}${owner}` : '';
  const [items, setItems] = useState<AppNotification[]>([]);
  const [toastQueue, setToastQueue] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const alive = useRef(true);
  const itemsRef = useRef<AppNotification[]>([]);
  const knownEventKeys = useRef<Set<string>>(new Set());
  const inFlightReadEventKeys = useRef<Set<string>>(new Set());
  const inFlightReadDocs = useRef<Set<string>>(new Set());
  const inFlightReadAll = useRef(false);
  const pendingReadEventKeys = useRef<Set<string>>(new Set());
  const writeChain = useRef<Promise<void>>(Promise.resolve());

  const persistLocal = useCallback((next: AppNotification[]) => {
    itemsRef.current = next;
    knownEventKeys.current = new Set(next.map(item => item.eventKey));
    if (alive.current) setItems(next);
    if (!storageKey) return;
    writeChain.current = writeChain.current
      .then(() => AsyncStorage.setItem(storageKey, JSON.stringify(next)))
      .catch(() => {
        // Local cache write failures must not interrupt active app tasks.
      });
  }, [storageKey]);

  const refresh = useCallback(async () => {
    if (!owner) {
      itemsRef.current = [];
      knownEventKeys.current.clear();
      setItems([]);
      setToastQueue([]);
      setLoading(false);
      setError(undefined);
      return;
    }
    try {
      const remote = await listNotifications(owner);
      if (!alive.current) return;
      const preserveKeys = new Set([
        ...inFlightReadEventKeys.current,
        ...pendingReadEventKeys.current,
      ]);
      const merged = mergeNotificationLists(remote, itemsRef.current, preserveKeys);
      persistLocal(merged);
      setError(undefined);
    } catch {
      // Backend table may not be deployed yet or user may be offline.
      // Keep local notification history functional without surfacing noise.
      if (alive.current && itemsRef.current.length === 0) {
        setError(undefined);
      }
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [owner, persistLocal]);

  useEffect(() => {
    alive.current = true;
    void (async () => {
      if (!owner) {
        itemsRef.current = [];
        knownEventKeys.current.clear();
        if (!alive.current) return;
        setItems([]);
        setToastQueue([]);
        setLoading(false);
        return;
      }
      try {
        const stored = parseStored(await AsyncStorage.getItem(storageKey));
        if (!alive.current) return;
        itemsRef.current = stored;
        knownEventKeys.current = new Set(stored.map(item => item.eventKey));
        setItems(stored);
      } catch {
        // Proceed with remote hydration.
      }
      await refresh();
    })();
    return () => { alive.current = false; };
  }, [owner, refresh, storageKey]);

  const notify = useCallback((input: NewAppNotification): AppNotification | null => {
    if (!owner || !input.eventKey) return null;
    if (knownEventKeys.current.has(input.eventKey)) {
      return itemsRef.current.find(item => item.eventKey === input.eventKey) ?? null;
    }
    const localItem: AppNotification = {
      id: randomUUID(),
      eventKey: input.eventKey,
      type: input.type,
      title: input.title,
      message: input.message,
      documentId: input.documentId ?? null,
      actionLabel: input.actionLabel ?? null,
      actionRoute: input.actionRoute ?? null,
      readAt: null,
      createdAt: new Date().toISOString(),
      synced: false,
    };
    const result = upsertNotification(itemsRef.current, localItem);
    persistLocal(result.items);
    if (result.inserted && alive.current) {
      setToastQueue(current => enqueueToast(current, localItem));
      void createNotification(owner, input)
        .then(async saved => {
          if (!alive.current) return;
          const hadPendingRead = pendingReadEventKeys.current.has(saved.eventKey);
          const localMatch = itemsRef.current.find(item => item.eventKey === saved.eventKey);
          const mergedReadAt = localMatch?.readAt ?? saved.readAt ?? null;
          const updated = itemsRef.current.map(item => (
            item.eventKey === saved.eventKey
              ? { ...saved, readAt: mergedReadAt, synced: true }
              : item
          ));
          persistLocal(updated);
          setToastQueue(current => current.map(item => (
            item.eventKey === saved.eventKey
              ? { ...saved, readAt: mergedReadAt, synced: true }
              : item
          )));
          if (hadPendingRead && !saved.readAt) {
            pendingReadEventKeys.current.delete(saved.eventKey);
            inFlightReadEventKeys.current.add(saved.eventKey);
            try {
              const confirmed = await markNotificationReadRemote(owner, saved.id);
              if (!alive.current) return;
              persistLocal(itemsRef.current.map(item => (
                item.eventKey === confirmed.eventKey ? { ...confirmed, synced: true } : item
              )));
              setError(undefined);
            } catch {
              if (!alive.current) return;
              persistLocal(rollbackNotificationsReadLocal(itemsRef.current, [saved.id]));
              setError('Couldn’t update notification status. Please try again.');
            } finally {
              inFlightReadEventKeys.current.delete(saved.eventKey);
            }
          }
        })
        .catch(() => {
          // Local copy stays stored and visible; remote sync is best-effort.
        });
    }
    return localItem;
  }, [owner, persistLocal]);

  const markAsRead = useCallback(async (id: string) => {
    const target = itemsRef.current.find(item => item.id === id);
    if (!target || target.readAt || inFlightReadEventKeys.current.has(target.eventKey)) return;
    inFlightReadEventKeys.current.add(target.eventKey);
    persistLocal(markNotificationReadLocal(itemsRef.current, id));
    setError(undefined);
    if (!owner || !target.synced || !UUID_PATTERN.test(id)) {
      if (owner && !target.synced) {
        pendingReadEventKeys.current.add(target.eventKey);
      }
      inFlightReadEventKeys.current.delete(target.eventKey);
      return;
    }
    try {
      const confirmed = await markNotificationReadRemote(owner, id);
      if (!alive.current) return;
      persistLocal(itemsRef.current.map(item => (
        item.eventKey === confirmed.eventKey ? { ...confirmed, synced: true } : item
      )));
      setError(undefined);
    } catch {
      if (!alive.current) return;
      // Do not permanently mark read locally when backend persistence fails.
      persistLocal(rollbackNotificationsReadLocal(itemsRef.current, [id]));
      setError('Couldn’t update notification status. Please try again.');
    } finally {
      inFlightReadEventKeys.current.delete(target.eventKey);
    }
  }, [owner, persistLocal]);

  const markDocumentNotificationsRead = useCallback(async (documentId: string) => {
    if (!documentId || inFlightReadDocs.current.has(documentId)) return;
    const matchingUnread = itemsRef.current.filter(item => item.documentId === documentId && !item.readAt);
    const matchingIds = matchingUnread.map(item => item.id);
    const matchingKeys = matchingUnread.map(item => item.eventKey);
    inFlightReadDocs.current.add(documentId);
    for (const key of matchingKeys) inFlightReadEventKeys.current.add(key);
    if (matchingIds.length) {
      persistLocal(markDocumentNotificationsReadLocal(itemsRef.current, documentId));
    }
    setError(undefined);
    if (!owner) {
      for (const key of matchingKeys) inFlightReadEventKeys.current.delete(key);
      inFlightReadDocs.current.delete(documentId);
      return;
    }
    try {
      const synced = await markDocumentNotificationsReadRemote(owner, documentId);
      if (!alive.current) return;
      const preserveKeys = new Set(
        [...inFlightReadEventKeys.current, ...pendingReadEventKeys.current]
          .filter(key => !matchingKeys.includes(key)),
      );
      persistLocal(mergeNotificationLists(synced, itemsRef.current, preserveKeys));
      setError(undefined);
    } catch {
      if (!alive.current) return;
      // Revert only the notifications that failed to persist so they can be retried.
      if (matchingIds.length) {
        persistLocal(rollbackNotificationsReadLocal(itemsRef.current, matchingIds));
      }
      setError('Couldn’t update notification status. Please try again.');
    } finally {
      for (const key of matchingKeys) inFlightReadEventKeys.current.delete(key);
      inFlightReadDocs.current.delete(documentId);
    }
  }, [owner, persistLocal]);

  const markAllAsRead = useCallback(async () => {
    if (inFlightReadAll.current) return;
    const unread = itemsRef.current.filter(item => !item.readAt);
    if (!unread.length) return;
    const unreadIds = unread.map(item => item.id);
    const unreadKeys = unread.map(item => item.eventKey);
    inFlightReadAll.current = true;
    for (const key of unreadKeys) inFlightReadEventKeys.current.add(key);
    persistLocal(markAllNotificationsReadLocal(itemsRef.current));
    setError(undefined);
    if (!owner) {
      for (const key of unreadKeys) inFlightReadEventKeys.current.delete(key);
      inFlightReadAll.current = false;
      return;
    }
    try {
      const synced = await markAllNotificationsReadRemote(owner);
      if (!alive.current) return;
      const preserveKeys = new Set(
        [...inFlightReadEventKeys.current, ...pendingReadEventKeys.current]
          .filter(key => !unreadKeys.includes(key)),
      );
      persistLocal(mergeNotificationLists(synced, itemsRef.current, preserveKeys));
      setError(undefined);
    } catch {
      if (!alive.current) return;
      // Roll back so failed read updates stay unread until retried.
      persistLocal(rollbackNotificationsReadLocal(itemsRef.current, unreadIds));
      setError('Couldn’t update notification status. Please try again.');
    } finally {
      for (const key of unreadKeys) inFlightReadEventKeys.current.delete(key);
      inFlightReadAll.current = false;
    }
  }, [owner, persistLocal]);

  const dismiss = useCallback(async (id: string) => {
    const target = itemsRef.current.find(item => item.id === id);
    if (!target) return;
    persistLocal(removeNotificationLocal(itemsRef.current, id));
    setToastQueue(current => dequeueToast(current, target.eventKey));
    if (owner && target.synced && UUID_PATTERN.test(id)) {
      try {
        await deleteNotificationRemote(owner, id);
      } catch {
        // Local deletion persists even if remote call fails.
      }
    }
  }, [owner, persistLocal]);

  const clearAll = useCallback(async () => {
    if (!itemsRef.current.length) return;
    persistLocal([]);
    setToastQueue([]);
    if (owner) {
      try {
        await clearNotificationsRemote(owner);
      } catch {
        // Keep local state cleared.
      }
    }
  }, [owner, persistLocal]);

  const dismissToast = useCallback((eventKey?: string) => {
    setToastQueue(current => dequeueToast(current, eventKey));
  }, []);

  const unreadCount = useMemo(() => countUnreadNotifications(items), [items]);
  const activeToast = toastQueue[0] ?? null;

  return (
    <NotificationCenterContext.Provider
      value={{
        items,
        unreadCount,
        loading,
        error,
        activeToast,
        notify,
        refresh,
        markAsRead,
        markDocumentNotificationsRead,
        markAllAsRead,
        dismiss,
        clearAll,
        dismissToast,
      }}>
      {children}
    </NotificationCenterContext.Provider>
  );
}

export function useNotifications() {
  const value = useContext(NotificationCenterContext);
  if (!value) throw new Error('Missing NotificationCenterProvider');
  return value;
}
