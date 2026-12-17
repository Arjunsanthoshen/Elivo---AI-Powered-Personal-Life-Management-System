import { PreferencesProvider, usePreferences } from '@/components/dashboard/preferences';
import { VaultProvider } from '@/components/documents/vault';
import { Stack } from 'expo-router';

import { SessionProvider, useSession } from '@/auth/session';
import { ReminderProvider } from '@/components/reminders/store';
import { AppearanceProvider } from '@/components/appearance-provider';
import { FoodLogProvider } from '@/components/food/store';

export const unstable_settings = { anchor: 'index' };

export default function RootLayout() {
  return (
    <AppearanceProvider>
      <SessionProvider>
        <PreferencesProvider>
          <SessionStack />
        </PreferencesProvider>
      </SessionProvider>
    </AppearanceProvider>
  );
}

function SessionStack() {
  const { prefs } = usePreferences();
  const { signedIn } = useSession();

  return (
    <ReminderProvider key={String(signedIn)}>
      <VaultProvider>
        <FoodLogProvider>
          <Stack screenOptions={{ headerShown: false }}>
          <Stack.Protected guard={!signedIn}>
            <Stack.Screen name="index" />
            <Stack.Screen name="register" />
            <Stack.Screen name="forgot-password" />
          </Stack.Protected>
          <Stack.Protected guard={signedIn}>
            <Stack.Screen name="dashboard" />
            <Stack.Screen name="finance" />
            <Stack.Screen name="resume-setup" />
            <Stack.Screen name="select-information" />
            <Stack.Screen name="resume-preview" />
            <Stack.Screen name="documents" />
            <Stack.Screen name="food" />
            <Stack.Screen name="health" />
            <Stack.Screen name="journal" />
            <Stack.Screen name="reminders" />
            <Stack.Screen name="family" />
            <Stack.Screen name="goals" />
            <Stack.Screen name="lifestyle" />
            <Stack.Screen name="settings" />
            <Stack.Screen name="modules" />
            <Stack.Screen name="account" />
            <Stack.Screen name="profile" />
            <Stack.Screen name="edit-information" />
            <Stack.Protected guard={prefs.enabled.Autofill}>
              <Stack.Screen name="autofill" />
            </Stack.Protected>
          </Stack.Protected>
          </Stack>
        </FoodLogProvider>
      </VaultProvider>
    </ReminderProvider>
  );
}
