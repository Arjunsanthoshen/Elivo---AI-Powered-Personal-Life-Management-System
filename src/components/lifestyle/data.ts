export type DailyHabitRecord = {
  date: string;
  sleepMinutes: number | null;
  steps: number | null;
  waterMillilitres: number | null;
  exerciseMinutes: number | null;
};

export type HabitKey = 'sleepMinutes' | 'steps' | 'waterMillilitres' | 'exerciseMinutes';

export function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function lastSevenDays(today = new Date()) {
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    date.setDate(date.getDate() - (6 - index));
    return { key: localDateKey(date), label: date.toLocaleDateString(undefined, { weekday: 'short' }) };
  });
}

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  return localDateKey(new Date(year, month - 1, day)) === value;
}

export function isFiniteInRange(value: unknown, max: number) {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max);
}

export function validRecord(value: unknown): value is DailyHabitRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<DailyHabitRecord>;
  return isValidDateKey(record.date) &&
    (record.sleepMinutes === null || (Number.isInteger(record.sleepMinutes) && isFiniteInRange(record.sleepMinutes, 1440))) &&
    (record.steps === null || (Number.isInteger(record.steps) && isFiniteInRange(record.steps, 1_000_000))) &&
    (record.waterMillilitres === null || (Number.isInteger(record.waterMillilitres) && isFiniteInRange(record.waterMillilitres, 100_000))) &&
    (record.exerciseMinutes === null || (Number.isInteger(record.exerciseMinutes) && isFiniteInRange(record.exerciseMinutes, 1440)));
}

export function formatSleep(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours && remainder) return `${hours}h ${remainder}m`;
  if (hours) return `${hours}h`;
  return `${remainder}m`;
}

export function formatWater(millilitres: number) {
  const litres = millilitres / 1000;
  const display = Number.isInteger(litres)
    ? litres.toFixed(0)
    : litres.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  return `${display} L`;
}

export function recordHasValues(record: DailyHabitRecord) {
  return record.sleepMinutes !== null || record.steps !== null ||
    record.waterMillilitres !== null || record.exerciseMinutes !== null;
}
