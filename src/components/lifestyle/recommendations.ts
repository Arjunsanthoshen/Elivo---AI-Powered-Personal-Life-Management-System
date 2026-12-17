import type { DailyHabitRecord } from './data';

export type LifestyleSuggestion = {
  id: string;
  title: string;
  description: string;
  icon: 'bed' | 'water' | 'walk' | 'exercise';
  tips: string[];
};

const generalSuggestions: LifestyleSuggestion[] = [
  {
    id: 'bedtime',
    title: 'Keep a Consistent Bedtime',
    description: 'Try going to bed around the same time each night to support a more balanced, refreshed routine.',
    icon: 'bed',
    tips: ['Choose a wind-down time that fits your day.', 'A calm, repeatable evening routine can make it easier to settle in.'],
  },
  {
    id: 'water-breaks',
    title: 'Add Water Breaks',
    description: 'A gentle reminder to sip water regularly through the day can help you stay energized and focused.',
    icon: 'water',
    tips: ['Pair a water break with a routine you already have.', 'Keep a glass or bottle nearby if that makes the habit easier.'],
  },
];

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function getLifestyleSuggestions(records: DailyHabitRecord[]): LifestyleSuggestion[] {
  const ordered = [...records].sort((a, b) => b.date.localeCompare(a.date));
  const withSleep = ordered.filter((record) => record.sleepMinutes !== null);
  const withSteps = ordered.filter((record) => record.steps !== null);
  const withWater = ordered.filter((record) => record.waterMillilitres !== null);
  const suggestions = [...generalSuggestions];

  if (withSleep.length >= 3) {
    const values = withSleep.slice(0, 7).map((record) => record.sleepMinutes as number);
    const spread = Math.max(...values) - Math.min(...values);
    if (spread >= 120) suggestions.unshift({
      id: 'sleep-variation',
      title: 'Notice Your Sleep Rhythm',
      description: 'Your logged sleep durations have varied recently. A steady wind-down routine may help your evenings feel more predictable.',
      icon: 'bed',
      tips: ['Look for small changes that make your evenings feel calmer.', 'Sleep duration alone does not tell the whole story, so use this as a gentle reflection.'],
    });
  }
  if (withSteps.length >= 3) {
    const values = withSteps.slice(0, 7).map((record) => record.steps as number);
    const recent = values.slice(0, Math.min(3, values.length));
    if (median(recent) < median(values)) suggestions.push({
      id: 'movement-break',
      title: 'Make Room for a Movement Break',
      description: 'Your recent step counts are a little lower than your logged week. A short walk or stretch could be a simple way to add movement if it suits your day.',
      icon: 'walk',
      tips: ['Try a brief walk between tasks or after a meal.', 'Choose a pace and activity that feels comfortable for you.'],
    });
  }
  if (withWater.length >= 3) {
    const values = withWater.slice(0, 7).map((record) => record.waterMillilitres as number);
    const recent = values.slice(0, Math.min(3, values.length));
    if (median(recent) < median(values)) suggestions.push({
      id: 'water-rhythm',
      title: 'Find a Water Break Rhythm',
      description: 'Your recent water logs are lower than earlier logged days. Gentle reminders can help you keep your own routine in view.',
      icon: 'water',
      tips: ['Try linking a sip of water to a regular daily activity.', 'Your hydration needs vary; use your own context and guidance.'],
    });
  }

  return suggestions.slice(0, 3);
}
