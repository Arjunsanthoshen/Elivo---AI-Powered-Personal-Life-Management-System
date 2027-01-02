import { formatDocumentFieldLabel, isDateDocumentField } from '@/components/documents/data';
import {
  isAdditionalInfoItem,
  PREDEFINED_IDENTITY_FIELDS,
  PREDEFINED_PERSONAL_FIELDS,
  type PredefinedSingletonField,
  type TrustedItem,
} from '@/components/profile/reconciliation';
import { labels, type Field } from '@/components/profile/fields';
import type { Education, ProfileValues } from '@/components/profile/service';
import { formatDisplayDate } from '@/lib/date';

export const AUTOFILL_PERMISSIONS_STORAGE_PREFIX = 'elivo.autofill.permissions.v1.';
export const AUTOFILL_PERMISSIONS_VERSION = 1;

export type AutofillCategory = 'personal' | 'contact' | 'identity' | 'education' | 'additional';

export const AUTOFILL_CATEGORIES: readonly { key: AutofillCategory; title: string; subtitle: string }[] = [
  { key: 'personal', title: 'Personal Information', subtitle: 'Name, date of birth, and personal details.' },
  { key: 'contact', title: 'Contact Information', subtitle: 'Email, phone, and residential address.' },
  { key: 'identity', title: 'Identity Documents', subtitle: 'Disabled by default for extra privacy.' },
  { key: 'education', title: 'Education', subtitle: 'Degrees, institutions, and completion dates.' },
  { key: 'additional', title: 'Additional Information', subtitle: 'Other current details accepted from your documents.' },
] as const;

export const SENSITIVE_AUTOFILL_FIELDS = new Set<string>([
  'aadhaar_number',
  'pan_number',
  'passport_number',
  'driving_licence_number',
  'voter_id_number',
  'residence_permit_number',
]);

export type AutofillField = {
  /** Stable permission key preserved across reloads and future native sync. */
  key: string;
  /** Canonical backend/profile field name (for future Android Autofill hints). */
  canonicalField: string;
  category: AutofillCategory;
  label: string;
  /** Raw current value for future authorized autofill payloads (never exposed directly when sensitive). */
  value: string;
  /** Safe value shown in the Permission Manager UI (masked for sensitive identifiers). */
  displayValue: string;
  context?: string | null;
  sensitive: boolean;
  defaultAllowed: boolean;
  iconField: Field | 'file';
};

export type AutofillPermissionsRecord = {
  version: 1;
  updatedAt: string;
  permissions: Record<string, boolean>;
};

export type AutofillPayloadField = {
  key: string;
  canonicalField: string;
  category: AutofillCategory;
  label: string;
  value: string;
  sensitive: boolean;
  requiresDeviceAuth: boolean;
};

export type AutofillPayload = {
  version: 1;
  userId: string;
  generatedAt: string;
  fields: AutofillPayloadField[];
};

export type StorageAdapter = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

export function autofillStorageKey(userId: string): string {
  return `${AUTOFILL_PERMISSIONS_STORAGE_PREFIX}${userId}`;
}

export function isSensitiveAutofillField(canonicalField: string): boolean {
  return SENSITIVE_AUTOFILL_FIELDS.has(canonicalField);
}

/** Mask sensitive identity numbers so full values are never unnecessarily exposed on screen. */
export function maskSensitiveValue(canonicalField: string, raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  if (canonicalField === 'aadhaar_number') {
    const digits = value.replace(/\D/g, '');
    if (digits.length >= 4) return `XXXX XXXX ${digits.slice(-4)}`;
  }
  const compact = value.replace(/\s+/g, '');
  if (compact.length <= 4) return '•'.repeat(compact.length);
  const keep = compact.length >= 8 ? 4 : 2;
  return `${'•'.repeat(Math.max(4, compact.length - keep))}${compact.slice(-keep)}`;
}

function formatFieldDisplay(canonicalField: string, raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (isSensitiveAutofillField(canonicalField)) {
    return maskSensitiveValue(canonicalField, trimmed);
  }
  if (isDateDocumentField(canonicalField, trimmed)) {
    return formatDisplayDate(trimmed, trimmed);
  }
  return trimmed;
}

function makeField(input: {
  key: string;
  canonicalField: string;
  category: AutofillCategory;
  label: string;
  value: string;
  context?: string | null;
  iconField: Field | 'file';
}): AutofillField | null {
  const trimmed = input.value.trim();
  if (!trimmed) return null;
  const sensitive = isSensitiveAutofillField(input.canonicalField);
  return {
    key: input.key,
    canonicalField: input.canonicalField,
    category: input.category,
    label: input.label,
    value: trimmed,
    displayValue: formatFieldDisplay(input.canonicalField, trimmed),
    ...(input.context !== undefined && { context: input.context }),
    sensitive,
    defaultAllowed: !sensitive,
    iconField: input.iconField,
  };
}

export type BuildAutofillFieldsInput = {
  profile?: ProfileValues | null;
  email?: string;
  singletons?: Partial<Record<PredefinedSingletonField, string>>;
  education?: Education[] | null;
  trustedItems?: (TrustedItem & { category?: string; family_profile_id?: string | null })[] | null;
};

/**
 * Aggregate only current, personal, trusted profile values into autofill-eligible
 * entries. Strictly excludes historical records and family-scoped entries.
 */
export function buildAutofillFields(input: BuildAutofillFieldsInput): AutofillField[] {
  const fields: AutofillField[] = [];
  const push = (entry: AutofillField | null) => {
    if (entry) fields.push(entry);
  };

  const personal = input.profile;
  const singletons = input.singletons ?? {};

  // Personal Information
  if (personal?.name) {
    push(makeField({
      key: 'profile.full_name',
      canonicalField: 'full_name',
      category: 'personal',
      label: labels.name,
      value: personal.name,
      iconField: 'name',
    }));
  }
  if (personal?.birthDate) {
    push(makeField({
      key: 'profile.date_of_birth',
      canonicalField: 'date_of_birth',
      category: 'personal',
      label: labels.birthDate,
      value: personal.birthDate,
      iconField: 'birthDate',
    }));
  }
  for (const field of PREDEFINED_PERSONAL_FIELDS) {
    const val = singletons[field];
    if (val) {
      push(makeField({
        key: `singleton.${field}`,
        canonicalField: field,
        category: 'personal',
        label: labels[field],
        value: val,
        iconField: field,
      }));
    }
  }

  // Contact Information
  if (input.email?.trim()) {
    push(makeField({
      key: 'profile.email',
      canonicalField: 'email',
      category: 'contact',
      label: labels.email,
      value: input.email,
      iconField: 'email',
    }));
  }
  const contactColumns: readonly [keyof ProfileValues, string, Field][] = [
    ['phone', 'phone', 'phone'],
    ['address', 'address_line', 'address'],
    ['city', 'city', 'city'],
    ['state', 'state', 'state'],
    ['postalCode', 'postal_code', 'postalCode'],
    ['country', 'country', 'country'],
  ];
  for (const [profileKey, canonicalField, uiField] of contactColumns) {
    const val = personal?.[profileKey];
    if (val) {
      push(makeField({
        key: `profile.${canonicalField}`,
        canonicalField,
        category: 'contact',
        label: labels[uiField],
        value: val,
        iconField: uiField,
      }));
    }
  }

  // Identity Documents (always sensitive -> disabled by default)
  for (const field of PREDEFINED_IDENTITY_FIELDS) {
    const val = singletons[field];
    if (val) {
      push(makeField({
        key: `singleton.${field}`,
        canonicalField: field,
        category: 'identity',
        label: labels[field],
        value: val,
        iconField: field,
      }));
    }
  }

  // Education records
  const educationList = input.education ?? [];
  const multipleEducation = educationList.length > 1;
  educationList.forEach((entry, index) => {
    const suffix = multipleEducation ? ` (${index + 1})` : '';
    push(makeField({
      key: `education.${entry.id}.degree`,
      canonicalField: 'degree',
      category: 'education',
      label: `Degree${suffix}`,
      value: entry.value,
      iconField: 'degree',
    }));
    if (entry.organization) {
      push(makeField({
        key: `education.${entry.id}.institution`,
        canonicalField: 'institution',
        category: 'education',
        label: `Institution${suffix}`,
        value: entry.organization,
        iconField: 'institution',
      }));
    }
    if (entry.end_date) {
      push(makeField({
        key: `education.${entry.id}.graduation_date`,
        canonicalField: 'graduation_date',
        category: 'education',
        label: `Graduation date${suffix}`,
        value: entry.end_date,
        iconField: 'graduationDate',
      }));
    }
  });

  // Additional current trusted information (exclude historical, duplicates, and any family-scoped rows)
  for (const item of input.trustedItems ?? []) {
    if (!item || !item.id || item.historical) continue;
    if (item.family_profile_id) continue;
    if (item.category && item.category !== 'document_information') continue;
    if (!isAdditionalInfoItem(item)) continue;
    const baseLabel = formatDocumentFieldLabel(item.field_name);
    push(makeField({
      key: `additional.${item.id}`,
      canonicalField: item.field_name,
      category: 'additional',
      label: item.context?.trim() ? `${baseLabel} · ${item.context.trim()}` : baseLabel,
      value: item.value,
      context: item.context,
      iconField: 'file',
    }));
  }

  return fields;
}

export function defaultPermissionForField(field: Pick<AutofillField, 'canonicalField' | 'sensitive'>): boolean {
  return !field.sensitive && !isSensitiveAutofillField(field.canonicalField);
}

/**
 * Resolve a field's effective permission without overwriting explicit saved choices.
 * Newly discovered fields inherit their default rule (ordinary=true, sensitive=false).
 */
export function resolveFieldPermission(
  field: Pick<AutofillField, 'key' | 'canonicalField' | 'sensitive'>,
  savedPermissions: Readonly<Record<string, boolean>>,
): boolean {
  if (Object.prototype.hasOwnProperty.call(savedPermissions, field.key)) {
    const stored = savedPermissions[field.key];
    if (typeof stored === 'boolean') return stored;
  }
  return defaultPermissionForField(field);
}

export function groupAutofillFields(fields: AutofillField[]) {
  return AUTOFILL_CATEGORIES
    .map(cat => ({ ...cat, fields: fields.filter(field => field.category === cat.key) }))
    .filter(section => section.fields.length > 0);
}

/**
 * Build the safe payload intended for future Android AutofillService sync.
 * Strictly omits disabled fields and marks sensitive fields as requiring device auth.
 */
export function buildAutofillPayload(
  userId: string,
  fields: AutofillField[],
  permissions: Readonly<Record<string, boolean>>,
  now = new Date(),
): AutofillPayload {
  const allowed: AutofillPayloadField[] = [];
  for (const field of fields) {
    if (!resolveFieldPermission(field, permissions)) continue;
    allowed.push({
      key: field.key,
      canonicalField: field.canonicalField,
      category: field.category,
      label: field.label,
      value: field.value,
      sensitive: field.sensitive,
      requiresDeviceAuth: field.sensitive,
    });
  }
  return {
    version: AUTOFILL_PERMISSIONS_VERSION,
    userId,
    generatedAt: now.toISOString(),
    fields: allowed,
  };
}

function sanitizePermissions(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof key === 'string' && key.length > 0 && typeof value === 'boolean') {
      result[key] = value;
    }
  }
  return result;
}

export async function loadAutofillPermissions(
  storage: StorageAdapter,
  userId: string,
): Promise<AutofillPermissionsRecord> {
  const raw = await storage.getItem(autofillStorageKey(userId));
  if (!raw) {
    return { version: AUTOFILL_PERMISSIONS_VERSION, updatedAt: '', permissions: {} };
  }
  const parsed = JSON.parse(raw) as Partial<AutofillPermissionsRecord> | null;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Saved autofill preferences could not be read.');
  }
  return {
    version: AUTOFILL_PERMISSIONS_VERSION,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    permissions: sanitizePermissions(parsed.permissions),
  };
}

export async function saveAutofillPermissions(
  storage: StorageAdapter,
  userId: string,
  permissions: Readonly<Record<string, boolean>>,
  now = new Date(),
): Promise<AutofillPermissionsRecord> {
  const record: AutofillPermissionsRecord = {
    version: AUTOFILL_PERMISSIONS_VERSION,
    updatedAt: now.toISOString(),
    permissions: sanitizePermissions(permissions),
  };
  await storage.setItem(autofillStorageKey(userId), JSON.stringify(record));
  return record;
}
