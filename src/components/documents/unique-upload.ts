import { digest, randomUUID, CryptoDigestAlgorithm } from 'expo-crypto';
import { API_BASE_URL } from '@/lib/api-url';
import { supabase } from '@/lib/supabase';
import { validateDocumentBytes, type DocumentDraft } from './data';
import { getDocument, uploadHashedDocument } from './service';

function diagLog(stage: string, payload?: Record<string, unknown>) {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    console.log(`[upload-diag] ${stage}`, payload ?? {});
  }
}

export async function uploadUniqueDocument(owner: string, draft: DocumentDraft, bytes: ArrayBuffer) {
  const issue = validateDocumentBytes(draft.mimeType, bytes);
  if (issue) throw new Error(issue);
  const hash = Array.from(new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
  diagLog('hash_computed', { sha256Prefix: hash.slice(0, 8), byteLength: bytes.byteLength, mimeType: draft.mimeType, apiBaseUrl: API_BASE_URL });
  const token = async (refresh = false) => {
    const { data, error } = refresh ? await supabase.auth.refreshSession() : await supabase.auth.getSession();
    if (error || data.session?.user.id !== owner) throw new Error('Sign in to upload documents.');
    return data.session.access_token;
  };
  const body = JSON.stringify({ sha256: hash, size: bytes.byteLength, family_profile_id: draft.familyProfileId || null });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  const startedMs = Date.now();
  const duplicateUrl = `${API_BASE_URL}/api/documents/duplicate`;
  let existing;
  try {
    diagLog('duplicate_check_start', { url: duplicateUrl, hasFamilyProfile: !!draft.familyProfileId });
    const send = (accessToken: string) => fetch(duplicateUrl, {
      method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body, signal: controller.signal,
    });
    let response = await send(await token());
    let refreshedAuth = false;
    if (response.status === 401) {
      refreshedAuth = true;
      response = await send(await token(true));
    }
    const elapsedMs = Date.now() - startedMs;
    if (!response.ok) {
      let safeDetail: string | undefined;
      try {
        const text = await response.text();
        safeDetail = text.slice(0, 200);
      } catch {
        safeDetail = undefined;
      }
      diagLog('duplicate_check_http_error', { url: duplicateUrl, status: response.status, elapsedMs, refreshedAuth, detail: safeDetail });
      throw new Error('Could not check for duplicate documents. Retry when connected.');
    }
    const match = await response.json() as { document_id: string | null };
    diagLog('duplicate_check_ok', { status: response.status, elapsedMs, refreshedAuth, matchedDocumentId: match.document_id ?? null });
    if (match.document_id) {
      existing = await getDocument(owner, match.document_id) ?? undefined;
      diagLog('duplicate_lookup_existing', { matchedDocumentId: match.document_id, found: !!existing, familyMatches: existing ? existing.family_profile_id === (draft.familyProfileId || null) : null });
      if (existing && existing.family_profile_id !== (draft.familyProfileId || null)) throw new Error('Document ownership changed. Retry upload.');
    }
  } catch (error) {
    diagLog('duplicate_check_exception', {
      url: duplicateUrl,
      elapsedMs: Date.now() - startedMs,
      aborted: controller.signal.aborted,
      name: error instanceof Error ? error.name : typeof error,
      message: error instanceof Error ? error.message : String(error),
    });
    throw error;
  } finally { clearTimeout(timeout); }
  return uploadHashedDocument(owner, randomUUID(), draft, bytes, hash, existing);
}
