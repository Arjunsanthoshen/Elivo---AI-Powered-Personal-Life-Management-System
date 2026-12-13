// Calendar days, independent of daylight saving or the device's UTC offset.
const dayMs = 86400000;
export function dayNumber(year: number, month: number, date: number) {
  return Date.UTC(year, month, date) / dayMs;
}
export function today() {
  const now = new Date();
  return dayNumber(now.getFullYear(), now.getMonth(), now.getDate());
}
export function dayDate(day: number) {
  return new Date(day * dayMs);
}
export function formatDate(day: number) {
  return dayDate(day).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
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
  timing: (typeof timings)[number];
  notes: string;
  completed: boolean;
  reviewed?: boolean;
};
export function newReminder(day: number): Reminder {
  return { id: '', title: '', due: day, icon: 'date', timing: timings[1], notes: '', completed: false };
}
export function seed(day: number) {
  const base = newReminder(day);
  const deadlines: Reminder[] = [
    {
      ...base,
      id: 'insurance',
      title: 'Insurance Renewal',
      icon: 'shield',
      due: day + 14,
      document: 'policy',
      timing: timings[3],
      notes: 'Renew the policy and update the coverage details.',
    },
    { ...base, id: 'tuition', title: 'Tuition Fee', icon: 'tuition', due: day + 30, document: 'fee' },
    { ...base, id: 'lease', title: 'Lease Renewal', due: day + 121, document: 'lease' },
  ];
  const items: Reminder[] = [
    deadlines[0],
    deadlines[1],
    { ...base, id: 'service', title: 'Vehicle Service', due: day + 70, icon: 'car' },
    { ...base, id: 'credit', title: 'Credit Card Bill', due: day + 80, icon: 'card' },
    { ...base, id: 'paid', title: 'Electricity Bill', due: day - 3, completed: true, icon: 'card' },
  ];
  return { deadlines, items };
}
export function groupReminders(items: Reminder[], completed: boolean, day: number) {
  const groups = new Map<string, Reminder[]>();
  const sorted = items.filter((item) => item.completed === completed).sort((a, b) => a.due - b.due);
  for (const item of sorted) {
    const days = item.due - day;
    const label = completed
      ? 'Completed'
      : days < 0
        ? 'Overdue'
        : days <= 14
          ? 'Due in 14 Days'
          : days <= 30
            ? 'Due in 30 Days'
            : 'Due Later';
    const group = groups.get(label);
    if (group) group.push(item);
    else groups.set(label, [item]);
  }
  return Array.from(groups);
}
