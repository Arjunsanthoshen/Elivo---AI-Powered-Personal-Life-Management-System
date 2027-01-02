import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import {
  buildAutofillFields,
  buildAutofillPayload,
  loadAutofillPermissions,
  type AutofillPayload,
  type BuildAutofillFieldsInput,
  type StorageAdapter,
} from './permissions';

export type NativeAutofillStatus = {
  supported: boolean;
  enabled: boolean;
  hasSnapshot: boolean;
  ordinaryCount: number;
  sensitiveCount: number;
  updatedAt: number;
  expiresAt: number;
  userId: string | null;
};

type NativeElivoAutofillModule = {
  isSupported: () => Promise<boolean>;
  isEnabled: () => Promise<boolean>;
  openAutofillSettings: () => Promise<boolean>;
  syncSnapshot: (payloadJson: string) => Promise<boolean>;
  clearSnapshot: () => Promise<boolean>;
  getStatus: () => Promise<NativeAutofillStatus>;
};

const UNAVAILABLE_STATUS: NativeAutofillStatus = {
  supported: false,
  enabled: false,
  hasSnapshot: false,
  ordinaryCount: 0,
  sensitiveCount: 0,
  updatedAt: 0,
  expiresAt: 0,
  userId: null,
};

function getNativeModule(): NativeElivoAutofillModule | null {
  if (Platform.OS !== 'android') return null;
  try {
    return requireOptionalNativeModule<NativeElivoAutofillModule>('ElivoAutofill');
  } catch {
    return null;
  }
}

export function isNativeAutofillAvailable(): boolean {
  return getNativeModule() !== null;
}

export async function getNativeAutofillStatus(): Promise<NativeAutofillStatus> {
  const mod = getNativeModule();
  if (!mod) return UNAVAILABLE_STATUS;
  try {
    return await mod.getStatus();
  } catch {
    return UNAVAILABLE_STATUS;
  }
}

export async function openAndroidAutofillSettings(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) return false;
  try {
    return await mod.openAutofillSettings();
  } catch {
    return false;
  }
}

export async function syncNativeAutofillSnapshot(payload: AutofillPayload): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) return false;
  try {
    return await mod.syncSnapshot(JSON.stringify(payload));
  } catch {
    return false;
  }
}

export async function clearNativeAutofillSnapshot(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) return false;
  try {
    return await mod.clearSnapshot();
  } catch {
    return false;
  }
}

/**
 * Load saved permissions for the user, construct the filtered Phase 1 payload
 * (strictly excluding disabled, historical, and family-scoped values), and push
 * it to the native Keystore-encrypted Android store when available.
 */
export async function syncUserAutofillState(
  storage: StorageAdapter,
  userId: string,
  input: BuildAutofillFieldsInput,
  enabled: boolean,
): Promise<boolean> {
  if (!userId || !enabled) {
    return clearNativeAutofillSnapshot();
  }
  if (!isNativeAutofillAvailable()) return false;
  const record = await loadAutofillPermissions(storage, userId);
  const fields = buildAutofillFields(input);
  const payload = buildAutofillPayload(userId, fields, record.permissions);
  return syncNativeAutofillSnapshot(payload);
}
