import { Stack } from 'expo-router';

import { JournalProvider } from '@/components/journal/store';

export default function JournalLayout() {
  return (
    <JournalProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </JournalProvider>
  );
}
