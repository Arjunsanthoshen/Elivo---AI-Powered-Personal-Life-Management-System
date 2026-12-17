import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const key = (
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_KEY
)?.trim();

if (!url || !key?.startsWith('sb_publishable_')) {
  throw new Error('Set the Supabase project URL and publishable key in .env and restart Expo.');
}

export const supabase = createClient(url, key, {
  auth: {
    ...(Platform.OS !== 'web' && { storage: AsyncStorage }),
    persistSession: true,
    autoRefreshToken: true,
    flowType: 'pkce',
    detectSessionInUrl: false,
  },
});
