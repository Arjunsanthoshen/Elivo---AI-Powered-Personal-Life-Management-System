import { formatDayNumber, localDateTimeWithOffset } from '@/lib/date';

// Calendar days, independent of daylight saving or the device's UTC offset.
const dayMs = 86400000;
export function dayNumber(year: number, month: number, date: number) {
  return Date.UTC(year, month, date) / dayMs;
}
export function dayNumberFromIso(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const candidate = new Date(Date.UTC(year, month - 1, date));
  if (candidate.getUTCFullYear() !== year || candidate.getUTCMonth() !== month - 1 || candidate.getUTCDate() !== date) {
    return null;
  }
  return candidate.getTime() / dayMs;
}
export function dayNumberInTimeZone(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = Number(parts.find(part => part.type === 'year')?.value);
  const month = Number(parts.find(part => part.type === 'month')?.value);
  const day = Number(parts.find(part => part.type === 'day')?.value);
  return dayNumber(year, month - 1, day);
}
export function today() {
  const now = new Date();
  return dayNumber(now.getFullYear(), now.getMonth(), now.getDate());
}
export function dayDate(day: number) {
  return new Date(day * dayMs);
}
export function dayNumberToIso(day: number): string {
  return new Date(day * dayMs).toISOString().slice(0, 10);
}
export function formatDate(day: number) {
  return formatDayNumber(day);
}

export const timings = [
  'On due date',
  '1 day before due date',
  '3 days before due date',
  '7 days before due date',
  '14 days before due date',
  'None',
] as const;
const timingOffsets = [0, 1, 3, 7, 14] as const;
export function timingOffsetDays(timing: (typeof timings)[number]): number | null {
  const index = timings.indexOf(timing);
  return index >= 0 && index < timingOffsets.length ? timingOffsets[index] : null;
}
export function isDateOnlyReminderAt(scheduledAt?: string | null): boolean {
  if (!scheduledAt) return false;
  const parsed = new Date(scheduledAt);
  if (Number.isNaN(parsed.getTime())) return false;
  return (
    parsed.getUTCHours() === 0
    && parsed.getUTCMinutes() === 0
    && parsed.getUTCSeconds() === 0
    && parsed.getUTCMilliseconds() === 0
  );
}

/**
 * Mark an explicitly selected wall-clock reminder time with a 1 ms sub-second
 * sentinel so it never collides with the 00:00:00.000Z date-only placeholder
 * (for example, 05:30 AM in Asia/Kolkata, 00:00 in UTC, or 19:00 in UTC-5).
 */
export function withExplicitTimeMarker(localIsoWithOffset: string): string {
  const match = /^(\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(\.\d+)?([+-]\d{2}:\d{2}|Z)$/.exec(localIsoWithOffset.trim());
  if (!match) return localIsoWithOffset;
  if (match[2] && Number(match[2].slice(1)) !== 0) return localIsoWithOffset.trim();
  return `${match[1]}.001${match[3]}`;
}

export function buildReminderAt(item: Reminder, existing?: Reminder): string | null {
  const offset = timingOffsetDays(item.timing);
  if (offset === null) return null;
  const trimmedTime = item.time?.trim();
  if (trimmedTime) {
    const targetIso = dayNumberToIso(item.due - offset);
    const scheduled = localDateTimeWithOffset(targetIso, trimmedTime);
    if (!scheduled) throw new Error('Select a valid time.');
    return withExplicitTimeMarker(scheduled);
  }
  if (item.time === '') {
    return new Date((item.due - offset) * dayMs).toISOString();
  }
  if (existing && existing.timing === item.timing && existing.scheduledAt) {
    const clock = reminderClock(existing);
    if (item.due === existing.due) return existing.scheduledAt;
    if (clock) {
      const targetIso = dayNumberToIso(item.due - offset);
      const scheduled = localDateTimeWithOffset(targetIso, clock);
      if (!scheduled) throw new Error('Select a valid time.');
      return withExplicitTimeMarker(scheduled);
    }
  }
  return new Date((item.due - offset) * dayMs).toISOString();
}

export function timingFromScheduledAt(due: number, scheduledAt?: string | null): (typeof timings)[number] {
  if (!scheduledAt) return 'None';
  const parsed = new Date(scheduledAt);
  if (Number.isNaN(parsed.getTime())) return 'None';
  const scheduledDay = isDateOnlyReminderAt(scheduledAt)
    ? Math.floor(parsed.getTime() / dayMs)
    : dayNumber(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  const index = timingOffsets.indexOf((due - scheduledDay) as (typeof timingOffsets)[number]);
  return index >= 0 ? timings[index] : 'On due date';
}
export type Reminder = {
  id: string;
  title: string;
  due: number;
  icon: 'shield' | 'tuition' | 'car' | 'card' | 'date';
  document?: string;
  familyProfileId?: string | null;
  timing: (typeof timings)[number];
  notes: string;
  completed: boolean;
  reviewed?: boolean;
  persisted?: boolean;
  scheduledAt?: string;
  time?: string;
  reminderType?: string;
};

export function normalizeReminderTitle(title: string) {
  return title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function reminderDuplicateKey(title: string, due: number, familyProfileId?: string | null) {
  return `${familyProfileId ?? 'personal'}\n${due}\n${normalizeReminderTitle(title)}`;
}
export function newReminder(day: number): Reminder {
  return { id: '', title: '', due: day, icon: 'date', timing: timings[1], notes: '', completed: false };
}
export function dueCountdownLabel(due: number, referenceDay: number, completed = false): string {
  if (completed) return 'Completed';
  const days = Math.round(due - referenceDay);
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due in 1 day';
  if (days > 1) return `Due in ${days} days`;
  if (days === -1) return 'Overdue by 1 day';
  return `Overdue by ${Math.abs(days)} days`;
}

export function groupReminders(items: Reminder[], completed: boolean, day: number) {
  const groups = new Map<string, Reminder[]>();
  const sorted = items.filter((item) => item.completed === completed).sort((a, b) => a.due - b.due);
  for (const item of sorted) {
    const days = Math.round(item.due - day);
    const label = completed
      ? 'Completed'
      : days < 0
        ? 'Overdue'
        : days === 0
          ? 'Due Today'
          : days === 1
            ? 'Due Tomorrow'
            : days <= 14
              ? 'Next 14 Days'
              : days <= 30
                ? 'Next 30 Days'
                : 'Due Later';
    const group = groups.get(label);
    if (group) group.push(item);
    else groups.set(label, [item]);
  }
  return Array.from(groups);
}

export function formatTime12Hour(value?: string): string {
  const trimmed = value?.trim() || '';
  if (!trimmed) return '';
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) return '';
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return '';
  const period = hh >= 12 ? 'PM' : 'AM';
  const hour12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${hour12}:${String(mm).padStart(2, '0')} ${period}`;
}

export function reminderClock(item: Reminder): string | undefined {
  if (item.time?.trim()) {
    const match = /^(\d{2}):(\d{2})$/.exec(item.time.trim());
    if (match && Number(match[1]) <= 23 && Number(match[2]) <= 59) return item.time.trim();
  }
  if (!item.scheduledAt) return undefined;
  const date = new Date(item.scheduledAt);
  if (Number.isNaN(date.getTime())) return undefined;
  // Date-only proposals and day-offset timings store 00:00:00.000Z placeholders.
  // Explicit selected times carry a 1 ms marker or non-zero UTC time component.
  if (isDateOnlyReminderAt(item.scheduledAt)) {
    return undefined;
  }
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
