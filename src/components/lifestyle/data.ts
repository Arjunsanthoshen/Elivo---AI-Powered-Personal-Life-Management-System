import type { AndroidSymbol, SFSymbol } from 'expo-symbols';

export type HabitKey = 'sleep' | 'steps' | 'water' | 'exercise';

export type HabitOption = {
  label: string;
  ratio: number; // 0.2 to 1.0 for 7-day bar height
  snapshotValue?: string;
};

export type HabitConfig = {
  key: HabitKey;
  title: string;
  subtitle?: string;
  icon: { ios: SFSymbol; android: AndroidSymbol };
  defaultOption: string;
  options: HabitOption[];
};

export const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export const habitConfigs: HabitConfig[] = [
  {
    key: 'sleep',
    title: 'Sleep',
    icon: { ios: 'bed.double.fill', android: 'bed' },
    defaultOption: '7 h 15 m',
    options: [
      { label: '6 h 00 m', ratio: 0.55, snapshotValue: '6h 00m' },
      { label: '6 h 30 m', ratio: 0.65, snapshotValue: '6h 30m' },
      { label: '7 h 00 m', ratio: 0.78, snapshotValue: '7h 00m' },
      { label: '7 h 15 m', ratio: 0.82, snapshotValue: '7h 15m' },
      { label: '7 h 45 m', ratio: 0.9, snapshotValue: '7h 45m' },
      { label: '8 h 00 m', ratio: 0.95, snapshotValue: '8h 00m' },
      { label: '8 h 30 m', ratio: 1.0, snapshotValue: '8h 30m' },
    ],
  },
  {
    key: 'steps',
    title: 'Steps',
    icon: { ios: 'figure.walk', android: 'directions_walk' },
    defaultOption: '6,200',
    options: [
      { label: '3,000', ratio: 0.35 },
      { label: '4,500', ratio: 0.5 },
      { label: '6,200', ratio: 0.68 },
      { label: '8,000', ratio: 0.84 },
      { label: '10,000', ratio: 0.96 },
      { label: '12,000', ratio: 1.0 },
    ],
  },
  {
    key: 'water',
    title: 'Water',
    icon: { ios: 'drop.fill', android: 'water_drop' },
    defaultOption: '1.5 L',
    options: [
      { label: '1.0 L', ratio: 0.42 },
      { label: '1.5 L', ratio: 0.62 },
      { label: '2.0 L', ratio: 0.8 },
      { label: '2.5 L', ratio: 0.92 },
      { label: '3.0 L', ratio: 1.0 },
    ],
  },
  {
    key: 'exercise',
    title: 'Exercise',
    subtitle: 'Duration',
    icon: { ios: 'dumbbell.fill', android: 'fitness_center' },
    defaultOption: '30 min',
    options: [
      { label: '15 min', ratio: 0.4 },
      { label: '30 min', ratio: 0.68 },
      { label: '45 min', ratio: 0.85 },
      { label: '60 min', ratio: 1.0 },
    ],
  },
];

export const initialWeeklyBars: Record<'sleep' | 'steps' | 'water', number[]> = {
  sleep: [0.76, 0.64, 0.84, 0.72, 0.88, 0.92, 0.82],
  steps: [0.58, 0.74, 0.62, 0.86, 0.78, 0.92, 0.68],
  water: [0.64, 0.78, 0.54, 0.82, 0.72, 0.88, 0.62],
};

export type LifestyleInsight = {
  id: string;
  title: string;
  description: string;
  tip: string;
  icon: { ios: SFSymbol; android: AndroidSymbol };
};

export const lifestyleInsights: LifestyleInsight[] = [
  {
    id: 'bedtime',
    title: 'Keep a Consistent Bedtime',
    description:
      'Try going to bed around the same time each night to support a more balanced, refreshed routine.',
    tip: 'Aim for a 15-minute wind-down window before bed—dimming screens and keeping your sleep schedule within 30 minutes even on weekends helps stabilize energy.',
    icon: { ios: 'bed.double.fill', android: 'bed' },
  },
  {
    id: 'water-breaks',
    title: 'Add Water Breaks',
    description:
      'A gentle reminder to sip water regularly through the day can help you stay energized and focused.',
    tip: 'Keep a 500 mL bottle at your desk and take a few sips between tasks—three refills easily reaches your 1.5 L daily baseline.',
    icon: { ios: 'drop.fill', android: 'water_drop' },
  },
];

export function formatSnapshotValue(key: HabitKey, selected: string): string {
  const config = habitConfigs.find((item) => item.key === key);
  const option = config?.options.find((opt) => opt.label === selected);
  return option?.snapshotValue ?? selected;
}
