import { Stack } from 'expo-router';

import { usePreferences } from '@/components/dashboard/preferences';
import { LifestyleProvider } from '@/components/lifestyle/store';

export default function LifestyleLayout() {
  const { prefs } = usePreferences();
  return (
    <LifestyleProvider key={prefs.lifestyleStorageKey} userKey={prefs.lifestyleStorageKey}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="log" />
        <Stack.Screen name="insights" />
      </Stack>
    </LifestyleProvider>
  );
}
