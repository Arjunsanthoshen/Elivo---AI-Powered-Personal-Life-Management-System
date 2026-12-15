import { Stack } from 'expo-router';
import { FinanceProvider } from '@/components/finance/store';

export default function FinanceLayout() {
  return (
    <FinanceProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </FinanceProvider>
  );
}
