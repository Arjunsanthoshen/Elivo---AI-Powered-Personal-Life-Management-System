import { Stack } from 'expo-router';

import { HealthRecordsProvider } from '@/components/health/store';

export default function HealthLayout() {
  return (
    <HealthRecordsProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </HealthRecordsProvider>
  );
}
