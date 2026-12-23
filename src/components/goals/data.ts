import { formatDisplayDate, parseDisplayDate } from '@/lib/date';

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
  return formatDisplayDate(value, value);
}

export function parseGoalDate(value: string) {
  return parseDisplayDate(value);
}
