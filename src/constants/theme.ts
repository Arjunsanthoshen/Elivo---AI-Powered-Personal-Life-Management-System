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
    icon: '#081F41',
    input: '#FAFCFE',
    inputBorder: '#ACBDD1',
    placeholder: '#344762',
    navigation: '#FAFCFE',
    button: '#087785',
    buttonGradient: 'linear-gradient(165deg, #168B92, #076E7C)',
    onButton: '#FFFFFF',
    success: '#137650',
    warning: '#995600',
    info: '#006DA2',
    error: '#B32636',
    card: '#FFFFFF',
    summary: '#ECF6FD',
    tile: '#E5F7FC',
    divider: '#D5E5F1',
    shadow: 'rgba(32, 94, 142, 0.14)',
    unread: '#00B6B6',
    scrim: 'rgba(3,17,37,0.48)',
  },
  dark: {
    text: '#ffffff',
    background: '#0B192C',
    backgroundElement: '#212225',
    backgroundSelected: '#2E3135',
    textSecondary: '#C4D3E6',
    border: '#607995',
    accent: '#68DCD3',
    icon: '#E0F2FF',
    input: '#11253D',
    inputBorder: '#6986A4',
    placeholder: '#C4D3E6',
    navigation: '#0B192C',
    button: '#57D6CB',
    buttonGradient: 'linear-gradient(165deg, #72E4DA, #35BCBE)',
    onButton: '#062039',
    success: '#64E3AE',
    warning: '#FFCA71',
    info: '#83D5FF',
    error: '#FF999E',
    card: '#142942',
    summary: '#193650',
    tile: '#194256',
    divider: '#304964',
    shadow: 'rgba(0, 0, 0, 0.3)',
    unread: '#47E4DF',
    scrim: 'rgba(0,0,0,0.65)',
  },
} as const;

export type ThemeColor = Exclude<keyof typeof Colors.light, 'buttonGradient'>;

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
} as const;

export const Typography = StyleSheet.create({
  wordmark: { fontSize: 27, lineHeight: 33, fontWeight: '800', letterSpacing: -1 },
  heading: { fontSize: 19, lineHeight: 24, fontWeight: '700', letterSpacing: -0.4 },
  compact: { fontSize: 12, lineHeight: 16 },
  brand: { fontSize: 42, fontWeight: '800', letterSpacing: -1.5 },
  body: { fontSize: 16, lineHeight: 23 },
  input: { fontSize: 15 },
  button: { fontSize: 17, fontWeight: '700' },
  link: { fontSize: 15, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 18 },
});
