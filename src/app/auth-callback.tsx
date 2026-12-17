import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { AuthDialog, backToLogin } from '@/auth/auth-screen';
import { useTheme } from '@/hooks/use-theme';
import { supabase } from '@/lib/supabase';

export default function AuthCallback() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const exchanged = useRef<string | null>(null);
  const [failedCode, setFailedCode] = useState<string>();
  const theme = useTheme();

  useEffect(() => {
    if (!code || typeof code !== 'string' || exchanged.current === code) return;
    exchanged.current = code;
    // Supabase determines SIGNED_IN vs PASSWORD_RECOVERY from its stored PKCE verifier.
    supabase.auth.exchangeCodeForSession(code).then(({ error }) => {
      if (error && exchanged.current === code) setFailedCode(code);
    }).catch(() => {
      if (exchanged.current === code) setFailedCode(code);
    });
  }, [code]);

  if (!code || typeof code !== 'string' || failedCode === code) {
    return (
      <AuthDialog
        title="Couldn’t open this link"
        message="Try logging in if you confirmed your email. For a password reset, request a fresh link and open it on the same device and in the same app."
        action="Back to Login"
        onClose={backToLogin}
      />
    );
  }
  return <ActivityIndicator size="large" color={theme.accent} style={{ flex: 1, backgroundColor: theme.background }} />;
}
