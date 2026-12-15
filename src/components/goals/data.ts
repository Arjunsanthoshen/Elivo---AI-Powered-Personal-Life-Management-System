export type GoalActivity = {
  id: string;
  amount: number;
  date: string;
};

export type SavingsGoal = {
  id: string;
  name: string;
  icon: string;
  saved: number;
  target: number;
  targetDate: string;
  activity: GoalActivity[];
};

export const initialGoals: SavingsGoal[] = [
  {
    id: 'new-phone',
    name: 'New Phone',
    icon: '📱',
    saved: 8000,
    target: 24000,
    targetDate: '2027-06-30',
    activity: [
      { id: 'phone-1', amount: 3000, date: '2026-11-15' },
      { id: 'phone-2', amount: 5000, date: '2026-12-01' },
    ],
  },
  {
    id: 'weekend-trip',
    name: 'Weekend Trip',
    icon: '✈️',
    saved: 15000,
    target: 40000,
    targetDate: '2027-04-10',
    activity: [
      { id: 'trip-1', amount: 5000, date: '2026-10-20' },
      { id: 'trip-2', amount: 10000, date: '2026-12-05' },
    ],
  },
];

export function formatMoney(amount: number) {
  return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(amount)}`;
}

export function formatMoneyInput(value: string) {
  const digits = value.replace(/\D/g, '');
  return digits ? new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Number(digits)) : '';
}

export function formatGoalDate(value: string) {
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function parseGoalDate(value: string) {
  const match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(year, month - 1, day, 12);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
