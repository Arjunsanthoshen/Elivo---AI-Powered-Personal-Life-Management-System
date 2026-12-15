import { Stack } from 'expo-router';

import { SessionProvider, useSession } from '@/auth/session';
import { AppearanceProvider } from '@/components/appearance-provider';
import { PreferencesProvider } from '@/components/dashboard/preferences';
import { VaultProvider } from '@/components/documents/vault';
import { FoodLogProvider } from '@/components/food/store';
import { ReminderProvider } from '@/components/reminders/store';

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
        <FoodLogProvider>
          <Stack key={String(signedIn)} screenOptions={{ headerShown: false }}>
            <Stack.Protected guard={!signedIn}>
              <Stack.Screen name="index" />
              <Stack.Screen name="register" />
              <Stack.Screen name="forgot-password" />
            </Stack.Protected>
            <Stack.Protected guard={signedIn}>
              <Stack.Screen name="(app)" />
            </Stack.Protected>
          </Stack>
        </FoodLogProvider>
      </VaultProvider>
    </ReminderProvider>
  );
}
