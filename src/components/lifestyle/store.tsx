import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';

import { isValidDateKey, validRecord, type DailyHabitRecord } from './data';

type LifestyleState = {
  records: DailyHabitRecord[];
  ready: boolean;
  storageError: boolean;
  saveRecord: (record: DailyHabitRecord) => Promise<boolean>;
};

const LifestyleContext = createContext<LifestyleState | null>(null);

function restore(raw: string | null) {
  if (!raw) return [] as DailyHabitRecord[];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const byDate = new Map<string, DailyHabitRecord>();
    for (const item of parsed) if (validRecord(item)) byDate.set(item.date, item);
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

export function LifestyleProvider({ userKey, children }: PropsWithChildren<{ userKey: string }>) {
  const storageKey = `elivo.lifestyle.v1.${encodeURIComponent(userKey.trim().toLowerCase() || 'local-user')}`;
  const [records, setRecords] = useState<DailyHabitRecord[]>([]);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const current = useRef<DailyHabitRecord[]>([]);
  const writes = useRef(Promise.resolve());

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(storageKey)
      .then((raw) => {
        const restored = restore(raw);
        if (active) {
          current.current = restored;
          setRecords(restored);
        }
      })
      .catch(() => { if (active) setStorageError(true); })
      .finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [storageKey]);

  function saveRecord(record: DailyHabitRecord) {
    if (!ready || !isValidDateKey(record.date) || !validRecord(record)) return Promise.resolve(false);
    const next = [...current.current.filter((item) => item.date !== record.date), record]
      .sort((a, b) => a.date.localeCompare(b.date));
    current.current = next;
    setRecords(next);
    const write = writes.current.then(() => AsyncStorage.setItem(storageKey, JSON.stringify(next)));
    writes.current = write.catch(() => {});
    return write.then(
      () => { setStorageError(false); return true; },
      () => { setStorageError(true); return false; },
    );
  }

  return (
    <LifestyleContext.Provider value={{
      records,
      ready,
      storageError,
      saveRecord,
    }}>
      {ready ? children : null}
    </LifestyleContext.Provider>
  );
}

export function useLifestyle() {
  const state = useContext(LifestyleContext);
  if (!state) throw new Error('useLifestyle requires a LifestyleProvider');
  return state;
}
