import { useSession } from '@/auth/session';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { useVault } from '@/components/documents/vault';
import { groupFor, type VaultFile } from '@/components/documents/data';
import { listReminders } from '@/components/reminders/api';
import { dayNumberFromIso, dueCountdownLabel, formatDate, today } from '@/components/reminders/data';
import { supabase } from '@/lib/supabase';
import { datesForSyncedMember, filesForFamilyMember, formatFamilyDate, removeLegacyFamilyMocks, type FamilyDate, type FamilyMember, type FamilyReminder, type PersistedFamily } from './data';

type NewMember = Omit<FamilyMember, 'id'>;
type FamilyStore = {
  members: FamilyMember[];
  dates: FamilyDate[];
  documentsForMember: (id: string) => VaultFile[];
  healthForMember: (id: string) => VaultFile[];
  remindersByMember: Record<string, FamilyReminder[]>;
  remoteLoading: boolean;
  remoteError?: string;
  refresh: () => Promise<void>;
  storageError: boolean;
  successMessage: string;
  addMember: (member: NewMember) => Promise<FamilyMember>;
  addDate: (memberId: string, title: string, date: string) => void;
  clearSuccess: () => void;
  getMember: (id: string) => FamilyMember | undefined;
  datesForMember: (id: string) => FamilyDate[];
};
const FamilyContext = createContext<FamilyStore | null>(null);

async function cleanLegacyStorage() {
  const key = 'elivo.family-profiles.v1';
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return;
  const parsed = JSON.parse(raw) as Partial<PersistedFamily>;
  const cleaned = removeLegacyFamilyMocks(parsed);
  if (cleaned !== parsed) await AsyncStorage.setItem(key, JSON.stringify(cleaned));
}

export function FamilyProvider({ children }: PropsWithChildren) {
  const { session } = useSession();
  const userId = session?.user.id;
  const storageKey = `elivo.family-profiles.v1.${userId ?? 'guest'}`;
  const { files, refresh: refreshVault } = useVault();
  const [localMembers, setLocalMembers] = useState<FamilyMember[]>([]);
  const [remoteMembers, setRemoteMembers] = useState<FamilyMember[]>([]);
  const [dates, setDates] = useState<FamilyDate[]>([]);
  const [remindersByMember, setReminders] = useState<Record<string, FamilyReminder[]>>({});
  const [ready, setReady] = useState(false);
  const [remoteLoading, setRemoteLoading] = useState(true);
  const [remoteError, setRemoteError] = useState<string>();
  const [storageError, setStorageError] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const familyRef = useRef<PersistedFamily>({ members: [], dates: [] });
  const writes = useRef(Promise.resolve());
  const sequence = useRef(0);
  const request = useRef(0);
  const mounted = useRef(false);
  const members = [...remoteMembers, ...localMembers.filter(member => !remoteMembers.some(remote => remote.id === member.id))];

  useEffect(() => {
    let active = true;
    // Clean legacy unscoped storage in place, without assigning it to any account.
    void cleanLegacyStorage().catch(() => {});
    AsyncStorage.getItem(storageKey)
      .then(async stored => {
        if (!active || !stored) return;
        const parsed = JSON.parse(stored) as Partial<PersistedFamily>;
        const cleaned = removeLegacyFamilyMocks(parsed);
        const current = { members: Array.isArray(cleaned.members) ? cleaned.members : [], dates: Array.isArray(cleaned.dates) ? cleaned.dates : [] };
        familyRef.current = current;
        setLocalMembers(current.members);
        setDates(current.dates);
        if (cleaned !== parsed) await AsyncStorage.setItem(storageKey, JSON.stringify(cleaned));
      })
      .catch(() => { if (active) setStorageError(true); })
      .finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [storageKey]);

  const refresh = useCallback(async () => {
    if (!userId || !mounted.current) return;
    const current = ++request.current;
    setRemoteLoading(true);
    setRemoteError(undefined);
    void refreshVault();
    try {
      const [profiles, reminders] = await Promise.all([
        supabase.from('family_profiles').select('id,full_name,relationship,date_of_birth').eq('owner_user_id', userId).order('full_name'),
        listReminders(userId),
      ]);
      if (!mounted.current || request.current !== current) return;
      if (profiles.error) throw profiles.error;
      setRemoteMembers(profiles.data.map(row => ({ id: row.id, name: row.full_name, relationship: row.relationship, birthday: row.date_of_birth ?? undefined })));
      const owned = new Set(profiles.data.map(row => row.id));
      const grouped: Record<string, FamilyReminder[]> = {};
      const todayDay = today();
      for (const row of reminders) {
        if (row.state === 'completed' || !row.family_profile_id || !owned.has(row.family_profile_id)) continue;
        const due = dayNumberFromIso(row.due_date);
        const date = due !== null
          ? `${dueCountdownLabel(due, todayDay)} · ${formatDate(due)}`
          : row.due_date ? formatFamilyDate(row.due_date) : 'No scheduled date';
        (grouped[row.family_profile_id] ??= []).push({ id: row.id, title: row.title, date, icon: '▦', detail: row.description ?? '' });
      }
      setReminders(grouped);
    } catch {
      if (mounted.current && request.current === current) setRemoteError('Couldn’t load family records. Try again.');
    } finally {
      if (mounted.current && request.current === current) setRemoteLoading(false);
    }
  }, [userId, refreshVault]);
  useEffect(() => {
    mounted.current = true;
    void Promise.resolve().then(refresh);
    return () => { mounted.current = false; };
  }, [refresh]);

  function persist(next: PersistedFamily) {
    familyRef.current = next;
    setLocalMembers(next.members);
    setDates(next.dates);
    writes.current = writes.current.then(() => AsyncStorage.setItem(storageKey, JSON.stringify(next)))
      .then(() => setStorageError(false)).catch(() => setStorageError(true));
    return writes.current;
  }
  async function addMember(details: NewMember) {
    if (!userId) throw new Error('Sign in to add a family member.');
    const { data, error } = await supabase.from('family_profiles').insert({
      owner_user_id: userId, full_name: details.name.trim(), relationship: details.relationship,
      date_of_birth: details.birthday || null,
    }).select('id,full_name,relationship,date_of_birth').single();
    if (error || !data) throw new Error('Couldn’t save this family member. Try again.');
    const member = { id: data.id, name: data.full_name, relationship: data.relationship, birthday: data.date_of_birth ?? undefined };
    setRemoteMembers(previous => [...previous.filter(item => item.id !== member.id), member]);
    void refresh();
    setSuccessMessage(`${member.name} was added to your family.`);
    return member;
  }

  function addDate(memberId: string, title: string, date: string) {
    if (!members.some(member => member.id === memberId)) return;
    sequence.current += 1;
    const item = { id: `date-${Date.now()}-${sequence.current}`, memberId, title: title.trim(), date };
    void persist({ ...familyRef.current, dates: [...familyRef.current.dates, item] });
  }
  function documentsForMember(id: string) {
    return filesForFamilyMember(files, userId, id);
  }
  return <FamilyContext.Provider value={{ members, dates, documentsForMember, healthForMember: id => documentsForMember(id).filter(file => groupFor(file) === 'Health'), remindersByMember, remoteLoading, remoteError, refresh, storageError, successMessage, addMember, addDate, clearSuccess: () => setSuccessMessage(''), getMember: id => members.find(member => member.id === id), datesForMember: id => datesForSyncedMember(dates, id, remoteMembers.find(member => member.id === id)) }}>
    {ready ? children : null}
  </FamilyContext.Provider>;
}
export function useFamily() {
  const value = useContext(FamilyContext);
  if (!value) throw new Error('useFamily requires FamilyProvider');
  return value;
}
