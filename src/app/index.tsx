import { Image } from 'expo-image';
import { type ComponentRef, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSession } from '@/auth/session';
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

  function preview(message: string) {
    Keyboard.dismiss();
    setSubmitted(false);
    setNotice(message);
  }

  async function login() {
    Keyboard.dismiss();
    setNotice('');
    setSubmitted(true);
    if (!username.trim() || !password) return;

    if (!(await signIn(username.trim(), password))) {
      setNotice('Incorrect username or password.');
    }
  }

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}>
          <View style={styles.panel}>
            <View style={styles.brand}>
              <Image source={require('@/assets/images/elivo.png')} style={styles.mark} />
              <Text accessibilityRole="header" style={[Typography.brand, { color: theme.text }]}>
                Elivo
              </Text>
            </View>
            <Text style={[Typography.body, styles.tagline, { color: theme.text }]}>
              Organize your documents, finances, health, and daily life in one place.
            </Text>
            <Image source={require('@/assets/images/login.png')} contentFit="contain" style={styles.art} />
            <View style={styles.fields}>
              <FormInput
                label="Username"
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
                error={submitted && !username.trim() ? 'Enter your username.' : undefined}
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
                error={submitted && !password ? 'Enter your password.' : undefined}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              style={styles.forgot}
              onPress={() => preview('Password reset is unavailable in this demo.')}>
              <Text style={[Typography.link, { color: theme.accent }]}>Forgot Password?</Text>
            </Pressable>
            {!!notice && (
              <Text accessibilityLiveRegion="polite" style={[Typography.caption, styles.notice, { color: submitted ? theme.error : theme.text }]}>
                {notice}
              </Text>
            )}
            <View style={styles.actions}>
              <Button label="Log In" onPress={login} />
              <Button
                label="Create Account"
                variant="outline"
                onPress={() => preview('Account creation is unavailable in this demo.')}
              />
            </View>
            <View style={styles.divider}>
              <View style={[styles.line, { backgroundColor: theme.border }]} />
              <Text style={[Typography.caption, styles.caption, { color: theme.textSecondary }]}>
                or continue with Google
              </Text>
              <View style={[styles.line, { backgroundColor: theme.border }]} />
            </View>
            <Button
              variant="neutral"
              icon={require('@/assets/images/icons/google.png')}
              label="Continue with Google"
              onPress={() => preview('Google sign-in is unavailable in this demo.')}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: '5.6%',
    paddingVertical: Spacing.three,
  },
  panel: { width: '100%', maxWidth: Controls.maxWidth },
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  mark: { width: 52, height: 52 },
  tagline: { alignSelf: 'center', textAlign: 'center', marginTop: 10, maxWidth: 300 },
  art: { width: '100%', aspectRatio: 320 / 164, marginVertical: Spacing.three },
  fields: { gap: 10 },
  forgot: { alignSelf: 'flex-end', minHeight: Controls.height, justifyContent: 'center' },
  notice: { textAlign: 'center', marginBottom: Spacing.two },
  actions: { gap: 14, marginTop: Spacing.one },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: Spacing.three },
  caption: { flexShrink: 1, textAlign: 'center' },
  line: { height: 1, flex: 1 },
});
