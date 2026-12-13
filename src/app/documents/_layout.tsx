import { Stack } from 'expo-router';
import { VaultProvider } from '@/components/documents/vault';

export default function DocumentsLayout() {
  return (
    <VaultProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </VaultProvider>
  );
}
