import { createURL } from 'expo-linking';
import { useState } from 'react';
import { Keyboard, View } from 'react-native';

import { AuthDialog, AuthScreen, backToLogin, LoginLink } from '@/auth/auth-screen';
import { useAuthRequest } from '@/auth/use-auth-request';
import { emailError } from '@/auth/validation';
import { Button } from '@/components/button';
import { FormInput } from '@/components/form-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { supabase } from '@/lib/supabase';

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const error = emailError(email);
  const { busy, notice, run } = useAuthRequest();

  function send() {
    Keyboard.dismiss();
    setSubmitted(true);
    if (error) return;
    void run(async () => {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: createURL('auth-callback'),
      });
      if (error) throw error;
      setConfirmed(true);
    }, 'Could not request a reset link. Please try again.');
  }
  return (
    <AuthScreen
      title="Reset Password"
      description="Enter your email address to request a password reset link."
      illustration={require('@/assets/images/auth/reset.png')}>
      <View style={{ gap: Spacing.three }}>
        <FormInput
          label="Email"
          icon={require('@/assets/images/icons/email.png')}
          autoComplete="email"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
          returnKeyType="done"
          onSubmitEditing={send}
          error={submitted ? error : undefined}
        />
        {notice && <ThemedText accessibilityRole="alert" themeColor="error">{notice}</ThemedText>}
        <Button disabled={busy} label={busy ? 'Sending…' : 'Send Reset Link'} onPress={send} />
      </View>
      <LoginLink />
      {confirmed && (
        <AuthDialog
          title="Check your email"
          message="If an account exists for this email, open the latest reset link on this device to choose a new password."
          action="Back to Login"
          onClose={backToLogin}
        />
      )}
    </AuthScreen>
  );
}
