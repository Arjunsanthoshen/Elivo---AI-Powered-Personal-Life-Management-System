import { Stack } from 'expo-router';

import { usePreferences } from '@/components/dashboard/preferences';

export const unstable_settings = { anchor: 'dashboard' };

export default function AppGroupLayout() {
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
      <Stack.Protected guard={prefs.enabled.Lifestyle}>
        <Stack.Screen name="lifestyle" />
      </Stack.Protected>
      <Stack.Screen name="reminders" />
      <Stack.Screen name="family" />
      <Stack.Screen name="goals" />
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
