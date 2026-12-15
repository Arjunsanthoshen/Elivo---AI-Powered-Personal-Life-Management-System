import { useSession } from '@/auth/session';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, type PropsWithChildren, useContext, useEffect, useRef, useState } from 'react';

import type { PlannedExpense, Transaction } from './model';

type Data = { transactions: Transaction[]; planned: PlannedExpense[] };
type Status = 'loading' | 'ready' | 'error';
const empty: Data = { transactions: [], planned: [] };
const Context = createContext<{
  data: Data;
  status: Status;
  update: (change: (previous: Data) => Data) => Promise<void>;
} | null>(null);

export function FinanceProvider({ children }: PropsWithChildren) {
  const { session } = useSession();
  const storageKey = `elivo.finance.v1.${session?.user.id ?? 'guest'}`;
  const [data, setData] = useState(empty);
  const [status, setStatus] = useState<Status>('loading');
  const current = useRef(empty);
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(storageKey).then((raw) => {
      if (!active) return;
      const loaded = raw ? JSON.parse(raw) as Data : empty;
      if (!Array.isArray(loaded?.transactions) || !Array.isArray(loaded?.planned)) throw new Error('Invalid finance data');
      current.current = loaded;
      setData(loaded);
      setStatus('ready');
    }).catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, [storageKey]);

  async function update(change: (previous: Data) => Data) {
    if (status !== 'ready') throw new Error('Finance data unavailable');
    const pending = queue.current.then(async () => {
      const next = change(current.current);
      await AsyncStorage.setItem(storageKey, JSON.stringify(next));
      current.current = next;
      setData(next);
    });
    queue.current = pending.catch(() => {});
    await pending;
  }

  return <Context.Provider value={{ data, status, update }}>{children}</Context.Provider>;
}

export function useFinance() {
  const store = useContext(Context);
  if (!store) throw new Error('FinanceProvider is missing');
  return store;
}
