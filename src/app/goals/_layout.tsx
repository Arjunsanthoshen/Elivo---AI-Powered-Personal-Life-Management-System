import { Stack } from 'expo-router';

import { GoalsProvider } from '@/components/goals/store';

export default function GoalsLayout() {
  return (
    <GoalsProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </GoalsProvider>
  );
}
