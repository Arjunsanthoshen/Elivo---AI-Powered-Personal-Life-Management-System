import { isRunningInExpoGo } from 'expo';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import {
  addNotificationReceivedListener,
  AndroidImportance,
  AndroidNotificationPriority,
  AndroidNotificationVisibility,
  cancelScheduledNotificationAsync,
  getAllScheduledNotificationsAsync,
  getExactAlarmPermissionsAsync,
  getPermissionsAsync,
  PermissionStatus,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  type NotificationPermissionsStatus,
} from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import { localDateTimeWithOffset } from '@/lib/date';
import { dayDate, dayNumberToIso, formatDate, formatTime12Hour, reminderClock, timingOffsetDays, type Reminder } from './data';

export const REMINDER_CHANNEL_ID = 'elivo-reminders';
export const REMINDER_NOTIFICATION_PREFIX = 'elivo-reminder:';
const DEFAULT_ALERT_HOUR = 9;
const DEFAULT_ALERT_MINUTE = 0;
// Keep an already-scheduled alarm for a short window after its trigger minute
// passes so a focus/refresh sync does not cancel it while Android is delivering.
export const PENDING_DELIVERY_GRACE_MS = 5 * 60 * 1000;

export type NotificationPermissionState = 'granted' | 'denied' | 'undetermined' | 'unavailable';
export type ExactAlarmPermissionState = 'granted' | 'denied' | 'unavailable';

export function shouldShowNotificationWarning(enabled: boolean, state: NotificationPermissionState): boolean {
  return enabled && state === 'denied';
}

export type NotificationPermissionInfo = {
  state: NotificationPermissionState;
  canAskAgain: boolean;
  isExpoGo: boolean;
};

export type ReminderPermissionPromptAction = 'none' | 'explain' | 'blocked';

export type ScheduledReminderRecord = {
  identifier: string;
  title?: string | null;
  body?: string | null;
  data?: Record<string, unknown> | null;
};

export type ScheduleReminderRequest = {
  identifier: string;
  title: string;
  body: string;
  triggerDate: Date;
  data: {
    reminderId: string;
    triggerMs: number;
    fingerprint: string;
  };
};

export type NotificationDriver = {
  getPermissionState: () => Promise<NotificationPermissionState>;
  requestPermissionState: () => Promise<NotificationPermissionState>;
  getPermissionInfo?: () => Promise<NotificationPermissionInfo>;
  requestPermissionInfo?: () => Promise<NotificationPermissionInfo>;
  ensureChannel: () => Promise<void>;
  listScheduled: () => Promise<ScheduledReminderRecord[]>;
  schedule: (request: ScheduleReminderRequest) => Promise<void>;
  cancel: (identifier: string) => Promise<void>;
};

export function isExpoGoEnvironment(): boolean {
  try {
    if (isRunningInExpoGo()) return true;
  } catch {
    // Fall back to Constants checks if the Expo Go helper is unavailable.
  }
  try {
    return (
      Constants?.executionEnvironment === ExecutionEnvironment.StoreClient
      || Constants?.appOwnership === 'expo'
    );
  } catch {
    return false;
  }
}

let handlerConfigured = false;
let receivedListenerConfigured = false;
let androidChannelState: 'unknown' | 'ready' | 'expogo_fallback' = 'unknown';
let channelDiagnosticLogged = false;
let exactAlarmWarningLogged = false;

export function computeDeliveryDelayMs(triggerMs: number, receivedMs: number): number {
  return receivedMs - triggerMs;
}

export async function getExactAlarmPermissionStatus(): Promise<ExactAlarmPermissionState> {
  if (Platform.OS !== 'android') return Platform.OS === 'web' ? 'unavailable' : 'granted';
  try {
    if (typeof getExactAlarmPermissionsAsync !== 'function') return 'unavailable';
    const response = await getExactAlarmPermissionsAsync();
    if (response.granted || response.status === PermissionStatus.GRANTED) return 'granted';
    return 'denied';
  } catch {
    return 'unavailable';
  }
}

function collectErrorText(error: unknown, depth = 0): string {
  if (error == null || depth > 3) return '';
  if (typeof error === 'string') return error;
  if (error instanceof Error) {
    const parts = [error.message];
    if (error.stack) parts.push(error.stack);
    if ('cause' in error && error.cause != null) {
      parts.push(collectErrorText(error.cause, depth + 1));
    }
    return parts.join('\n');
  }
  if (typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const parts = [String(error)];
    for (const key of ['message', 'stack', 'code', 'cause']) {
      if (record[key] != null) parts.push(collectErrorText(record[key], depth + 1));
    }
    return parts.join('\n');
  }
  return String(error);
}

// Tracked upstream issue: in Expo Go SDK 58 on Android, setNotificationChannelAsync
// throws a native NullPointerException (Object.getClass() on null) — expo/expo#53907.
// Expo Modules Core places "Caused by: java.lang.NullPointerException" in error.cause
// or error.stack rather than error.message, so inspect all error layers.
function isExpoGoChannelNpe(error: unknown): boolean {
  if (!isExpoGoEnvironment()) return false;
  const text = collectErrorText(error);
  return text.includes('setNotificationChannelAsync') && text.includes('NullPointerException');
}

export function configureReminderNotifications() {
  if (Platform.OS === 'web') return;
  if (!handlerConfigured) {
    handlerConfigured = true;
    setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  }
  if (
    !receivedListenerConfigured
    && typeof __DEV__ !== 'undefined'
    && __DEV__
    && typeof addNotificationReceivedListener === 'function'
  ) {
    receivedListenerConfigured = true;
    addNotificationReceivedListener(notification => {
      const identifier = notification?.request?.identifier ?? '';
      if (!identifier.startsWith(REMINDER_NOTIFICATION_PREFIX)) return;
      const content = notification?.request?.content as { data?: Record<string, unknown> } | undefined;
      const triggerMs = typeof content?.data?.triggerMs === 'number' ? content.data.triggerMs : undefined;
      const receivedMs = Date.now();
      console.log('[reminders][timing] received', {
        identifier,
        intendedIso: triggerMs !== undefined ? new Date(triggerMs).toISOString() : null,
        receivedIso: new Date(receivedMs).toISOString(),
        deliveryDelayMs: triggerMs !== undefined ? computeDeliveryDelayMs(triggerMs, receivedMs) : null,
      });
    });
  }
}

function mapPermissionStatus(status: NotificationPermissionsStatus): NotificationPermissionState {
  if (status.status === PermissionStatus.GRANTED) return 'granted';
  if (status.granted) return 'granted';
  // Android may report the runtime status as denied while app notifications
  // have been enabled from system settings. The OS importance is the current
  // effective app-level notification setting and must win over stale status.
  // The native Android details use NotificationManagerCompat importance
  // values (0 = NONE, 1 = MIN, 2 = LOW, ...), not the JS enum values.
  if (Platform.OS === 'android' && status.android && status.android.importance > 0) return 'granted';
  if (status.status === PermissionStatus.DENIED) return 'denied';
  return 'undetermined';
}

function mapPermissionInfo(status: NotificationPermissionsStatus): NotificationPermissionInfo {
  const state = mapPermissionStatus(status);
  return {
    state,
    canAskAgain: state === 'granted' ? true : status.canAskAgain !== false,
    isExpoGo: isExpoGoEnvironment(),
  };
}

const nativeDriver: NotificationDriver = {
  getPermissionInfo: async () => {
    if (Platform.OS === 'web') {
      return { state: 'unavailable', canAskAgain: false, isExpoGo: false };
    }
    try {
      return mapPermissionInfo(await getPermissionsAsync());
    } catch {
      return { state: 'unavailable', canAskAgain: false, isExpoGo: isExpoGoEnvironment() };
    }
  },
  requestPermissionInfo: async () => {
    if (Platform.OS === 'web') {
      return { state: 'unavailable', canAskAgain: false, isExpoGo: false };
    }
    const isExpoGo = isExpoGoEnvironment();
    try {
      if (Platform.OS === 'android') {
        try {
          await nativeDriver.ensureChannel();
        } catch {
          // Channel setup failure must not block the permission request.
        }
      }
      const current = await getPermissionsAsync();
      if (current.granted) return mapPermissionInfo(current);
      if (current.canAskAgain === false) {
        return { state: 'denied', canAskAgain: false, isExpoGo };
      }
      return mapPermissionInfo(await requestPermissionsAsync());
    } catch {
      return { state: 'unavailable', canAskAgain: false, isExpoGo };
    }
  },
  getPermissionState: async () => {
    const info = await nativeDriver.getPermissionInfo!();
    return info.state;
  },
  requestPermissionState: async () => {
    const info = await nativeDriver.requestPermissionInfo!();
    return info.state;
  },
  ensureChannel: async () => {
    if (Platform.OS !== 'android') return;
    if (androidChannelState === 'ready' || androidChannelState === 'expogo_fallback') return;
    try {
      // Omit `sound` so Android uses the system default sound; passing "default"
      // makes expo-notifications look up a missing res/raw/default custom sound.
      await setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
        name: 'Reminders',
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 150, 250],
        enableVibrate: true,
        showBadge: false,
        lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
      });
      androidChannelState = 'ready';
    } catch (error) {
      if (isExpoGoChannelNpe(error)) {
        androidChannelState = 'expogo_fallback';
        if (typeof __DEV__ !== 'undefined' && __DEV__) {
          console.warn(
            '[reminders] Expo Go Android failed to create channel (expo/expo#53907); '
            + 'scheduling with the default channel instead. Dev/standalone builds use "elivo-reminders".',
          );
        }
        return;
      }
      if (typeof __DEV__ !== 'undefined' && __DEV__) {
        if (!channelDiagnosticLogged) {
          channelDiagnosticLogged = true;
          let runningInExpoGo: boolean | string = 'unavailable';
          try {
            runningInExpoGo = isRunningInExpoGo();
          } catch {
            runningInExpoGo = 'error';
          }
          const errObj = error && typeof error === 'object' ? (error as Record<string, unknown>) : null;
          console.warn('[reminders] Channel creation fallback diagnostic:', {
            executionEnvironment: Constants?.executionEnvironment ?? null,
            appOwnership: Constants?.appOwnership ?? null,
            isRunningInExpoGo: runningInExpoGo,
            isExpoGoEnvironment: isExpoGoEnvironment(),
            errorName: error instanceof Error ? error.name : typeof error,
            errorCode: errObj?.code ?? null,
            errorMessage: error instanceof Error ? error.message : String(error),
            errorCause: errObj?.cause != null ? collectErrorText(errObj.cause) : null,
          });
        }
        console.error('[reminders] Failed to create Android notification channel:', error);
      }
      throw error;
    }
  },
  listScheduled: async () => {
    if (Platform.OS === 'web') return [];
    const items = await getAllScheduledNotificationsAsync();
    return items.map(item => {
      const content = item.content as {
        title?: string | null;
        body?: string | null;
        data?: Record<string, unknown> | null;
        dataString?: string;
      };
      let data = content.data ?? null;
      if (!data && typeof content.dataString === 'string') {
        try {
          data = JSON.parse(content.dataString) as Record<string, unknown>;
        } catch {
          data = null;
        }
      }
      return {
        identifier: item.identifier,
        title: content.title,
        body: content.body,
        data,
      };
    });
  },
  schedule: async (request) => {
    if (Platform.OS === 'web') return;
    const isDev = typeof __DEV__ !== 'undefined' && __DEV__;
    const intendedMs = request.triggerDate.getTime();
    const triggerDate = new Date(intendedMs);
    const exactAlarmStatus = isDev && Platform.OS === 'android'
      ? await getExactAlarmPermissionStatus()
      : undefined;
    const startedMs = Date.now();
    const scheduledId = await scheduleNotificationAsync({
      identifier: request.identifier,
      content: {
        title: request.title,
        body: request.body,
        sound: true,
        ...(Platform.OS === 'android' && { priority: AndroidNotificationPriority.HIGH }),
        data: request.data,
      },
      trigger: {
        type: SchedulableTriggerInputTypes.DATE,
        date: triggerDate,
        ...(Platform.OS === 'android' && {
          ...(androidChannelState === 'ready' && { channelId: REMINDER_CHANNEL_ID }),
          delivery: 'alarmClock',
        }),
      },
    });
    if (isDev) {
      const finishedMs = Date.now();
      console.log('[reminders][timing] scheduled', {
        identifier: scheduledId ?? request.identifier,
        intendedIso: triggerDate.toISOString(),
        intendedMs,
        leadTimeMs: intendedMs - startedMs,
        schedulingLatencyMs: finishedMs - startedMs,
        channelMode: Platform.OS === 'android' ? androidChannelState : 'n/a',
        ...(exactAlarmStatus !== undefined && { exactAlarmStatus }),
      });
      if (Platform.OS === 'android' && exactAlarmStatus === 'denied' && !exactAlarmWarningLogged) {
        exactAlarmWarningLogged = true;
        console.warn(
          '[reminders][timing] Exact alarm permission is denied on Android; '
          + 'expo-notifications falls back from setAlarmClock() to inexact setAndAllowWhileIdle(), '
          + 'which commonly delays delivery by 5–10+ seconds (or minutes in Doze). '
          + 'Enable "Alarms & reminders" for this app/Expo Go or test in a dev build.',
        );
      }
    }
  },
  cancel: async (identifier) => {
    if (Platform.OS === 'web') return;
    await cancelScheduledNotificationAsync(identifier);
  },
};

export function reminderNotificationId(reminderId: string): string {
  return `${REMINDER_NOTIFICATION_PREFIX}${reminderId}`;
}

export function notificationBodyFor(reminder: Reminder): string {
  const clock = formatTime12Hour(reminderClock(reminder));
  const dueText = `Due ${formatDate(reminder.due)}${clock ? ` · ${clock}` : ''}`;
  const note = reminder.notes.trim();
  return note ? `${dueText} — ${note}` : dueText;
}

/**
 * Compute the local fire time for a reminder.
 * - Completed reminders or timing='None' never schedule a notification.
 * - Journey reminders with an explicit clock timestamp use that timestamp.
 * - Day-offset timings fire at 09:00 local time on (dueDate - offsetDays).
 * - Returns null when the computed trigger time is already in the past.
 */
export function computeReminderTriggerDate(reminder: Reminder, now = new Date()): Date | null {
  if (reminder.completed || reminder.timing === 'None') return null;
  if (reminder.time?.trim()) {
    const offset = timingOffsetDays(reminder.timing) ?? 0;
    const localIso = localDateTimeWithOffset(dayNumberToIso(reminder.due - offset), reminder.time.trim());
    if (localIso) {
      const exact = new Date(localIso);
      if (!Number.isNaN(exact.getTime()) && exact.getTime() > now.getTime()) {
        return exact;
      }
      return null;
    }
  }
  if (reminder.scheduledAt && reminderClock(reminder)) {
    const exact = new Date(reminder.scheduledAt);
    if (!Number.isNaN(exact.getTime())) {
      // Strip the 1 ms explicit-time marker so alerts fire on the exact minute.
      if (exact.getUTCMilliseconds() === 1) exact.setUTCMilliseconds(0);
      if (exact.getTime() > now.getTime()) {
        return exact;
      }
    }
    return null;
  }
  const offset = timingOffsetDays(reminder.timing);
  if (offset === null) return null;
  const dueDate = dayDate(reminder.due - offset);
  const localTrigger = new Date(
    dueDate.getUTCFullYear(),
    dueDate.getUTCMonth(),
    dueDate.getUTCDate(),
    DEFAULT_ALERT_HOUR,
    DEFAULT_ALERT_MINUTE,
    0,
    0,
  );
  return localTrigger.getTime() > now.getTime() ? localTrigger : null;
}

function fingerprintFor(title: string, body: string, triggerMs: number): string {
  return `${triggerMs}|${title}|${body}`;
}

export async function getReminderNotificationPermissionInfo(
  driver: NotificationDriver = nativeDriver,
): Promise<NotificationPermissionInfo> {
  try {
    if (driver.getPermissionInfo) return await driver.getPermissionInfo();
    const state = await driver.getPermissionState();
    return { state, canAskAgain: state !== 'denied' && state !== 'unavailable', isExpoGo: isExpoGoEnvironment() };
  } catch {
    return { state: 'unavailable', canAskAgain: false, isExpoGo: isExpoGoEnvironment() };
  }
}

export async function requestReminderNotificationPermissionInfo(
  driver: NotificationDriver = nativeDriver,
): Promise<NotificationPermissionInfo> {
  try {
    configureReminderNotifications();
    const current = await getReminderNotificationPermissionInfo(driver);
    if (current.state === 'granted' || current.state === 'unavailable') {
      if (current.state === 'granted') await driver.ensureChannel();
      return current;
    }
    if (current.state === 'denied' && !current.canAskAgain) {
      return current;
    }
    const info: NotificationPermissionInfo = driver.requestPermissionInfo
      ? await driver.requestPermissionInfo()
      : await driver.requestPermissionState().then(state => ({
          state,
          canAskAgain: state !== 'denied' && state !== 'unavailable',
          isExpoGo: isExpoGoEnvironment(),
        }));
    if (info.state === 'granted') await driver.ensureChannel();
    return info;
  } catch {
    return { state: 'unavailable', canAskAgain: false, isExpoGo: isExpoGoEnvironment() };
  }
}

export function evaluateReminderPermissionAction(input: {
  info: NotificationPermissionInfo;
  notificationsEnabled: boolean;
  requiresNotification: boolean;
  alreadyPrompted: boolean;
}): ReminderPermissionPromptAction {
  if (!input.notificationsEnabled || !input.requiresNotification) return 'none';
  if (input.info.state === 'granted' || input.info.state === 'unavailable') return 'none';
  if (input.alreadyPrompted) return 'none';
  if (input.info.state === 'denied' && !input.info.canAskAgain) return 'blocked';
  return 'explain';
}

export async function openNotificationSettings(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    await Linking.openSettings();
    return true;
  } catch {
    return false;
  }
}

export async function getReminderNotificationPermission(driver: NotificationDriver = nativeDriver): Promise<NotificationPermissionState> {
  return (await getReminderNotificationPermissionInfo(driver)).state;
}

export async function requestReminderNotificationPermission(driver: NotificationDriver = nativeDriver): Promise<NotificationPermissionState> {
  return (await requestReminderNotificationPermissionInfo(driver)).state;
}

export async function cancelReminderNotification(reminderId: string, driver: NotificationDriver = nativeDriver): Promise<void> {
  try {
    await driver.cancel(reminderNotificationId(reminderId));
  } catch {
    // Non-fatal: backend state remains authoritative.
  }
}

export type SyncNotificationsResult = {
  permission: NotificationPermissionState;
  scheduled: number;
  cancelled: number;
};

/**
 * Reconcile OS-scheduled reminder notifications against the authoritative backend list.
 * Avoids duplicate alerts, cancels completed/deleted/disabled reminders, reschedules
 * edited ones, and restores missing schedules after app restart.
 */
export async function syncReminderNotifications(
  reminders: Reminder[],
  enabled: boolean,
  options: { now?: Date; driver?: NotificationDriver; requestPermission?: boolean } = {},
): Promise<SyncNotificationsResult> {
  const driver = options.driver ?? nativeDriver;
  const now = options.now ?? new Date();
  configureReminderNotifications();

  const permission = options.requestPermission && enabled
    ? await driver.requestPermissionState()
    : await driver.getPermissionState();

  if (permission === 'unavailable') {
    return { permission, scheduled: 0, cancelled: 0 };
  }

  const existing = await driver.listScheduled();
  const managed = existing.filter(item => item.identifier.startsWith(REMINDER_NOTIFICATION_PREFIX));

  if (!enabled || permission !== 'granted') {
    let cancelled = 0;
    for (const item of managed) {
      await driver.cancel(item.identifier);
      cancelled++;
    }
    return { permission, scheduled: 0, cancelled };
  }

  await driver.ensureChannel();

  const nowMs = now.getTime();
  const desired = new Map<string, ScheduleReminderRequest>();
  const keepIfScheduled = new Map<string, string>();
  for (const reminder of reminders) {
    if (!reminder.id) continue;
    const rawTriggerDate = computeReminderTriggerDate(reminder, new Date(0));
    if (!rawTriggerDate) continue;
    const identifier = reminderNotificationId(reminder.id);
    const title = reminder.title.trim();
    const body = notificationBodyFor(reminder);
    const triggerMs = rawTriggerDate.getTime();
    const fingerprint = fingerprintFor(title, body, triggerMs);
    if (triggerMs > nowMs) {
      desired.set(identifier, {
        identifier,
        title,
        body,
        triggerDate: rawTriggerDate,
        data: {
          reminderId: reminder.id,
          triggerMs,
          fingerprint,
        },
      });
    } else if (nowMs - triggerMs <= PENDING_DELIVERY_GRACE_MS) {
      // Do not cancel an alarm whose minute just passed while the OS is still
      // delivering it; still cancel immediately if edited, completed, or deleted.
      keepIfScheduled.set(identifier, fingerprint);
    }
  }

  const existingById = new Map<string, ScheduledReminderRecord>();
  let cancelled = 0;
  for (const item of managed) {
    const target = desired.get(item.identifier);
    const currentFingerprint = typeof item.data?.fingerprint === 'string' ? item.data.fingerprint : undefined;
    const keepFingerprint = keepIfScheduled.get(item.identifier);
    if (target && currentFingerprint === target.data.fingerprint) {
      existingById.set(item.identifier, item);
    } else if (keepFingerprint && currentFingerprint === keepFingerprint) {
      existingById.set(item.identifier, item);
    } else {
      await driver.cancel(item.identifier);
      cancelled++;
    }
  }

  let scheduled = 0;
  for (const [identifier, target] of desired) {
    if (existingById.has(identifier)) continue;
    await driver.schedule(target);
    scheduled++;
  }

  return { permission, scheduled, cancelled };
}
