import { useSession } from '@/auth/session';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { avatars, languages, modules } from '@/constants/dashboard';

type ModuleName = (typeof modules)[number]['label'];
const defaults = {
  name: 'Sam Thomas',
  email: 'sam@example.com',
  birthDate: '1998-05-18',
  gender: 'Male',
  phone: '+91 98765 43210',
  address: '12 Sample Lane',
  city: 'Bengaluru',
  degree: 'B.Tech in Computer Science',
  institution: 'Example Institute of Technology',
  year: '2020',
  avatar: 0,
  enabled: {
    Documents: true,
    Journal: true,
    Finance: true,
    Health: true,
    'Lifestyle Guidance': true,
    'Food & Calories': false,
    Family: true,
    Resume: true,
    Autofill: false,
    Chatbot: true,
  } satisfies Record<ModuleName, boolean>,
  notifications: true,
  language: languages[0],
  lock: false,
  protection: true,
  backup: false,
  wifi: true,
  lastBackup: '',
  suggestions: true,
  summaries: false,
  google: false,
  apple: false,
};
type Preferences = Omit<typeof defaults, 'enabled'> & { enabled: Record<ModuleName, boolean> };
type State = {
  prefs: Preferences;
  save: (patch: Partial<Preferences>) => Promise<boolean>;
  error: boolean;
  read: boolean;
  markRead: () => void;
};
const Context = createContext<State | null>(null);

function restore(raw: string | null): Preferences {
  const result: Preferences = { ...defaults, enabled: { ...defaults.enabled } };
  if (!raw) return result;
  const saved = JSON.parse(raw);
  for (const field of Object.keys(defaults) as (keyof Preferences)[]) {
    if (field !== 'enabled' && typeof saved[field] === typeof defaults[field])
      Object.assign(result, { [field]: saved[field] });
  }
  for (const { label } of modules) {
    if (typeof saved.enabled?.[label] === 'boolean') result.enabled[label] = saved.enabled[label];
  }
  if (!avatars[result.avatar]) result.avatar = 0;
  if (!languages.includes(result.language)) result.language = languages[0];
  return result;
}

export function PreferencesProvider({ children }: PropsWithChildren) {
  const { session } = useSession();
  const initialUser = useRef(session?.user);
  const key = `elivo.preferences.v1.${session?.user.id ?? 'guest'}`;
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [error, setError] = useState(false);
  const [read, markRead] = useState(false);
  const current = useRef<Preferences>(defaults);
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(key)
      .then((raw) => {
        const value = restore(raw);
        const user = initialUser.current;
        if (!raw && user) {
          const name = user.user_metadata.full_name;
          value.name = typeof name === 'string' && name.trim() ? name : user.email?.split('@')[0] || 'Elivo';
          value.email = user.email ?? '';
        }
        return value;
      })
      .catch(() => {
        if (active) setError(true);
        return defaults;
      })
      .then((value) => {
        if (active) {
          current.current = value;
          setPrefs(value);
        }
      });
    return () => {
      active = false;
    };
  }, [key]);
  function save(patch: Partial<Preferences>) {
    const next = { ...current.current, ...patch };
    current.current = next;
    setPrefs(next);
    const write = writes.current.then(() => AsyncStorage.setItem(key, JSON.stringify(next)));
    writes.current = write.catch(() => {});
    return write.then(
      () => {
        setError(false);
        return true;
      },
      () => {
        setError(true);
        return false;
      },
    );
  }
  if (!prefs) return null;
  return (
    <Context.Provider value={{ prefs, save, error, read, markRead: () => markRead(true) }}>
      {children}
    </Context.Provider>
  );
}
export function usePreferences() {
  const state = useContext(Context);
  if (!state) throw new Error('Missing PreferencesProvider');
  return state;
}
