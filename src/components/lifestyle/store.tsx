import { createContext, useContext, useState, type PropsWithChildren } from 'react';

import {
  habitConfigs,
  initialWeeklyBars,
  type HabitKey,
} from '@/components/lifestyle/data';

export type HabitValues = Record<HabitKey, string>;

type LifestyleState = {
  habits: HabitValues;
  weeklyBars: Record<'sleep' | 'steps' | 'water', number[]>;
  saveHabits: (next: HabitValues) => void;
};

const defaultHabits: HabitValues = {
  sleep: habitConfigs[0].defaultOption,
  steps: habitConfigs[1].defaultOption,
  water: habitConfigs[2].defaultOption,
  exercise: habitConfigs[3].defaultOption,
};

const LifestyleContext = createContext<LifestyleState | null>(null);

export function LifestyleProvider({ children }: PropsWithChildren) {
  const [habits, setHabits] = useState<HabitValues>(defaultHabits);
  const [weeklyBars, setWeeklyBars] = useState(initialWeeklyBars);

  function saveHabits(next: HabitValues) {
    setHabits(next);
    const ratioOf = (key: 'sleep' | 'steps' | 'water') => {
      const config = habitConfigs.find((item) => item.key === key);
      return config?.options.find((opt) => opt.label === next[key])?.ratio ?? 0.7;
    };
    setWeeklyBars((prev) => ({
      sleep: [...prev.sleep.slice(0, 6), ratioOf('sleep')],
      steps: [...prev.steps.slice(0, 6), ratioOf('steps')],
      water: [...prev.water.slice(0, 6), ratioOf('water')],
    }));
  }

  return (
    <LifestyleContext.Provider value={{ habits, weeklyBars, saveHabits }}>
      {children}
    </LifestyleContext.Provider>
  );
}

export function useLifestyle() {
  const ctx = useContext(LifestyleContext);
  if (!ctx) throw new Error('useLifestyle requires a LifestyleProvider');
  return ctx;
}
