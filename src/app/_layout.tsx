import { Stack } from 'expo-router';

import { SessionProvider, useSession } from '@/auth/session';
import { AppearanceProvider } from '@/components/appearance-provider';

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
  const { session, recovering } = useSession();
  const signedIn = !!session && !recovering;
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="index" />
        <Stack.Screen name="register" />
        <Stack.Screen name="forgot-password" />
        <Stack.Screen name="auth-callback" />
      </Stack.Protected>
      <Stack.Protected guard={recovering}>
        <Stack.Screen name="reset-password" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
    </Stack>
  );
}
