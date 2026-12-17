import { useSession } from '@/auth/session';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';

import {
  documentsByMember,
  healthByMember,
  initialDates,
  initialMembers,
  remindersByMember,
  type FamilyDate,
  type FamilyMember,
} from './data';

type PersistedFamily = { members: FamilyMember[]; dates: FamilyDate[] };
type NewMember = Omit<FamilyMember, 'id'>;
type FamilyStore = {
  members: FamilyMember[];
  dates: FamilyDate[];
  documentsByMember: typeof documentsByMember;
  healthByMember: typeof healthByMember;
  remindersByMember: typeof remindersByMember;
  storageError: boolean;
  successMessage: string;
  addMember: (member: NewMember) => Promise<FamilyMember>;
  addDate: (memberId: string, title: string, date: string) => void;
  clearSuccess: () => void;
  getMember: (id: string) => FamilyMember | undefined;
  datesForMember: (id: string) => FamilyDate[];
};

const FamilyContext = createContext<FamilyStore | null>(null);

export function FamilyProvider({ children }: PropsWithChildren) {
  const { session } = useSession();
  const storageKey = `elivo.family-profiles.v1.${session?.user.id ?? 'guest'}`;
  const [members, setMembers] = useState<FamilyMember[]>(initialMembers);
  const [dates, setDates] = useState<FamilyDate[]>(initialDates);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const familyRef = useRef<PersistedFamily>({ members: initialMembers, dates: initialDates });
  const writes = useRef(Promise.resolve());
  const sequence = useRef(0);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(storageKey)
      .then((stored) => {
        if (!active || !stored) return;
        const parsed = JSON.parse(stored) as Partial<PersistedFamily>;
        const rawMembers = Array.isArray(parsed.members) ? parsed.members : initialMembers;
        // Remove the old demo seed profiles if they were persisted by an earlier app version.
        const members = rawMembers.filter((member) => member.id !== 'anika-rao' && member.id !== 'ravi-rao');
        const memberIds = new Set(members.map((member) => member.id));
        const dates = (Array.isArray(parsed.dates) ? parsed.dates : initialDates)
          .filter((item) => memberIds.has(item.memberId));
        familyRef.current = { members, dates };
        setMembers(members);
        setDates(dates);
      })
      .catch(() => {
        if (active) setStorageError(true);
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => { active = false; };
  }, [storageKey]);

  function persist(next: PersistedFamily) {
    familyRef.current = next;
    setMembers(next.members);
    setDates(next.dates);
    writes.current = writes.current
      .then(() => AsyncStorage.setItem(storageKey, JSON.stringify(next)))
      .then(() => setStorageError(false))
      .catch(() => setStorageError(true));
    return writes.current;
  }

  async function addMember(details: NewMember) {
    sequence.current += 1;
    const id = `member-${Date.now()}-${sequence.current}-${Math.random().toString(36).slice(2, 8)}`;
    const member: FamilyMember = { ...details, id };
    const nextDates = member.birthday
      ? [...familyRef.current.dates, { id: `date-${id}`, memberId: id, title: 'Birthday', date: member.birthday }]
      : familyRef.current.dates;
    await persist({ members: [...familyRef.current.members, member], dates: nextDates });
    setSuccessMessage(`${member.name} was added to your family.`);
    return member;
  }

  function addDate(memberId: string, title: string, date: string) {
    if (!familyRef.current.members.some((member) => member.id === memberId)) return;
    sequence.current += 1;
    const item: FamilyDate = { id: `date-${Date.now()}-${sequence.current}`, memberId, title: title.trim(), date };
    void persist({ ...familyRef.current, dates: [...familyRef.current.dates, item] });
  }

  return (
    <FamilyContext.Provider value={{
      members,
      dates,
      documentsByMember,
      healthByMember,
      remindersByMember,
      storageError,
      successMessage,
      addMember,
      addDate,
      clearSuccess: () => setSuccessMessage(''),
      getMember: (id) => familyRef.current.members.find((member) => member.id === id),
      datesForMember: (id) => familyRef.current.dates.filter((item) => item.memberId === id),
    }}>
      {ready ? children : null}
    </FamilyContext.Provider>
  );
}

export function useFamily() {
  const state = useContext(FamilyContext);
  if (!state) throw new Error('useFamily requires FamilyProvider');
  return state;
}
