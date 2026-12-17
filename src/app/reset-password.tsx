import { View } from 'react-native';

import { AuthScreen } from '@/auth/auth-screen';
import { PasswordForm } from '@/auth/password-form';
import { useSession } from '@/auth/session';
import { signOut, useAuthRequest } from '@/auth/use-auth-request';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

export default function ResetPassword() {
  const { finishRecovery } = useSession();
  const { busy, run, notice } = useAuthRequest();

  return (
    <AuthScreen
      title="Reset Password"
      hideBack
      description="Choose a new password with at least 8 characters."
      illustration={require('@/assets/images/auth/reset.png')}>
      <View style={{ gap: Spacing.two }}>
        <PasswordForm onRecovered={finishRecovery} />
        {notice && <ThemedText themeColor="error">{notice}</ThemedText>}
        <Button
          label={busy ? 'Logging out…' : 'Log Out'}
          variant="outline"
          disabled={busy}
          onPress={() => run(signOut, 'Could not log out. Please try again.')}
        />
      </View>
    </AuthScreen>
  );
}
