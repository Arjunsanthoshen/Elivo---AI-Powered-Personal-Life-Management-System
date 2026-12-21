# Elivo

Elivo is an Android-first personal life management app built with Expo SDK 58, Expo Router, and TypeScript.

Run `npm ci` to install dependencies, then `npm run android` to start development on Android. Use `npm run ios` or `npm run web` for the other platforms.

Keep routes and layouts in `src/app`, shared UI in `src/components`, and reusable hooks in `src/hooks`. Use `src/constants/theme.ts` for shared colors, spacing, and fonts.

Run `npx tsc --noEmit` to check types.

## Supabase authentication

Copy `.env.example` to `.env` if needed. Set the project URL and publishable key, then restart Expo. Only use public client values in `EXPO_PUBLIC_*` variables.

1. Enable the Email provider and new user registration in Supabase Auth. With Confirm Email enabled, a new user must confirm before gaining access. Keep the standard confirmation and recovery links using `{{ .ConfirmationURL }}`.
2. Under Authentication → URL Configuration, add the exact callback for each environment to Redirect URLs. Installed builds use `elivo://auth-callback`. Expo Go uses `exp://<Metro-host>:<port>/--/auth-callback` for a local HTTP server. Use the host and port from the Expo Go QR link and update the entry if the host changes. Web uses `<web-origin>/auth-callback`.
3. Enable **Require current password when changing password** to enforce the current password field in My Account.
4. Ensure authenticated users can select, insert, and update their own rows in `public.profiles` (`auth.uid() = user_id`) and `public.profile_items` (`auth.uid() = owner_user_id`) under RLS. `profiles.user_id` is the primary key. Registration stores the name in Auth metadata as `full_name`; the app initializes missing profiles and loads personal details from Supabase. Account email comes from Supabase Auth. The detected-information review reads existing pending `document_fields` and their own-user `documents` records; it requires SELECT permissions under RLS. Device preferences remain local. No database schema changes are required for these features.

Open the latest email link in the same app installation or browser that made the request. PKCE needs the locally saved verifier. Some mail clients block custom schemes. Test installed builds with the `elivo` scheme before release.

To check the flow, register a test user and confirm the email, restart the app, then log out and try opening `/dashboard`. Verify that login is required. Request a password reset, open the link, restart during recovery and confirm that the app still asks for a new password. After saving, log out and sign in with the new password. Verify that an existing profile remains unchanged on subsequent logins.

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
