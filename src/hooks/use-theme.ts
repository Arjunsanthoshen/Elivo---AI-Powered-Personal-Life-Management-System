import { createContext, useContext } from 'react';

import { Colors } from '@/constants/theme';

export type ThemePreference = 'light' | 'dark' | 'system';

type AppearanceState = {
  preference: ThemePreference;
  scheme: keyof typeof Colors;
  setPreference: (value: ThemePreference) => void;
  storageError: boolean;
};

export const AppearanceContext = createContext<AppearanceState | null>(null);

export function useAppearance() {
  const context = useContext(AppearanceContext);
  if (!context) throw new Error('useAppearance requires an AppearanceProvider');
  return context;
}

export function useTheme() {
  return Colors[useAppearance().scheme];
}
