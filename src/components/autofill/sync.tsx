import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect } from 'react';
import { useSession } from '@/auth/session';
import { usePreferences } from '@/components/dashboard/preferences';
import { useProfile } from '@/components/profile/provider';
import { clearNativeAutofillSnapshot, isNativeAutofillAvailable, syncUserAutofillState } from './native';

const SYNC_DEBOUNCE_MS = 300;

/**
 * Headless bridge that keeps the Android Keystore-encrypted autofill snapshot
 * aligned with Elivo's current trusted profile and saved permissions.
 * Clears cached native data when the Autofill module is disabled.
 * No-op in Expo Go, iOS, and web.
 */
export function AutofillSyncBridge() {
  const userId = useSession().session?.user.id ?? '';
  const { prefs } = usePreferences();
  const autofillEnabled = prefs.enabled.Autofill;
  const { profile, education, singletons, trustedItems, email } = useProfile();

  useEffect(() => {
    if (!isNativeAutofillAvailable()) return;
    if (!userId || !autofillEnabled) {
      void clearNativeAutofillSnapshot();
      return;
    }
    if (!profile.data) return;

    const timer = setTimeout(() => {
      void syncUserAutofillState(
        AsyncStorage,
        userId,
        {
          profile: profile.data,
          email,
          singletons,
          education: education.data,
          trustedItems,
        },
        true,
      ).catch(() => {
        // Non-fatal: next profile/permission update or screen focus retries sync.
      });
    }, SYNC_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [autofillEnabled, education.data, email, profile.data, singletons, trustedItems, userId]);

  return null;
}
