import { router } from 'expo-router';
import { type ComponentRef, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { AuthDialog, AuthScreen } from '@/auth/auth-screen';
import { useSession } from '@/auth/session';
import { emailError } from '@/auth/validation';
import { Button } from '@/components/button';
import { FormInput } from '@/components/form-input';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function LoginScreen() {
  const theme = useTheme();
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const { signIn } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [notice, setNotice] = useState('');
  const [googleOpen, setGoogleOpen] = useState(false);
  const emailIssue = emailError(username, true);

  function navigate(path: '/register' | '/forgot-password') {
    Keyboard.dismiss();
    setSubmitted(false);
    setNotice('');
    router.push(path);
  }

  async function login() {
    Keyboard.dismiss();
    setNotice('');
    setSubmitted(true);
    if (emailIssue || !password.trim()) return;

    if (await signIn(username.trim(), password)) {
      router.replace('/dashboard');
    } else {
      setNotice('Incorrect email or password. For this demo, use demo and 123.');
    }
  }

  return (
    <AuthScreen
      description="Organize your documents, finances, health, and daily life in one place."
      illustration={require('@/assets/images/login.png')}>
      <View style={styles.fields}>
        <FormInput
          label="Email"
          keyboardType="email-address"
          icon={require('@/assets/images/icons/email.png')}
          value={username}
          onChangeText={(value) => {
            setUsername(value);
            setNotice('');
          }}
          autoComplete="username"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
          error={submitted ? emailIssue : undefined}
        />
        <FormInput
          ref={passwordRef}
          label="Password"
          icon={require('@/assets/images/icons/lock.png')}
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            setNotice('');
          }}
          autoComplete="current-password"
          secureTextEntry
          returnKeyType="done"
          onSubmitEditing={login}
          error={submitted && !password.trim() ? 'Enter your password.' : undefined}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        style={styles.forgot}
        onPress={() => navigate('/forgot-password')}>
        <Text style={[Typography.link, { color: theme.accent }]}>Forgot Password?</Text>
      </Pressable>
      {!!notice && (
        <Text
          accessibilityLiveRegion="polite"
          style={[Typography.caption, styles.notice, { color: theme.error }]}>
          {notice}
        </Text>
      )}
      <View style={styles.actions}>
        <Button label="Log In" onPress={login} />
        <Button label="Create Account" variant="outline" onPress={() => navigate('/register')} />
      </View>
      <View style={styles.divider}>
        <View style={[styles.line, { backgroundColor: theme.border }]} />
        <Text style={[Typography.caption, styles.caption, { color: theme.textSecondary }]}>or</Text>
        <View style={[styles.line, { backgroundColor: theme.border }]} />
      </View>
      <Button
        variant="neutral"
        icon={require('@/assets/images/icons/google.png')}
        label="Continue with Google"
        onPress={() => {
          Keyboard.dismiss();
          setGoogleOpen(true);
        }}
      />
      {googleOpen && (
        <AuthDialog
          title="Google sign-in demo"
          message="This is a mock sign-in. No Google account was accessed. Use demo and 123 to log in."
          onClose={() => setGoogleOpen(false)}
        />
      )}
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  fields: { gap: 10 },
  forgot: { alignSelf: 'flex-end', minHeight: Controls.height, justifyContent: 'center' },
  notice: { textAlign: 'center', marginBottom: Spacing.two },
  actions: { gap: 14, marginTop: Spacing.one },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: Spacing.three },
  caption: { flexShrink: 1, textAlign: 'center' },
  line: { height: 1, flex: 1 },
});
