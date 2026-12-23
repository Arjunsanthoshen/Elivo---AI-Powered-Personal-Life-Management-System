import { API_BASE_URL } from '@/lib/api-url';
import { supabase } from '@/lib/supabase';
import type { DocumentField } from '@/components/documents/data';

export type ReconciliationState = 'matching' | 'new' | 'conflict' | 'historical' | 'needs_review' | 'dismissed';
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
export type ReconciliationResult = {
  suggestions: ReconciliationProposal[];
  family_profile_id: string | null;
  subject_name: string | null;
  routine_fields?: string[];
  fields?: DocumentField[];
  snapshot?: string;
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
  historical: 'Previously accepted', needs_review: 'Needs clarification', dismissed: 'Rejected',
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
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }), signal: controller.signal,
  });
  try {
    let response = await send(await getToken());
    if (response.status === 401) response = await send(await getToken(true));
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      const detail = payload?.detail;
      const message = response.status === 409 ? 'The document or trusted value changed. Reload the review before saving.'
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
export function loadTrustedItems(owner: string, familyId?: string) {
  return request<TrustedItem[]>(owner, `/trusted${familyId ? `?family_profile_id=${encodeURIComponent(familyId)}` : ''}`);
}
export function resolveReconciliation(owner: string, proposal: ReconciliationProposal, decision: ReconciliationDecision, value?: string) {
  return request<{ state: ReconciliationState }>(owner, '/resolve', {
    document_id: proposal.document_id, field_id: proposal.id, token: proposal.token, decision, ...(value !== undefined && { value }),
  });
}


export type ReviewChange = { field_id: string; action: 'accept' | 'remove'; value?: string; replace?: boolean };
export type ReviewBatch = { request_id: string; snapshot: string; changes: ReviewChange[]; title?: string; category?: string };
export function saveDocumentReview(owner: string, documentId: string, batch: ReviewBatch) {
  return request<{ saved: boolean; replayed: boolean }>(owner, `/documents/${encodeURIComponent(documentId)}/save`, batch);
}
