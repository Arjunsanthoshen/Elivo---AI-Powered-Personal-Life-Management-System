import { formatDayNumber } from '@/lib/date';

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

export function reminderClock(item: Reminder): string | undefined {
  if (item.reminderType !== 'journey' || !item.scheduledAt) return undefined;
  const date = new Date(item.scheduledAt);
  if (Number.isNaN(date.getTime())) return undefined;
  // Date-only proposals use midnight UTC; show a clock time only when a
  // separate scheduled journey time is stored.
  if (date.toISOString() === dayDate(item.due).toISOString()) return undefined;
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}
