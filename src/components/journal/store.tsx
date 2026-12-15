import { useSession } from '@/auth/session';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, type PropsWithChildren, useContext, useEffect, useRef, useState } from 'react';

export type Entry = { id: string; title: string; body: string; date: number };
const Context = createContext<{
  entries: Entry[];
  status: 'loading' | 'ready' | 'error';
  save: (entry: Entry) => Promise<void>;
} | null>(null);

export function JournalProvider({ children }: PropsWithChildren) {
  const { session } = useSession();
  const storageKey = `elivo.journal.${session?.user.id ?? 'guest'}`;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const current = useRef<Entry[]>([]);
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(storageKey).then((raw) => {
      if (!active) return;
      current.current = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(current.current)) throw new Error('Invalid journal data');
      setEntries(current.current);
      setStatus('ready');
    }).catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, [storageKey]);

  async function save(entry: Entry) {
    if (status !== 'ready') throw new Error('Journal unavailable');
    const pending = queue.current.then(async () => {
      const next = [entry, ...current.current.filter(({ id }) => id !== entry.id)]
        .sort((a, b) => b.date - a.date);
      await AsyncStorage.setItem(storageKey, JSON.stringify(next));
      current.current = next;
      setEntries(next);
    });
    queue.current = pending.catch(() => {});
    await pending;
  }

  return <Context.Provider value={{ entries, status, save }}>{children}</Context.Provider>;
}

export function useJournal() {
  const journal = useContext(Context);
  if (!journal) throw new Error('JournalProvider is missing');
  return journal;
}

export function dateLabel(timestamp: number) {
  return new Date(timestamp).toLocaleDateString(undefined, {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });
}

export function timeLabel(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
