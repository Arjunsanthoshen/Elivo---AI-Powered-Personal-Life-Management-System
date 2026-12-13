# Elivo

Elivo is an Android-first personal life management app built with Expo SDK 58, Expo Router, and TypeScript.

Run `npm ci` to install dependencies, then `npm run android` to start development on Android. Use `npm run ios` or `npm run web` for the other platforms.

Keep routes and layouts in `src/app`, shared UI in `src/components`, and reusable hooks in `src/hooks`. Use `src/constants/theme.ts` for shared colors, spacing, and fonts.

Run `npx tsc --noEmit` to check types.

## Appearance and theme tokens

Open **Dashboard → Menu → Settings → Appearance**. System follows the device and falls back to light when no preference is available. Light and Dark override the device. The choice applies across login sessions on this installation.

Use `useTheme()` inside components to read the active palette. Keep layout in `StyleSheet.create` and apply colors during render so changes take effect immediately.

```tsx
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function Summary() {
  const theme = useTheme();
  return (
    <ThemedView type="card" style={{ padding: Spacing.three, borderWidth: 1, borderColor: theme.divider }}>
      <ThemedText>Overview</ThemedText>
      <ThemedText themeColor="textSecondary">Updated today</ThemedText>
    </ThemedView>
  );
}
```

| Purpose | Tokens |
| --- | --- |
| Surfaces | `background`, `card`, `summary`, `tile`, `scrim`, `shadow` |
| Content | `text`, `textSecondary`, `icon`, `accent` |
| Edges and fields | `border`, `divider`, `input`, `inputBorder`, `placeholder` |
| Actions | `button`, `buttonGradient`, `onButton` |
| Navigation and feedback | `navigation`, `unread`, `success`, `warning`, `info`, `error` |

Reuse `Button` and `FormInput` for standard controls. Add new semantic tokens to both palettes in `src/constants/theme.ts`. Keep colors out of route files.

Use `useAppearance()` from `@/hooks/use-theme` for the resolved `scheme` (light or dark), the user's `preference`, and `setPreference('system' | 'light' | 'dark')`. Only `AppearanceProvider` reads the device scheme and stores the preference in AsyncStorage under `elivo.appearance`. It also themes Expo Router and the status bar. If persistence fails, the selected theme still applies for the session and Settings offers a retry.
