import AsyncStorage from '@react-native-async-storage/async-storage';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { type PropsWithChildren, useEffect, useRef, useState } from 'react';

import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { AppearanceContext, type ThemePreference } from '@/hooks/use-theme';

const storageKey = 'elivo.appearance';

export function AppearanceProvider({ children }: PropsWithChildren) {
  const device = useColorScheme();
  const [preference, setCurrent] = useState<ThemePreference>('system');
  const [storageError, setStorageError] = useState(false);
  const writes = useRef(Promise.resolve());
  const changed = useRef(false);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(storageKey)
      .then((saved) => {
        if (active && !changed.current && (saved === 'light' || saved === 'dark')) {
          setCurrent(saved);
        }
      })
      .catch(() => {
        if (active && !changed.current) setStorageError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  function setPreference(next: ThemePreference) {
    changed.current = true;
    setCurrent(next);
    // Keep rapid selections in order without delaying the visual update.
    writes.current = writes.current
      .then(() => AsyncStorage.setItem(storageKey, next))
      .then(() => setStorageError(false))
      .catch(() => setStorageError(true));
  }

  const scheme = preference === 'system' ? (device === 'dark' ? 'dark' : 'light') : preference;
  const colors = Colors[scheme];
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navigation = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.accent,
      background: colors.background,
      card: colors.navigation,
      text: colors.text,
      border: colors.divider,
      notification: colors.unread,
    },
  };

  return (
    <AppearanceContext.Provider value={{ preference, scheme, setPreference, storageError }}>
      <ThemeProvider value={navigation}>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        {children}
      </ThemeProvider>
    </AppearanceContext.Provider>
  );
}
