import '@/global.css';

import { Platform, StyleSheet } from 'react-native';

export const Colors = {
  light: {
    text: '#081F41',
    background: '#FAFCFE',
    backgroundElement: '#F0F0F3',
    backgroundSelected: '#E0E1E6',
    textSecondary: '#344762',
    border: '#ACBDD1',
    accent: '#007F88',
    error: '#B32636',
  },
  dark: {
    text: '#ffffff',
    background: '#0B192C',
    backgroundElement: '#212225',
    backgroundSelected: '#2E3135',
    textSecondary: '#C4D3E6',
    border: '#607995',
    accent: '#68DCD3',
    error: '#FF999E',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const MaxContentWidth = 800;

export const Controls = {
  height: 48,
  radius: 14,
  icon: 20,
  maxWidth: 420,
  primary: '#087785',
  gradient: 'linear-gradient(165deg, #2CA9AF, #076E7C)',
  onPrimary: '#FFFFFF',
} as const;

export const Typography = StyleSheet.create({
  brand: { fontSize: 42, fontWeight: '800', letterSpacing: -1.5 },
  body: { fontSize: 16, lineHeight: 23 },
  input: { fontSize: 15 },
  button: { fontSize: 17, fontWeight: '700' },
  link: { fontSize: 15, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 18 },
});
