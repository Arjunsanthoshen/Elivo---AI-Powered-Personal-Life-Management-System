import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { createContext, type PropsWithChildren, useContext, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Platform } from 'react-native';

import { AuthDialog } from '@/auth/auth-screen';
import { useTheme } from '@/hooks/use-theme';
import { supabase } from '@/lib/supabase';

const recoveryKey = 'elivo.auth.recovery';
type State = { session: Session | null; recovering: boolean };
const SessionContext = createContext<(State & { finishRecovery: () => Promise<void> }) | null>(null);

export function SessionProvider({ children }: PropsWithChildren) {
  const theme = useTheme();
  const [state, setState] = useState<State>();
  const [restoreError, setRestoreError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [profileError, setProfileError] = useState(false);
  const userId = state?.recovering ? undefined : state?.session?.user.id;

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    // Read the reset flag before subscribing so a restart cannot briefly show the dashboard.
    AsyncStorage.getItem(recoveryKey).then((recoveryId) => {
      if (!active) return;
      // INITIAL_SESSION follows Supabase's own session restoration and token refresh.
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        if (!session) {
          setState({ session: null, recovering: false });
          if (event === 'SIGNED_OUT') {
            void AsyncStorage.removeItem(recoveryKey).catch(() => setRestoreError(true));
          }
          return;
        }
        if (event === 'PASSWORD_RECOVERY') {
          void AsyncStorage.setItem(recoveryKey, session.user.id).catch(() => setRestoreError(true));
        }
        setState((previous) => ({
          session,
          recovering: event === 'PASSWORD_RECOVERY' || (previous
            ? previous.recovering && previous.session?.user.id === session.user.id
            : recoveryId === session.user.id),
        }));
      });
      unsubscribe = () => data.subscription.unsubscribe();
    }).catch(() => {
      if (active) setRestoreError(true);
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [attempt]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    function refresh(status: typeof AppState.currentState) {
      if (status === 'active') void supabase.auth.startAutoRefresh();
      else void supabase.auth.stopAutoRefresh();
    }
    refresh(AppState.currentState);
    const listener = AppState.addEventListener('change', refresh);
    return () => {
      listener.remove();
      void supabase.auth.stopAutoRefresh();
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    // Insert only the known column. Conflict handling preserves all existing personal fields.
    supabase.from('profiles').upsert(
      { user_id: userId },
      { onConflict: 'user_id', ignoreDuplicates: true },
    ).then(({ error }) => {
      if (active && error) setProfileError(true);
    });
    return () => { active = false; };
  }, [userId]);

  async function finishRecovery() {
    await AsyncStorage.removeItem(recoveryKey);
    setState((previous) => previous && { ...previous, recovering: false });
  }

  if (restoreError) {
    return (
      <AuthDialog
        title="Device storage unavailable"
        message="Check your device storage and try again to resume your session."
        action="Retry"
        onClose={() => {
          setRestoreError(false);
          setAttempt((value) => value + 1);
        }}
      />
    );
  }
  if (!state) {
    return <ActivityIndicator size="large" color={theme.accent} style={{ flex: 1, backgroundColor: theme.background }} />;
  }
  return (
    <SessionContext.Provider value={{ ...state, finishRecovery }}>
      {children}
      {userId && profileError && (
        <AuthDialog
          title="Profile setup incomplete"
          message="You’re signed in, but we couldn’t initialize your profile. We’ll try again next time you sign in."
          onClose={() => setProfileError(false)}
        />
      )}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession requires a SessionProvider');
  return session;
}
