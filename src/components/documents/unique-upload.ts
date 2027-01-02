import { digest, randomUUID, CryptoDigestAlgorithm } from 'expo-crypto';
import { API_BASE_URL } from '@/lib/api-url';
import { supabase } from '@/lib/supabase';
import { validateDocumentBytes, type DocumentDraft } from './data';
import { getDocument, uploadHashedDocument } from './service';

export async function uploadUniqueDocument(owner: string, draft: DocumentDraft, bytes: ArrayBuffer) {
  const issue = validateDocumentBytes(draft.mimeType, bytes);
  if (issue) throw new Error(issue);
  const hash = Array.from(new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
  const token = async (refresh = false) => {
    const { data, error } = refresh ? await supabase.auth.refreshSession() : await supabase.auth.getSession();
    if (error || data.session?.user.id !== owner) throw new Error('Sign in to upload documents.');
    return data.session.access_token;
  };
  const body = JSON.stringify({ sha256: hash, size: bytes.byteLength, family_profile_id: draft.familyProfileId || null });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  let existing;
  try {
    const send = (accessToken: string) => fetch(`${API_BASE_URL}/api/documents/duplicate`, {
      method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body, signal: controller.signal,
    });
    let response = await send(await token());
    if (response.status === 401) response = await send(await token(true));
    if (!response.ok) throw new Error('Could not check for duplicate documents. Retry when connected.');
    const match = await response.json() as { document_id: string | null };
    if (match.document_id) {
      existing = await getDocument(owner, match.document_id) ?? undefined;
      if (existing && existing.family_profile_id !== (draft.familyProfileId || null)) throw new Error('Document ownership changed. Retry upload.');
    }
  } finally { clearTimeout(timeout); }
  return uploadHashedDocument(owner, randomUUID(), draft, bytes, hash, existing);
}
