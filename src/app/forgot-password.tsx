import { useState } from 'react';
import { Keyboard, View } from 'react-native';

import { AuthDialog, AuthScreen, backToLogin, LoginLink } from '@/auth/auth-screen';
import { emailError } from '@/auth/validation';
import { Button } from '@/components/button';
import { FormInput } from '@/components/form-input';
import { Spacing } from '@/constants/theme';

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const error = emailError(email);
  function send() {
    Keyboard.dismiss();
    setSubmitted(true);
    if (!error) setConfirmed(true);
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
        <Button label="Send Reset Link" onPress={send} />
      </View>
      <LoginLink />
      {confirmed && (
        <AuthDialog
          title="Password reset demo"
          message="Your request was simulated. No email was sent and your password has not changed."
          action="Back to Login"
          onClose={backToLogin}
        />
      )}
    </AuthScreen>
  );
}
