import { Stack } from 'expo-router';

import { useSession } from '@/auth/session';
import { VaultProvider } from '@/components/documents/vault';
import { FoodLogProvider } from '@/components/food/store';
import { ReminderProvider } from '@/components/reminders/store';
import { PreferencesProvider, usePreferences } from '@/components/dashboard/preferences';

export const unstable_settings = { anchor: 'dashboard' };

export default function AppGroupLayout() {
  const { session } = useSession();
  return (
    <PreferencesProvider key={session?.user.id}>
      <ReminderProvider>
        <VaultProvider>
          <FoodLogProvider>
            <AppStack />
          </FoodLogProvider>
        </VaultProvider>
      </ReminderProvider>
    </PreferencesProvider>
  );
}

function AppStack() {
  const { prefs } = usePreferences();

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="dashboard" />
      <Stack.Screen name="finance" />
      <Stack.Screen name="resume-setup" />
      <Stack.Screen name="select-information" />
      <Stack.Screen name="resume-preview" />
      <Stack.Screen name="documents" />
      <Stack.Protected guard={prefs.enabled['Food & Calories']}>
        <Stack.Screen name="food" />
      </Stack.Protected>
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
    </Stack>
  );
}
