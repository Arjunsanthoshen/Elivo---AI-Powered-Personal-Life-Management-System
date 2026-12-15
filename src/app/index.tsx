import { router } from 'expo-router';
import { type ComponentRef, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { AuthDialog, AuthScreen } from '@/auth/auth-screen';
import { useAuthRequest } from '@/auth/use-auth-request';
import { emailError } from '@/auth/validation';
import { Button } from '@/components/button';
import { FormInput } from '@/components/form-input';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { supabase } from '@/lib/supabase';

export default function LoginScreen() {
  const theme = useTheme();
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const { busy, notice, setNotice, run } = useAuthRequest();
  const [googleOpen, setGoogleOpen] = useState(false);
  const emailIssue = emailError(username);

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

    await run(async () => {
      const { error } = await supabase.auth.signInWithPassword({ email: username.trim(), password });
      if (error) throw error;
    }, 'Could not log in. Please try again.');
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
        disabled={busy}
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
        <Button disabled={busy} label={busy ? 'Logging in…' : 'Log In'} onPress={login} />
        <Button disabled={busy} label="Create Account" variant="outline" onPress={() => navigate('/register')} />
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
          title="Google sign-in unavailable"
          message="Google sign-in hasn’t been configured. Please use your email and password."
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
