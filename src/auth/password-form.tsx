import { useState } from 'react';
import { Keyboard } from 'react-native';

import { useAuthRequest } from '@/auth/use-auth-request';
import { Button } from '@/components/button';
import { FormInput } from '@/components/form-input';
import { ThemedText } from '@/components/themed-text';
import { supabase } from '@/lib/supabase';

export function PasswordForm({ onRecovered }: { onRecovered?: () => Promise<void> }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saved, setSaved] = useState(false);
  const { busy, notice, setNotice, run } = useAuthRequest();

  function submit() {
    Keyboard.dismiss();
    if (!onRecovered && !current) return setNotice('Enter your current password.');
    if (!password.trim() || password.length < 8) return setNotice('Use at least 8 characters.');
    if (password !== confirm) return setNotice('Passwords do not match.');
    void run(async () => {
      const { error } = await supabase.auth.updateUser({
        password,
        ...(!onRecovered && { current_password: current }),
      });
      if (error) throw error;
      setCurrent('');
      setPassword('');
      setConfirm('');
      setSaved(true);
    }, 'Could not update your password. Check your details or request a new reset link.');
  }

  const icon = require('@/assets/images/icons/lock.png');
  const error = notice && <ThemedText themeColor="error" accessibilityRole="alert">{notice}</ThemedText>;
  if (saved) {
    return (
      <>
        <ThemedText>Your password has been updated.</ThemedText>
        {error}
        {onRecovered && (
          <Button label="Continue" disabled={busy} onPress={() => run(onRecovered, 'Could not continue. Try again.')} />
        )}
      </>
    );
  }
  return (
    <>
      {!onRecovered && (
        <FormInput label="Current password" secureTextEntry autoComplete="current-password"
          icon={icon} value={current} onChangeText={setCurrent} />
      )}
      <FormInput label="New password" secureTextEntry autoComplete="new-password"
        icon={icon} value={password} onChangeText={setPassword} />
      <FormInput label="Confirm password" secureTextEntry autoComplete="new-password"
        icon={icon} value={confirm} onChangeText={setConfirm} onSubmitEditing={submit} />
      {error}
      <Button disabled={busy} label={busy ? 'Saving…' : 'Change Password'} onPress={submit} />
    </>
  );
}
