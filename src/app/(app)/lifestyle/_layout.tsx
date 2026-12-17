import { Stack } from 'expo-router';

import { LifestyleProvider } from '@/components/lifestyle/store';

export default function LifestyleLayout() {
  return (
    <LifestyleProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </LifestyleProvider>
  );
}
