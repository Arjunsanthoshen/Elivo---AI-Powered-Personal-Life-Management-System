import { isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js';
import { useRef, useState } from 'react';

import { clearNativeAutofillSnapshot } from '@/components/autofill/native';
import { supabase } from '@/lib/supabase';

export async function signOut() {
  await clearNativeAutofillSnapshot();
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw error;
}

const messages: Record<string, string> = {
  invalid_credentials: 'Incorrect email or password.',
  email_not_confirmed: 'Confirm your email before logging in. Check your inbox and spam folder.',
  user_already_exists: 'An account already exists. Log in or reset your password.',
  email_exists: 'This email is already registered. Try logging in.',
  email_address_invalid: 'Use a valid email address that can receive mail.',
  weak_password: 'Choose a stronger password with upper and lowercase letters, numbers and symbols.',
  same_password: 'Choose a password different from your current one.',
  reauthentication_needed: 'Log out and log back in before changing your password.',
  signup_disabled: 'New registrations are currently disabled.',
  current_password_invalid: 'Your current password is incorrect.',
  session_expired: 'Your session expired. Please log in again.',
};

function describe(error: unknown, fallback: string) {
  if (isAuthRetryableFetchError(error) || error instanceof TypeError)
    return 'Could not connect to Elivo. Check your connection and try again.';
  if (isAuthError(error)) {
    if (error.status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
    if (error.code && messages[error.code]) return messages[error.code];
  }
  return fallback;
}

export function useAuthRequest() {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  async function run(request: () => Promise<void>, fallback: string) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setNotice('');
    try {
      await request();
    } catch (error) {
      setNotice(describe(error, fallback));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return { busy, notice, setNotice, run };
}
