import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import { Dialog } from '@/components/dashboard/controls';
import { usePreferences } from '@/components/dashboard/preferences';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import {
  createReminder,
  deleteReminder,
  DUPLICATE_REMINDER_MESSAGE,
  listReminders,
  ReminderApiError,
  updateReminder,
  type ApiReminder,
} from './api';
import {
  buildReminderAt,
  dayNumberFromIso,
  dayNumberToIso,
  reminderClock,
  timingFromScheduledAt,
  type Reminder,
} from './data';
import {
  cancelReminderNotification,
  computeReminderTriggerDate,
  configureReminderNotifications,
  evaluateReminderPermissionAction,
  getReminderNotificationPermissionInfo,
  openNotificationSettings,
  requestReminderNotificationPermissionInfo,
  syncReminderNotifications,
  type NotificationPermissionInfo,
  type NotificationPermissionState,
} from './notifications';

const PROMPTED_STORAGE_PREFIX = 'elivo.notifications.prompted.v1:';
type PermissionDialogState = 'explain' | 'denied' | 'blocked' | null;

type ReminderData = { items: Reminder[]; deadlines: Reminder[] };
type Store = ReminderData & {
  completed: boolean;
  setCompleted: (value: boolean) => void;
  save: (item: Reminder) => Promise<void>;
  toggleComplete: (item: Reminder) => Promise<void>;
  togglingIds: ReadonlySet<string>;
  remove: (item: Reminder) => Promise<void>;
  refresh: () => Promise<void>;
  loading: boolean;
  error?: string;
  notificationsEnabled: boolean;
  notificationPermission: NotificationPermissionState;
  notificationPermissionInfo: NotificationPermissionInfo;
  requestNotificationPermission: () => Promise<NotificationPermissionInfo>;
  openNotificationSettings: () => Promise<boolean>;
};
const ReminderContext = createContext<Store | null>(null);

function mapApiReminder(row: ApiReminder): Reminder | null {
  const due = dayNumberFromIso(row.due_date);
  if (due === null) return null;
  const base: Reminder = {
    id: row.id,
    title: row.title,
    due,
    document: row.source_document_id ?? undefined,
    familyProfileId: row.family_profile_id ?? null,
    icon: 'date',
    timing: timingFromScheduledAt(due, row.reminder_at),
    notes: row.description ?? '',
    completed: row.status === 'completed' || row.state === 'completed',
    persisted: true,
    scheduledAt: row.reminder_at ?? undefined,
    reminderType: row.reminder_type,
  };
  const clock = reminderClock(base);
  return clock ? { ...base, time: clock } : base;
}

export function ReminderProvider({ children }: PropsWithChildren) {
  const owner = useSession().session?.user.id;
  const { prefs } = usePreferences();
  const notificationsEnabled = prefs.notifications;
  const [remote, setRemote] = useState<{ owner?: string; items: Reminder[] }>({ items: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [notificationPermissionInfo, setNotificationPermissionInfo] = useState<NotificationPermissionInfo>({
    state: 'undetermined',
    canAskAgain: true,
    isExpoGo: false,
  });
  const notificationPermission = notificationPermissionInfo.state;
  const [permissionDialog, setPermissionDialog] = useState<PermissionDialogState>(null);
  const [requestingPermission, setRequestingPermission] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [togglingIds, setTogglingIds] = useState<ReadonlySet<string>>(() => new Set());
  const togglingRef = useRef<Set<string>>(new Set());
  const request = useRef(0);
  const permissionCheckSeq = useRef(0);
  const syncSeq = useRef(0);
  const syncQueue = useRef<Promise<void>>(Promise.resolve());
  const pendingSettingsReturn = useRef(false);
  const settingsRetryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = useRef(true);
  const latestItems = useRef<Reminder[]>([]);
  const lastSyncedToggle = useRef<{ owner?: string; enabled: boolean } | null>(null);
  const promptedOwners = useRef<Set<string>>(new Set());
  const notificationsEnabledRef = useRef(notificationsEnabled);
  useEffect(() => { notificationsEnabledRef.current = notificationsEnabled; }, [notificationsEnabled]);

  const applyPermissionInfo = useCallback((info: NotificationPermissionInfo, seq: number) => {
    if (!active.current || seq < permissionCheckSeq.current) return false;
    setNotificationPermissionInfo(info);
    if (info.state === 'granted') {
      pendingSettingsReturn.current = false;
      setPermissionDialog(null);
    }
    return true;
  }, []);

  const refreshPermissionInfo = useCallback(async () => {
    const seq = ++permissionCheckSeq.current;
    const info = await getReminderNotificationPermissionInfo();
    applyPermissionInfo(info, seq);
    return info;
  }, [applyPermissionInfo]);

  const hasPromptedOwner = useCallback(async (userId: string) => {
    if (promptedOwners.current.has(userId)) return true;
    try {
      const stored = await AsyncStorage.getItem(`${PROMPTED_STORAGE_PREFIX}${userId}`);
      if (stored === '1') {
        promptedOwners.current.add(userId);
        return true;
      }
    } catch {
      // Storage errors fall back to the in-memory set for this session.
    }
    return false;
  }, []);

  const markPromptedOwner = useCallback(async (userId: string) => {
    promptedOwners.current.add(userId);
    try {
      await AsyncStorage.setItem(`${PROMPTED_STORAGE_PREFIX}${userId}`, '1');
    } catch {
      // Non-fatal: in-memory guard still prevents repeated prompts this session.
    }
  }, []);

  useEffect(() => {
    active.current = true;
    configureReminderNotifications();
    void refreshPermissionInfo();
    return () => {
      active.current = false;
      if (settingsRetryTimer.current) {
        clearTimeout(settingsRetryTimer.current);
        settingsRetryTimer.current = null;
      }
    };
  }, [refreshPermissionInfo]);

  const syncNotifications = useCallback((items: Reminder[]) => {
    const mySyncSeq = ++syncSeq.current;
    const run = syncQueue.current.then(async () => {
      // Skip stale queued syncs so an older reminder snapshot (e.g. from a
      // pre-save focus refresh) can never cancel a newly scheduled notification.
      if (!active.current || mySyncSeq !== syncSeq.current) return;
      try {
        const seq = ++permissionCheckSeq.current;
        await syncReminderNotifications(items, notificationsEnabledRef.current, { requestPermission: false });
        const info = await getReminderNotificationPermissionInfo();
        applyPermissionInfo(info, seq);
      } catch (err) {
        if (__DEV__) {
          console.warn('[reminders] notification sync failed:', err instanceof Error ? err.message : String(err));
        }
      }
    });
    syncQueue.current = run;
    return run;
  }, [applyPermissionInfo]);

  // Always re-check the actual OS permission when returning to foreground, including
  // changes made directly in Android Settings. Some Android versions briefly lag
  // updating NotificationManagerCompat after Elivo opens settings, so retry those once.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;
      if (settingsRetryTimer.current) {
        clearTimeout(settingsRetryTimer.current);
        settingsRetryTimer.current = null;
      }
      const cameFromSettings = pendingSettingsReturn.current;
      void (async () => {
        const info = await refreshPermissionInfo();
        if (info.state === 'granted') {
          if (notificationsEnabledRef.current) {
            await syncNotifications(latestItems.current);
          }
          return;
        }
        if (cameFromSettings && active.current) {
          pendingSettingsReturn.current = false;
          settingsRetryTimer.current = setTimeout(() => {
            settingsRetryTimer.current = null;
            void (async () => {
              const retryInfo = await refreshPermissionInfo();
              if (retryInfo.state === 'granted' && notificationsEnabledRef.current) {
                await syncNotifications(latestItems.current);
              }
            })();
          }, 450);
        }
      })();
    });
    return () => subscription.remove();
  }, [refreshPermissionInfo, syncNotifications]);

  const refresh = useCallback(async () => {
    if (!owner) {
      latestItems.current = [];
      setRemote({ items: [] });
      setLoading(false);
      setError(undefined);
      return;
    }
    const current = ++request.current;
    setLoading(true);
    try {
      const rows = await listReminders(owner);
      if (!active.current || current !== request.current) return;
      const items = rows.flatMap(row => {
        const mapped = mapApiReminder(row);
        return mapped ? [mapped] : [];
      });
      latestItems.current = items;
      setRemote({ owner, items });
      setError(undefined);
      await syncNotifications(items);
    } catch (err) {
      if (!active.current || current !== request.current) return;
      setError(err instanceof Error ? err.message : 'Could not load saved reminders.');
    } finally {
      if (active.current && current === request.current) setLoading(false);
    }
  }, [owner, syncNotifications]);

  useEffect(() => {
    void Promise.resolve().then(refresh);
  }, [refresh]);

  // Re-sync local schedules immediately when the user toggles Notifications in Settings.
  useEffect(() => {
    if (remote.owner !== owner) return;
    if (
      lastSyncedToggle.current
      && lastSyncedToggle.current.owner === owner
      && lastSyncedToggle.current.enabled === notificationsEnabled
    ) {
      return;
    }
    const isInitialForOwner = !lastSyncedToggle.current || lastSyncedToggle.current.owner !== owner;
    lastSyncedToggle.current = { owner, enabled: notificationsEnabled };
    // refresh() already synced immediately on initial load for this owner.
    if (isInitialForOwner) return;
    void syncNotifications(latestItems.current);
  }, [notificationsEnabled, owner, remote.owner, syncNotifications]);

  async function save(item: Reminder) {
    if (!owner) throw new Error('Sign in to save reminders.');
    const title = item.title.trim();
    if (!title) throw new Error('Enter a reminder title.');
    const dueDate = dayNumberToIso(item.due);
    const description = item.notes.trim() || null;

    if (item.persisted) {
      const existing = remote.owner === owner ? remote.items.find(row => row.id === item.id) : undefined;
      if (!existing) throw new Error('Reminder unavailable.');
      const reminderAt = buildReminderAt(item, existing);
      let updated: ApiReminder;
      try {
        updated = await updateReminder(owner, item.id, {
          title,
          due_date: dueDate,
          reminder_at: reminderAt,
          description,
          status: item.completed ? 'completed' : 'active',
        });
      } catch (err) {
        if (err instanceof ReminderApiError && err.status === 409) {
          throw new Error(DUPLICATE_REMINDER_MESSAGE);
        }
        throw err;
      }
      if (item.completed || item.timing === 'None') {
        await cancelReminderNotification(updated.id);
      }
      await refresh();
      setCompleted(item.completed);
      return;
    }

    const reminderAt = buildReminderAt(item);
    let created: ApiReminder;
    try {
      created = await createReminder(owner, {
        title,
        due_date: dueDate,
        reminder_at: reminderAt,
        description,
        family_profile_id: item.familyProfileId ?? null,
        reminder_type: item.reminderType || 'custom',
      });
    } catch (err) {
      if (err instanceof ReminderApiError && err.status === 409) {
        throw new Error(DUPLICATE_REMINDER_MESSAGE);
      }
      throw err;
    }
    const mapped = mapApiReminder(created);
    const requiresNotification = notificationsEnabledRef.current
      && !item.completed
      && item.timing !== 'None'
      && Boolean(mapped && computeReminderTriggerDate(mapped));
    await refresh();
    setCompleted(item.completed);
    if (requiresNotification) {
      const info = await refreshPermissionInfo();
      if (info.state === 'granted') {
        await syncNotifications(latestItems.current);
      } else {
        const alreadyPrompted = await hasPromptedOwner(owner);
        const action = evaluateReminderPermissionAction({
          info,
          notificationsEnabled: notificationsEnabledRef.current,
          requiresNotification,
          alreadyPrompted,
        });
        if (action === 'blocked') {
          await markPromptedOwner(owner);
          if (active.current) setPermissionDialog('blocked');
        } else if (action === 'explain' && active.current) {
          setPermissionDialog('explain');
        }
      }
    }
  }

  const requestNotificationPermission = useCallback(async () => {
    if (requestingPermission) return notificationPermissionInfo;
    setRequestingPermission(true);
    try {
      if (owner) await markPromptedOwner(owner);
      const seq = ++permissionCheckSeq.current;
      const info = await requestReminderNotificationPermissionInfo();
      applyPermissionInfo(info, seq);
      if (info.state === 'granted') {
        await syncNotifications(latestItems.current);
      } else if (info.state === 'denied') {
        if (active.current && seq >= permissionCheckSeq.current) {
          setPermissionDialog(info.canAskAgain ? 'denied' : 'blocked');
        }
      } else if (active.current && seq >= permissionCheckSeq.current) {
        setPermissionDialog(null);
      }
      return info;
    } finally {
      if (active.current) setRequestingPermission(false);
    }
  }, [applyPermissionInfo, markPromptedOwner, notificationPermissionInfo, owner, requestingPermission, syncNotifications]);

  async function handleAllowNotifications() {
    if (!owner || requestingPermission) return;
    await requestNotificationPermission();
  }

  function handleDismissPermissionDialog() {
    if (requestingPermission) return;
    if (permissionDialog === 'explain' && owner) {
      void markPromptedOwner(owner);
    }
    setPermissionDialog(null);
  }

  const handleOpenNotificationSettings = useCallback(async () => {
    pendingSettingsReturn.current = true;
    setPermissionDialog(null);
    const opened = await openNotificationSettings();
    if (!opened) pendingSettingsReturn.current = false;
    return opened;
  }, []);

  async function toggleComplete(item: Reminder) {
    if (!owner) throw new Error('Sign in to update reminders.');
    if (!item.persisted) throw new Error('Reminder unavailable.');
    if (togglingRef.current.has(item.id)) return;

    const prevCompleted = item.completed;
    const nextCompleted = !prevCompleted;

    togglingRef.current.add(item.id);
    setTogglingIds(new Set(togglingRef.current));
    // Bump request sequence so an older in-flight refresh cannot overwrite the optimistic flip.
    request.current += 1;
    setRemote(current => {
      const base = current.owner === owner ? current.items : latestItems.current;
      const next = base.map(row =>
        row.id === item.id ? { ...row, completed: nextCompleted } : row,
      );
      latestItems.current = next;
      return { owner, items: next };
    });
    setError(undefined);

    try {
      await updateReminder(owner, item.id, { status: nextCompleted ? 'completed' : 'active' });
      if (nextCompleted) {
        await cancelReminderNotification(item.id);
      }
      togglingRef.current.delete(item.id);
      if (active.current) {
        setTogglingIds(new Set(togglingRef.current));
      }
      if (togglingRef.current.size === 0) {
        await refresh();
      }
    } catch (err) {
      togglingRef.current.delete(item.id);
      if (active.current) {
        // Restore only this item so concurrent toggles on other reminders remain intact.
        request.current += 1;
        setRemote(current => {
          if (current.owner !== owner) return current;
          const reverted = current.items.map(row =>
            row.id === item.id ? { ...row, completed: prevCompleted } : row,
          );
          latestItems.current = reverted;
          return { owner, items: reverted };
        });
        setTogglingIds(new Set(togglingRef.current));
      }
      if (err instanceof ReminderApiError && err.status === 409) {
        throw new Error(DUPLICATE_REMINDER_MESSAGE);
      }
      throw err instanceof Error ? err : new Error('Could not update reminder. Try again.');
    }
  }

  async function remove(item: Reminder) {
    if (!owner) throw new Error('Sign in to delete reminders.');
    if (!item.persisted) throw new Error('Reminder unavailable.');
    await deleteReminder(owner, item.id);
    await cancelReminderNotification(item.id);
    await refresh();
  }

  const items = remote.owner === owner ? remote.items : [];

  return (
    <ReminderContext.Provider
      value={{
        items,
        deadlines: [],
        loading,
        error,
        completed,
        setCompleted,
        save,
        toggleComplete,
        togglingIds,
        remove,
        refresh,
        notificationsEnabled,
        notificationPermission,
        notificationPermissionInfo,
        requestNotificationPermission,
        openNotificationSettings: handleOpenNotificationSettings,
      }}>
      {children}
      {permissionDialog === 'explain' && (
        <Dialog
          title="Enable Reminder Alerts"
          cancel="Not Now"
          close={handleDismissPermissionDialog}>
          <ThemedText>
            Allow notifications so Elivo can alert you before important deadlines, appointments, and reminders.
          </ThemedText>
          {notificationPermissionInfo.isExpoGo && (
            <ThemedText themeColor="textSecondary" style={Typography.caption}>
              In Expo Go on Android, local reminder alerts use Expo Go’s notification permission.
            </ThemedText>
          )}
          <Button
            label={requestingPermission ? 'Requesting…' : 'Allow Notifications'}
            disabled={requestingPermission}
            onPress={() => void handleAllowNotifications()}
          />
        </Dialog>
      )}
      {permissionDialog === 'denied' && (
        <Dialog
          title="Notifications Remain Disabled"
          cancel="Not Now"
          close={handleDismissPermissionDialog}>
          <ThemedText>
            Your reminder was saved, but notifications remain disabled. Allow notifications to receive alerts for upcoming reminders.
          </ThemedText>
          {notificationPermissionInfo.isExpoGo && (
            <ThemedText themeColor="textSecondary" style={Typography.caption}>
              In Expo Go on Android, this updates Expo Go’s notification permission.
            </ThemedText>
          )}
          <Button
            label={requestingPermission ? 'Requesting…' : 'Allow Notifications'}
            disabled={requestingPermission}
            onPress={() => void handleAllowNotifications()}
          />
        </Dialog>
      )}
      {permissionDialog === 'blocked' && (
        <Dialog
          title="Turn On Notifications"
          cancel="Not Now"
          close={handleDismissPermissionDialog}>
          <ThemedText>
            Enable notifications in your device settings to get reminder alerts.
          </ThemedText>
          <Button label="Open Settings" onPress={() => void handleOpenNotificationSettings()} />
        </Dialog>
      )}
    </ReminderContext.Provider>
  );
}

export function useReminders() {
  const state = useContext(ReminderContext);
  if (!state) throw new Error('Missing ReminderProvider');
  return state;
}
