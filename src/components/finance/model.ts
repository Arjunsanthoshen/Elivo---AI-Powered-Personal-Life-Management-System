export const categories = {
  Income: ['Salary', 'Freelance', 'Investments', 'Other'],
  Expense: ['Food', 'Transport', 'Shopping', 'Bills', 'Health', 'Entertainment', 'Other'],
} as const;
export const sources = ['Manual', 'SMS'] as const;
export const repeats = ['Never', 'Monthly', 'Yearly'] as const;
export const reminders = ['On due date', '1 day before', '3 days before', '7 days before', '30 days before'] as const;

export type Kind = keyof typeof categories;
export type Transaction = {
  id: string; name: string; amount: number; date: string; kind: Kind;
  category: string; source: typeof sources[number]; note: string;
};
export type PlannedExpense = {
  id: string; name: string; amount: number; date: string;
  repeat: typeof repeats[number]; reminder: typeof reminders[number];
};

export function dateKey(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
}

export function asDate(key: string) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function monthStart(date: Date, offset = 0) {
  return new Date(date.getFullYear(), date.getMonth() + offset, 1);
}

export function dateLabel(key: string) {
  return asDate(key).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function money(paise: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: paise % 100 ? 2 : 0 }).format(paise / 100);
}

export function parseAmount(value: string) {
  const text = value.trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return 0;
  const [rupees, fraction = ''] = text.split('.');
  return Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
}

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

export function occurrence(expense: PlannedExpense, month: Date) {
  const start = asDate(expense.date);
  if (month < monthStart(start)) return null;
  if (expense.repeat === 'Never') return +monthStart(start) === +month ? expense.date : null;
  if (expense.repeat === 'Yearly' && start.getMonth() !== month.getMonth()) return null;
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return dateKey(new Date(month.getFullYear(), month.getMonth(), Math.min(start.getDate(), last)));
}

export function nextOccurrence(expense: PlannedExpense, from: string) {
  if (expense.date >= from) return expense.date;
  if (expense.repeat === 'Never') return null;
  const month = monthStart(asDate(from));
  const start = asDate(expense.date);
  const offset = expense.repeat === 'Monthly' ? 0 : (start.getMonth() - month.getMonth() + 12) % 12;
  const next = occurrence(expense, monthStart(month, offset));
  return next && next >= from ? next : occurrence(expense, monthStart(month, offset + (expense.repeat === 'Monthly' ? 1 : 12)));
}
