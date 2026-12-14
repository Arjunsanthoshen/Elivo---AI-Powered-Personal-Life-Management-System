import { PreferencesProvider } from '@/components/dashboard/preferences';
import { VaultProvider } from '@/components/documents/vault';
import { Stack } from 'expo-router';

import { SessionProvider, useSession } from '@/auth/session';
import { ReminderProvider } from '@/components/reminders/store';
import { AppearanceProvider } from '@/components/appearance-provider';

export const unstable_settings = { anchor: 'dashboard' };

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
  const { signedIn } = useSession();

  return (
    <ReminderProvider key={String(signedIn)}>
      <VaultProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Protected guard={!signedIn}>
            <Stack.Screen name="index" />
            <Stack.Screen name="register" />
            <Stack.Screen name="forgot-password" />
          </Stack.Protected>
          <Stack.Protected guard={signedIn}>
            <Stack.Screen name="dashboard" />
            <Stack.Screen name="documents" />
            <Stack.Screen name="reminders" />
            <Stack.Screen name="settings" />
            <Stack.Screen name="modules" />
            <Stack.Screen name="account" />
          </Stack.Protected>
        </Stack>
      </VaultProvider>
    </ReminderProvider>
  );
}
