import type { User } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { loadTrustedItems, PREDEFINED_SINGLETON_SET, saveTrustedSingleton, type PredefinedSingletonField, type TrustedItem } from './reconciliation';
import { loadEducation, loadProfile, saveEducation, updateProfile, type Education, type EducationValues, type ProfilePatch, type ProfileValues } from './service';

type Resource<T> = { data?: T; loading: boolean; error?: string };
type State = {
  profile: Resource<ProfileValues>;
  education: Resource<Education[]>;
  trustedItems: TrustedItem[];
  singletons: Partial<Record<PredefinedSingletonField, string>>;
  email: string;
  saving: boolean;
  retry: () => void;
  reload: () => void;
  save: (patch: ProfilePatch) => Promise<boolean>;
  saveEducation: (values: EducationValues, id?: string) => Promise<boolean>;
  saveSingletons: (patch: Partial<Record<PredefinedSingletonField, string>>) => Promise<boolean>;
};
const Context = createContext<State | null>(null);

export function ProfileProvider({ user, children }: PropsWithChildren<{ user: User }>) {
  const [profile, setProfile] = useState<Resource<ProfileValues>>({ loading: true });
  const [education, setEducation] = useState<Resource<Education[]>>({ loading: true });
  const [trustedItems, setTrustedItems] = useState<TrustedItem[]>([]);
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [educationAttempt, setEducationAttempt] = useState(0);
  const [trustedAttempt, setTrustedAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const active = useRef(false);
  const initialUser = useRef(user);

  useEffect(() => {
    let current = true;
    void loadProfile(initialUser.current).then(
      (data) => { if (current) setProfile({ data, loading: false }); },
      () => { if (current) setProfile({ loading: false, error: 'Couldn’t load your profile. Check your connection and try again.' }); },
    );
    return () => { current = false; };
  }, [profileAttempt]);

  useEffect(() => {
    let current = true;
    void loadEducation(initialUser.current.id).then(
      (data) => { if (current) setEducation({ data, loading: false }); },
      () => { if (current) setEducation({ loading: false, error: 'Couldn’t load your education details. Try again.' }); },
    );
    return () => { current = false; };
  }, [educationAttempt]);

  useEffect(() => {
    let current = true;
    void loadTrustedItems(initialUser.current.id).then(
      (data) => { if (current) setTrustedItems(data); },
      () => { /* Keep core Supabase profile usable if backend is offline. */ },
    );
    return () => { current = false; };
  }, [trustedAttempt]);

  const singletons = useMemo(() => {
    const map: Partial<Record<PredefinedSingletonField, string>> = {};
    for (const item of trustedItems) {
      if (!item.historical && PREDEFINED_SINGLETON_SET.has(item.field_name)) {
        map[item.field_name as PredefinedSingletonField] = item.value;
      }
    }
    return map;
  }, [trustedItems]);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function performSave(operation: () => Promise<void>) {
    if (busy.current || !active.current) return false;
    busy.current = true;
    setSaving(true);
    try {
      await operation();
      return active.current;
    } catch {
      return false;
    } finally {
      busy.current = false;
      if (active.current) setSaving(false);
    }
  }

  const reload = useCallback(() => {
    setProfileAttempt(value => value + 1);
    setEducationAttempt(value => value + 1);
    setTrustedAttempt(value => value + 1);
  }, []);

  return (
    <Context.Provider value={{
      profile, education, trustedItems, singletons, email: user.email ?? '', saving, reload,
      retry: () => {
        if (busy.current) return;
        if (profile.error) {
          setProfile({ loading: true });
          setProfileAttempt((value) => value + 1);
        }
        if (education.error) {
          setEducation({ loading: true });
          setEducationAttempt((value) => value + 1);
        }
        setTrustedAttempt((value) => value + 1);
      },
      save: (patch) => performSave(async () => {
        if (!profile.data) throw new Error('Profile unavailable');
        if (!Object.keys(patch).length) return;
        const data = await updateProfile(user.id, patch);
        if (active.current) setProfile({ data, loading: false });
      }),
      saveEducation: (values, id) => performSave(async () => {
        if (!education.data) throw new Error('Education unavailable');
        const item = await saveEducation(user.id, values, id);
        if (active.current) setEducation((previous) => ({ loading: false, data: id
          ? previous.data!.map((entry) => entry.id === id ? item : entry)
          : [...previous.data!, item] }));
      }),
      saveSingletons: (patch) => performSave(async () => {
        const entries = Object.entries(patch) as [PredefinedSingletonField, string][];
        if (!entries.length) return;
        for (const [field, value] of entries) {
          await saveTrustedSingleton(user.id, field, value);
        }
        const refreshed = await loadTrustedItems(user.id);
        if (active.current) setTrustedItems(refreshed);
      }),
    }}>
      {children}
    </Context.Provider>
  );
}

export function useProfile() {
  const state = useContext(Context);
  if (!state) throw new Error('Missing ProfileProvider');
  return state;
}
