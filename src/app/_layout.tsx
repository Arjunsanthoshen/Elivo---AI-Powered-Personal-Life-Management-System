import { Stack } from 'expo-router';

import { SessionProvider, useSession } from '@/auth/session';
import { AppearanceProvider } from '@/components/appearance-provider';

export const unstable_settings = { anchor: "dashboard" };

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
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="index" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="dashboard" />
        <Stack.Screen name="documents" />
        <Stack.Screen name="settings" options={{ headerShown: true, title: 'Settings' }} />
      </Stack.Protected>
    </Stack>
  );
}
