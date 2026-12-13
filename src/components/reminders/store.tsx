import { createContext, useContext, useState, type PropsWithChildren } from 'react';
import { seed, today, type Reminder } from './data';

type Store = ReturnType<typeof seed> & {
  completed: boolean;
  setCompleted: (value: boolean) => void;
  save: (item: Reminder) => void;
};
const ReminderContext = createContext<Store | null>(null);

export function ReminderProvider({ children }: PropsWithChildren) {
  const [data, setData] = useState(() => seed(today()));
  const [completed, setCompleted] = useState(false);
  function save(item: Reminder) {
    setData((previous) => {
      const saved = {
        ...item,
        title: item.title.trim(),
        id: item.id || 'custom-' + previous.items.length,
      };
      const items = previous.items.some((existing) => existing.id === saved.id)
        ? previous.items.map((existing) => (existing.id === saved.id ? saved : existing))
        : [...previous.items, saved];
      return { ...previous, items };
    });
    setCompleted(item.completed);
  }
  return (
    <ReminderContext.Provider value={{ ...data, completed, setCompleted, save }}>
      {children}
    </ReminderContext.Provider>
  );
}
export function useReminders() {
  const state = useContext(ReminderContext);
  if (!state) throw new Error('Missing ReminderProvider');
  return state;
}
