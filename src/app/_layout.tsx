import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';

import { SessionProvider, useSession } from '@/auth/session';
import { useColorScheme } from '@/hooks/use-color-scheme';

export default function RootLayout() {
  const colorScheme = useColorScheme();

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <SessionProvider>
        <SessionStack />
      </SessionProvider>
    </ThemeProvider>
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
      </Stack.Protected>
    </Stack>
  );
}
