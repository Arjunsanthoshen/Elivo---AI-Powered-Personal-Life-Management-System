import { createContext, useContext, useState, type PropsWithChildren } from 'react';
import type { Reminder } from './data';

type ReminderData = { items: Reminder[]; deadlines: Reminder[] };
type Store = ReminderData & {
  completed: boolean;
  setCompleted: (value: boolean) => void;
  save: (item: Reminder) => void;
};
const ReminderContext = createContext<Store | null>(null);

export function ReminderProvider({ children }: PropsWithChildren) {
  const [data, setData] = useState<ReminderData>({ items: [], deadlines: [] });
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
