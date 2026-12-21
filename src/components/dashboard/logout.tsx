import { signOut, useAuthRequest } from '@/auth/use-auth-request';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Dialog } from './controls';

export function Logout({ close }: { close: () => void }) {
  const { busy, notice, run } = useAuthRequest();
  return (
    <Dialog title="Log out of Elivo?" close={close} cancel="Cancel">
      <ThemedText>
        Your uploaded documents and profile stay in your account. Device preferences are preserved. Session reminders reset when you log out.
      </ThemedText>
      {notice && <ThemedText accessibilityRole="alert" themeColor="error">{notice}</ThemedText>}
      <Button
        disabled={busy}
        label={busy ? 'Logging out…' : 'Log Out'}
        onPress={() => run(signOut, 'Could not log out. Please try again.')}
      />
    </Dialog>
  );
}
