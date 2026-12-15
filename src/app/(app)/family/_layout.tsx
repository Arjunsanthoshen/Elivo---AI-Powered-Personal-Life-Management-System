import { Stack } from 'expo-router';

import { FamilyProvider } from '@/components/family/store';

export default function FamilyLayout() {
  return (
    <FamilyProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </FamilyProvider>
  );
}
