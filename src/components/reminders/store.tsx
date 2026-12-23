import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { useSession } from '@/auth/session';
import { supabase } from '@/lib/supabase';
import { dayNumber, reminderDuplicateKey, timings, reminderClock } from './data';
import { localDateTimeWithOffset } from '@/lib/date';
import type { Reminder } from './data';

const DUPLICATE_MESSAGE = 'A reminder with the same title and date already exists.';

type ReminderData = { items: Reminder[]; deadlines: Reminder[] };
type Store = ReminderData & {
  completed: boolean;
  setCompleted: (value: boolean) => void;
  save: (item: Reminder) => Promise<void>;
  remove: (item: Reminder) => Promise<void>;
  refresh: () => Promise<void>;
  error?: string;
};
const ReminderContext = createContext<Store | null>(null);

export function ReminderProvider({ children }: PropsWithChildren) {
  const owner = useSession().session?.user.id;
  const [remote, setRemote] = useState<{ owner?: string; items: Reminder[] }>({ items: [] });
  const request = useRef(0);
  const [error, setError] = useState<string>();
  const refresh = useCallback(async () => {
    if (!owner) return;
    const current = ++request.current;
    const { data, error } = await supabase.from('reminders').select('id,title,due_date,reminder_at,source_document_id,family_profile_id,description,status,reminder_type').eq('owner_user_id', owner).order('due_date');
    if (current !== request.current) return;
    if (error) { setError('Could not load saved reminders.'); return; }
    const items: Reminder[] = (data ?? []).flatMap(row => {
      const parts = row.due_date?.split('-').map(Number);
      if (!parts || parts.length !== 3 || !parts.every(Number.isFinite)) return [];
      const due = dayNumber(parts[0], parts[1] - 1, parts[2]);
      const notified = row.reminder_at ? Date.parse(row.reminder_at) / 86400000 : null;
      const offset = notified === null ? -1 : [0, 1, 3, 7, 14].indexOf(due - Math.floor(notified));
      return [{ id: row.id, title: row.title, due, document: row.source_document_id ?? undefined,
        familyProfileId: row.family_profile_id ?? null,
        icon: 'date', timing: notified === null ? 'None' : timings[Math.max(0, offset)], notes: row.description ?? '',
        completed: row.status === 'completed', persisted: true, scheduledAt: row.reminder_at ?? undefined, reminderType: row.reminder_type }];
    });
    setRemote({ owner, items }); setError(undefined);
  }, [owner]);
  useEffect(() => { void Promise.resolve().then(refresh); }, [refresh]);
  const [data, setData] = useState<ReminderData>({ items: [], deadlines: [] });
  const [completed, setCompleted] = useState(false);

  function hasDuplicate(candidate: Reminder, pool: Reminder[]) {
    const key = reminderDuplicateKey(candidate.title, candidate.due, candidate.familyProfileId);
    return pool.some(existing => existing.id !== candidate.id
      && reminderDuplicateKey(existing.title, existing.due, existing.familyProfileId) === key);
  }

  async function save(item: Reminder) {
    const title = item.title.trim();
    if (!title) throw new Error('Enter a reminder title.');
    const scopedPool = [...(remote.owner === owner ? remote.items : []), ...data.items];
    if (hasDuplicate({ ...item, title }, scopedPool)) {
      throw new Error(DUPLICATE_MESSAGE);
    }
    if (item.persisted) {
      if (!owner || remote.owner !== owner || !remote.items.some(existing => existing.id === item.id)) throw new Error('Reminder unavailable.');
      const date = new Date(item.due * 86400000).toISOString().slice(0, 10);
      const offset = [0, 1, 3, 7, 14][timings.indexOf(item.timing)];
      const existing = remote.items.find(row => row.id === item.id)!;
      let reminderAt = offset === undefined ? null : new Date((item.due - offset) * 86400000).toISOString();
      // Changing a title or notes must preserve the exact accepted departure
      // timestamp. Keep the local clock when the due day is changed.
      if (existing.timing === item.timing && existing.scheduledAt) {
        const clock = reminderClock(existing);
        if (item.due === existing.due) reminderAt = existing.scheduledAt;
        else if (clock) {
          const scheduled = localDateTimeWithOffset(date, clock);
          if (!scheduled) throw new Error('Invalid journey time.');
          reminderAt = scheduled;
        }
      }
      const { error, data: updated } = await supabase.from('reminders').update({ title, due_date: date, reminder_at: reminderAt, description: item.notes, status: item.completed ? 'completed' : 'active' })
        .eq('owner_user_id', owner).eq('id', item.id).select('id');
      if (error?.code === '23505') throw new Error(DUPLICATE_MESSAGE);
      if (error || !updated?.length) throw new Error('Could not save reminder.');
      await refresh(); setCompleted(item.completed); return;
    }
    setData((previous) => {
      const saved = {
        ...item,
        title,
        id: item.id || 'custom-' + previous.items.length,
      };
      const items = previous.items.some((existing) => existing.id === saved.id)
        ? previous.items.map((existing) => (existing.id === saved.id ? saved : existing))
        : [...previous.items, saved];
      return { ...previous, items };
    });
    setCompleted(item.completed);
  }

  async function remove(item: Reminder) {
    if (item.persisted) {
      if (!owner || remote.owner !== owner || !remote.items.some(existing => existing.id === item.id)) {
        throw new Error('Reminder unavailable.');
      }
      const { error, data: deleted } = await supabase.from('reminders').delete()
        .eq('owner_user_id', owner).eq('id', item.id).select('id');
      if (error || !deleted?.length) throw new Error('Could not delete reminder.');
      await refresh();
      return;
    }
    setData(previous => ({ ...previous, items: previous.items.filter(existing => existing.id !== item.id) }));
  }

  return (
    <ReminderContext.Provider value={{ ...data, items: [...(remote.owner === owner ? remote.items : []), ...data.items], completed, setCompleted, save, remove, refresh, error }}>
      {children}
    </ReminderContext.Provider>
  );
}
export function useReminders() {
  const state = useContext(ReminderContext);
  if (!state) throw new Error('Missing ReminderProvider');
  return state;
}
