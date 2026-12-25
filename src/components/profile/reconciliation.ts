import { API_BASE_URL } from '@/lib/api-url';
import { supabase } from '@/lib/supabase';
import type { DocumentField } from '@/components/documents/data';

export type ReconciliationState = 'matching' | 'new' | 'conflict' | 'needs_review' | 'dismissed';
export type ReconciliationProposal = {
  id: string;
  document_id: string;
  field_name: string;
  profile_field?: string;
  value: string;
  current_value: string | null;
  context: string | null;
  state: ReconciliationState;
  mode: 'single' | 'record';
  competing?: boolean;
  source: string;
  family_profile_id: string | null;
  page: number | null;
  confidence: number | null;
  review_status: string;
  token: string;
};
export type ReminderProposal = { id: string; field_id: string; title: string; date: string | null; raw_date: string; time?: string | null; raw_time?: string };
export type ReminderDecision = { id: string; action: 'accept' | 'remove'; date?: string; scheduled_at?: string; title?: string };
export type ReconciliationResult = {
  suggestions: ReconciliationProposal[];
  family_profile_id: string | null;
  subject_name: string | null;
  routine_fields?: string[];
  fields?: DocumentField[];
  snapshot?: string;
  reminder_proposals?: ReminderProposal[];
  needs_review?: boolean;
  extraction_ambiguities?: string[];
};
export type TrustedItem = {
  id: string;
  field_name: string;
  value: string;
  context: string | null;
  historical: boolean;
};
export type ReconciliationDecision = 'accept' | 'retain';

export const reconciliationLabels: Record<ReconciliationState, string> = {
  matching: 'Matches profile', new: 'New information', conflict: 'Conflicting information',
  needs_review: 'Needs clarification', dismissed: 'Rejected',
};
export const needsDecision = (state: ReconciliationState) => state === 'new' || state === 'conflict' || state === 'needs_review';

export class ReconciliationError extends Error {
  constructor(public status: number, message: string, public fields: Record<string, string> = {}) { super(message); }
}

async function request<T>(owner: string, path: string, body?: object): Promise<T> {
  const getToken = async (refresh = false) => {
    const result = refresh ? await supabase.auth.refreshSession() : await supabase.auth.getSession();
    if (result.error || result.data.session?.user.id !== owner) throw new ReconciliationError(401, 'Sign in to the owning account.');
    return result.data.session.access_token;
  };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  const send = (token: string) => fetch(`${API_BASE_URL}/api/reconciliation${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'X-Elivo-Time-Zone': Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC', ...(body && { 'Content-Type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }), signal: controller.signal,
  });
  try {
    let response = await send(await getToken());
    if (response.status === 401) response = await send(await getToken(true));
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      const detail = payload?.detail;
      const message = response.status === 409
        ? (detail === 'Reminder already exists.' ? detail : 'The document or trusted value changed. Reload the review before saving.')
        : response.status === 422 ? (typeof detail?.message === 'string' ? detail.message : 'Enter valid, unambiguous values before saving.')
        : response.status === 404 ? (detail === 'Not Found' ? 'The backend is missing the reconciliation route. Restart the current backend.' : 'Document or profile information is unavailable.')
        : response.status === 503 && typeof detail === 'string' ? detail : 'Couldn’t reconcile extracted information. Try again.';
      throw new ReconciliationError(response.status, message, detail?.fields ?? {});
    }
    return await response.json() as T;
  } catch (error) {
    if (error instanceof ReconciliationError) throw error;
    throw new ReconciliationError(0, 'Couldn’t reach the reconciliation backend. Check the device connection and API URL, then retry.');
  } finally { clearTimeout(timeout); }
}

export function loadReconciliation(owner: string, familyId?: string) {
  return request<ReconciliationResult>(owner, familyId ? `?family_profile_id=${encodeURIComponent(familyId)}` : '');
}
export function loadDocumentReconciliation(owner: string, documentId: string) {
  return request<ReconciliationResult & { fields: DocumentField[]; routine_fields: string[]; snapshot: string }>(owner, `/documents/${encodeURIComponent(documentId)}`);
}
export const PREDEFINED_PERSONAL_FIELDS = ['gender', 'blood_group', 'nationality', 'place_of_birth'] as const;
export const PREDEFINED_IDENTITY_FIELDS = [
  'aadhaar_number',
  'pan_number',
  'driving_licence_number',
  'passport_number',
  'voter_id_number',
  'residence_permit_number',
] as const;
export type PredefinedSingletonField =
  | (typeof PREDEFINED_PERSONAL_FIELDS)[number]
  | (typeof PREDEFINED_IDENTITY_FIELDS)[number];

export const PREDEFINED_SINGLETON_SET = new Set<string>([
  ...PREDEFINED_PERSONAL_FIELDS,
  ...PREDEFINED_IDENTITY_FIELDS,
]);

export const COLUMN_FIELD_NAMES = new Set<string>([
  'full_name', 'date_of_birth', 'phone', 'address_line', 'city', 'state', 'postal_code', 'country',
]);

export const EDUCATION_FIELD_NAMES = new Set<string>(['degree', 'institution', 'graduation_date']);

/**
 * Exclude historical items and any fields already shown in predefined profile
 * or education sections so values are never duplicated across sections.
 */
export function isAdditionalInfoItem(item: Pick<TrustedItem, 'field_name' | 'historical'>): boolean {
  if (item.historical) return false;
  return (
    !PREDEFINED_SINGLETON_SET.has(item.field_name) &&
    !COLUMN_FIELD_NAMES.has(item.field_name) &&
    !EDUCATION_FIELD_NAMES.has(item.field_name)
  );
}

export function loadTrustedItems(owner: string, familyId?: string) {
  return request<TrustedItem[]>(owner, `/trusted${familyId ? `?family_profile_id=${encodeURIComponent(familyId)}` : ''}`);
}
export function saveTrustedSingleton(owner: string, field_name: string, value: string, familyId?: string) {
  return request<Partial<TrustedItem> & { field_name: string; value: string | null }>(owner, '/trusted/singleton', {
    field_name, value, ...(familyId && { family_profile_id: familyId }),
  });
}
export function updateTrustedItem(owner: string, itemId: string, value: string, context?: string | null, familyId?: string) {
  return request<TrustedItem>(owner, `/trusted/${encodeURIComponent(itemId)}/update`, {
    value, ...(context !== undefined && { context }), ...(familyId && { family_profile_id: familyId }),
  });
}
export function deleteTrustedItem(owner: string, itemId: string, familyId?: string) {
  return request<{ deleted: boolean; id: string }>(owner, `/trusted/${encodeURIComponent(itemId)}/delete`, {
    ...(familyId && { family_profile_id: familyId }),
  });
}
export function resolveReconciliation(owner: string, proposal: ReconciliationProposal, decision: ReconciliationDecision, value?: string) {
  return request<{ state: ReconciliationState }>(owner, '/resolve', {
    document_id: proposal.document_id, field_id: proposal.id, token: proposal.token, decision, ...(value !== undefined && { value }),
  });
}


export type ReviewChange = { field_id: string; action: 'accept' | 'remove'; value?: string; replace?: boolean };
export type ReviewBatch = { request_id: string; snapshot: string; changes: ReviewChange[]; reminders?: ReminderDecision[]; title?: string; category?: string };
export type ReviewSaveResult = {
  saved: boolean;
  replayed: boolean;
  saved_profile_fields?: string[];
  saved_item_fields?: string[];
  document_only_fields?: string[];
};
export function saveDocumentReview(owner: string, documentId: string, batch: ReviewBatch) {
  return request<ReviewSaveResult>(owner, `/documents/${encodeURIComponent(documentId)}/save`, batch);
}
