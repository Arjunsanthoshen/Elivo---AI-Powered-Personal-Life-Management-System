import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Dialog } from './controls';

export function Logout({ close }: { close: () => void }) {
  const { signOut } = useSession();
  return (
    <Dialog title="Log out of Elivo?" close={close} cancel="Cancel">
      <ThemedText>
        Your profile and preferences will stay on this device. Demo documents and reminders reset
        when you log out.
      </ThemedText>
      <Button
        label="Log Out"
        onPress={() => {
          close();
          signOut();
        }}
      />
    </Dialog>
  );
}
