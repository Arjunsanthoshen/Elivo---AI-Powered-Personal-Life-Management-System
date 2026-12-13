import { Image } from 'expo-image';
import { type ComponentRef, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { AuthDialog, AuthScreen, backToLogin, LoginLink } from '@/auth/auth-screen';
import { registrationErrors } from '@/auth/validation';
import { Button } from '@/components/button';
import { FormInput } from '@/components/form-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function RegisterScreen() {
  const theme = useTheme();
  const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const confirmRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [dialog, setDialog] = useState<'terms' | 'success' | null>(null);
  const errors = registrationErrors({ name, email, password, confirm, accepted });

  function signUp() {
    Keyboard.dismiss();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean)) return;
    setDialog('success');
  }

  return (
    <AuthScreen
      title="Create Account"
      description="Sign up to organize your life in one place."
      illustration={require('@/assets/images/auth/register.png')}>
      <View style={{ gap: 10 }}>
        <FormInput
          label="Full Name"
          icon={require('@/assets/images/auth/name.png')}
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          autoComplete="name"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => emailRef.current?.focus()}
          error={submitted ? errors.name : undefined}
        />
        <FormInput
          ref={emailRef}
          label="Email"
          icon={require('@/assets/images/icons/email.png')}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoComplete="email"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
          error={submitted ? errors.email : undefined}
        />
        <FormInput
          ref={passwordRef}
          label="Password"
          icon={require('@/assets/images/icons/lock.png')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="new-password"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => confirmRef.current?.focus()}
          error={submitted ? errors.password : undefined}
        />
        <FormInput
          ref={confirmRef}
          label="Confirm Password"
          icon={require('@/assets/images/icons/lock.png')}
          value={confirm}
          onChangeText={setConfirm}
          secureTextEntry
          autoComplete="new-password"
          returnKeyType="done"
          onSubmitEditing={signUp}
          error={submitted ? errors.confirm : undefined}
        />
      </View>
      <View style={styles.agreement}>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel="I agree to the Terms & Privacy Policy"
            accessibilityState={{ checked: accepted }}
            onPress={() => setAccepted(!accepted)}
            style={styles.checkboxLabel}>
            <View
              style={[
                styles.checkbox,
                {
                  backgroundColor: accepted ? theme.button : theme.input,
                  borderColor: accepted ? theme.button : submitted ? theme.error : theme.inputBorder,
                },
              ]}>
              {accepted && (
                <Image
                  source={require('@/assets/images/documents/check.png')}
                  tintColor={theme.onButton}
                  style={{ width: 16, height: 16 }}
                />
              )}
            </View>
            <ThemedText type="small">I agree to the</ThemedText>
          </Pressable>
          <Pressable
            accessibilityRole="link"
            style={styles.terms}
            onPress={() => {
              Keyboard.dismiss();
              setDialog('terms');
            }}>
            <ThemedText type="smallBold" themeColor="accent">
              Terms &amp; Privacy Policy
            </ThemedText>
          </Pressable>
        </View>
        {submitted && errors.accepted && (
          <ThemedText accessibilityLiveRegion="polite" themeColor="error" style={Typography.caption}>
            {errors.accepted}
          </ThemedText>
        )}
      </View>
      <Button label="Sign Up" onPress={signUp} />
      <LoginLink register />
      {dialog === 'terms' && (
        <AuthDialog
          title="Terms & Privacy Policy"
          message="Demo placeholder. The full terms and privacy policy are not available yet. Checking this box only tests the registration form."
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'success' && (
        <AuthDialog
          title="Demo registration complete"
          message="No account was created or saved. Use demo and 123 to log in."
          action="Back to Login"
          onClose={backToLogin}
        />
      )}
    </AuthScreen>
  );
}
const styles = StyleSheet.create({
  agreement: { marginTop: Spacing.one, marginBottom: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: Spacing.one },
  checkboxLabel: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center', minHeight: 44 },
  checkbox: {
    width: 21,
    height: 21,
    borderWidth: 1.5,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  terms: { minHeight: 44, justifyContent: 'center' },
});
