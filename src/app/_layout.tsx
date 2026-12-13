import { Stack } from 'expo-router';

import { SessionProvider, useSession } from '@/auth/session';
import { ReminderProvider } from '@/components/reminders/store';
import { AppearanceProvider } from '@/components/appearance-provider';

export const unstable_settings = { anchor: 'dashboard' };

export default function RootLayout() {
  return (
    <AppearanceProvider>
      <SessionProvider>
        <SessionStack />
      </SessionProvider>
    </AppearanceProvider>
  );
}

function SessionStack() {
  const { signedIn } = useSession();

  return (
    <ReminderProvider key={String(signedIn)}>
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
          <Stack.Screen name="settings" options={{ headerShown: true, title: 'Settings' }} />
        </Stack.Protected>
      </Stack>
    </ReminderProvider>
  );
}
