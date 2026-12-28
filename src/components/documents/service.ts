import { supabase } from '@/lib/supabase';
import { displayFile, documentDownloadName, mimeExtensions, PENDING_CATEGORY, DOCUMENT_ANALYSIS_VERSION_FIELD, DOCUMENT_REVIEW_RECEIPT_FIELD, validateDocumentBytes, type DocumentDraft, type DocumentField, type DocumentRow, type ReviewStatus, type VaultFile } from './data';

export const DOCUMENT_BUCKET = (
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_SUPABASE_DOCUMENTS_BUCKET?.trim())
  || 'documents'
);
export const PREVIEW_SECONDS = 300;
// Temporary upload diagnostics (dev-only; never logs file bytes, titles, or tokens).
function diagError(error: unknown) {
  if (!error || typeof error !== 'object') return { value: String(error) };
  const record = error as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of ['name', 'message', 'code', 'details', 'hint', 'status', 'statusCode']) {
    if (record[key] !== undefined) out[key] = record[key];
  }
  if (record.originalError !== undefined) out.originalError = diagError(record.originalError);
  return out;
}
function diagLog(stage: string, payload?: Record<string, unknown>) {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    console.log(`[upload-diag] ${stage}`, payload ?? {});
  }
}
export class UnconfirmedDocumentOperation extends Error {
  constructor() { super('The server did not confirm the document operation.'); }
}
export function uploadErrorMessage(error: unknown): string {
  if (error instanceof Error && /duplicate documents|Sign in to upload/.test(error.message)) return error.message;
  const fallback = 'Couldn’t confirm the upload. Check your connection and vault before trying again.';
  if (error instanceof UnconfirmedDocumentOperation || !error || typeof error !== 'object') return fallback;
  const { code, status, statusCode, name } = error as { code?: unknown; status?: unknown; statusCode?: unknown; name?: unknown };
  const httpStatus = Number(status ?? statusCode);
  if (httpStatus === 413 || code === 'EntityTooLarge') return 'The file exceeds the storage upload limit. Try a smaller file.';
  if (httpStatus === 415 || code === 'InvalidMimeType') return 'Storage rejected the file type. Try selecting the PDF or image again.';
  if (httpStatus === 401 || code === 'InvalidJWT') return 'Your session has expired. Sign in again and retry.';
  if (httpStatus === 403 || code === '42501' || code === 'AccessDenied') return 'Your account does not have permission to save this document.';
  const reference = typeof code === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(code) ? ` (${code})` : '';
  if (name === 'StorageApiError') return `File upload failed${reference}. Try again.`;
  if (reference) return `Couldn’t save document details${reference}. Try again.`;
  return fallback;
}
const columns = 'id,owner_user_id,family_profile_id,title,document_type,storage_path,mime_type,file_size_bytes,processing_status,uploaded_at,updated_at';
const fieldColumns = 'id,document_id,field_name,field_value,normalized_value,confidence_score,page_number,review_status';

export function objectPath(userId: string, id: string, mime: DocumentDraft['mimeType'], category?: string) {
  return `${userId}/${category === 'Health' ? 'health' : 'vault'}/${id}.${mimeExtensions[mime]}`;
}
function isOwnedPath(userId: string, path: string) {
  return typeof path === 'string' && path.startsWith(`${userId}/`) && path.split('/').every(part => part && part !== '..' && part !== '.');
}
function checkPath(userId: string, path: string) {
  if (!isOwnedPath(userId, path)) throw new Error('Document storage path is unavailable.');
}
function bucket() { return supabase.storage.from(DOCUMENT_BUCKET); }
// Only display metadata with a real object in the owner's private storage.
// List each referenced folder once, rather than signing or downloading every file.
async function storageBackedDocuments(userId: string, rows: DocumentRow[]) {
  const owned = rows.filter(row => row.owner_user_id === userId && isOwnedPath(userId, row.storage_path));
  const folders = new Set(owned.map(row => row.storage_path.slice(0, row.storage_path.lastIndexOf('/'))));
  const storedPaths = new Set<string>();
  const pageSize = 100;
  for (const folder of folders) {
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await bucket().list(folder, { limit: pageSize, offset, sortBy: { column: 'name', order: 'asc' } });
      if (error) throw error; // An unsuccessful request cannot establish that files are missing.
      for (const entry of data) {
        if (entry.id && entry.metadata?.size !== 0) storedPaths.add(`${folder}/${entry.name}`);
      }
      if (data.length < pageSize) break;
    }
  }
  return owned.filter(row => storedPaths.has(row.storage_path)).map(displayFile);
}
export async function listDocuments(userId: string): Promise<VaultFile[]> {
  const rows: DocumentRow[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('documents').select(columns).eq('owner_user_id', userId)
      .order('uploaded_at', { ascending: false }).order('id').range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...data as DocumentRow[]);
    if (data.length < pageSize) return storageBackedDocuments(userId, rows);
  }
}
export async function getDocument(userId: string, id: string): Promise<VaultFile | null> {
  const { data, error } = await supabase.from('documents').select(columns).eq('owner_user_id', userId).eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? displayFile(data as DocumentRow) : null;
}
export class DuplicateDocumentError extends Error {
  constructor(public file: VaultFile) { super('This document is already in your Vault.'); }
}
async function uploadVerifiedBytes(storagePath: string, mime: DocumentDraft['mimeType'], bytes: ArrayBuffer) {
  const startedMs = Date.now();
  diagLog('storage_upload_start', { storagePath, mimeType: mime, byteLength: bytes.byteLength });
  const { error: uploadError } = await bucket().upload(storagePath, bytes, { contentType: mime, upsert: false, cacheControl: '0' });
  diagLog('storage_upload_result', {
    storagePath,
    elapsedMs: Date.now() - startedMs,
    ok: !uploadError,
    ...(uploadError && { error: diagError(uploadError) }),
  });
  if (uploadError) {
    const uncertain = uploadError.name === 'StorageUnknownError' || ('status' in uploadError && Number(uploadError.status) >= 500);
    const duplicate = ('status' in uploadError && Number(uploadError.status) === 409) || ('code' in uploadError && ['Duplicate', 'ResourceAlreadyExists', 'KeyAlreadyExists'].includes(String(uploadError.code)));
    diagLog('storage_upload_classify', { uncertain, duplicate, error: diagError(uploadError) });
    if (!uncertain && !duplicate) throw uploadError;
    // Storage may have committed the bytes before a previous metadata insert
    // failed. Confirm the original bytes before reusing the same object path.
    try {
      const { data: stored, error } = await bucket().download(storagePath);
      if (error || !stored) {
        diagLog('storage_verify_download_failed', { storagePath, hasStored: !!stored, error: error ? diagError(error) : null });
        throw new UnconfirmedDocumentOperation();
      }
      const existingBytes = new Uint8Array(await stored.arrayBuffer());
      const selectedBytes = new Uint8Array(bytes);
      const bytesMatch = existingBytes.length === selectedBytes.length && existingBytes.every((byte, index) => byte === selectedBytes[index]);
      diagLog('storage_verify_download_result', { storagePath, existingLength: existingBytes.length, selectedLength: selectedBytes.length, bytesMatch });
      if (!bytesMatch) {
        throw new UnconfirmedDocumentOperation();
      }
    } catch (verifyError) {
      diagLog('storage_verify_download_exception', { storagePath, error: diagError(verifyError) });
      throw new UnconfirmedDocumentOperation();
    }
    return duplicate;
  }
  return false;
}
export async function uploadDocument(userId: string, id: string, draft: DocumentDraft, bytes: ArrayBuffer) {
  const issue = validateDocumentBytes(draft.mimeType, bytes);
  if (issue || !draft.title.trim()) throw new Error(issue || 'Enter a title.');
  const category = draft.category?.trim() || PENDING_CATEGORY;
  if (draft.familyProfileId) {
    const { data, error } = await supabase.from('family_profiles').select('id').eq('owner_user_id', userId).eq('id', draft.familyProfileId).maybeSingle();
    if (error || !data) throw new Error('The selected family profile is unavailable.');
  }
  const storagePath = objectPath(userId, id, draft.mimeType, category);
  // Retrying the same selected upload after an ambiguous response must not create a second row.
  const previous = await getDocument(userId, id);
  if (previous) return previous;
  await uploadVerifiedBytes(storagePath, draft.mimeType, bytes);
  const { data, error, status } = await supabase.from('documents').insert({
    id, owner_user_id: userId, family_profile_id: draft.familyProfileId || null,
    title: draft.title.trim(), document_type: category, storage_path: storagePath,
    mime_type: draft.mimeType, file_size_bytes: bytes.byteLength, processing_status: 'uploaded',
  }).select(columns).single();
  if (!error) return displayFile(data as DocumentRow);
  // A connection failure may have happened after the database committed the insert.
  let existing: VaultFile | null;
  try { existing = await getDocument(userId, id); }
  catch { throw new UnconfirmedDocumentOperation(); }
  if (existing?.storage_path === storagePath) return existing;
  if (status === 0 || status >= 500) throw new UnconfirmedDocumentOperation();
  throw error;
}
/**
 * Reserve metadata before uploading. The scoped unique hash index serializes
 * competing reservations, while every new generation receives a fresh object
 * path so an earlier deletion journal cannot remove its bytes.
 */
export async function uploadHashedDocument(userId: string, id: string, draft: DocumentDraft, bytes: ArrayBuffer, hash: string, matched?: VaultFile) {
  const issue = validateDocumentBytes(draft.mimeType, bytes);
  if (issue || !draft.title.trim() || !/^[0-9a-f]{64}$/.test(hash)) throw new Error(issue || 'Invalid document upload.');
  const family = draft.familyProfileId || null;
  if (family) {
    const { data, error, status } = await supabase.from('family_profiles').select('id').eq('owner_user_id', userId).eq('id', family).maybeSingle();
    diagLog('family_check', { status, found: !!data, ...(error && { error: diagError(error) }) });
    if (error || !data) throw new Error('The selected family profile is unavailable.');
  }
  let file = matched;
  let newlyReserved = false;
  if (!file) {
    const insertPath = objectPath(userId, id, draft.mimeType);
    diagLog('db_insert_start', { documentId: id, storagePath: insertPath, mimeType: draft.mimeType, byteLength: bytes.byteLength, hasFamilyProfile: !!family });
    const { data, error, status, statusText } = await supabase.from('documents').insert({
      id, owner_user_id: userId, family_profile_id: family,
      title: draft.title.trim(), document_type: draft.category?.trim() || PENDING_CATEGORY,
      storage_path: insertPath, mime_type: draft.mimeType,
      file_size_bytes: bytes.byteLength, processing_status: 'uploaded', content_sha256: hash,
    }).select(columns).single();
    diagLog('db_insert_result', { documentId: id, status, statusText, ok: !error, ...(error && { error: diagError(error) }) });
    if (!error) { file = displayFile(data as DocumentRow); newlyReserved = true; }
    else {
      // A competing insert or lost response may already own this fingerprint.
      let query = supabase.from('documents').select(columns).eq('owner_user_id', userId).eq('content_sha256', hash);
      query = family ? query.eq('family_profile_id', family) : query.is('family_profile_id', null);
      const found = await query.maybeSingle();
      diagLog('db_insert_reconcile', { documentId: id, status: found.status, found: !!found.data, ...(found.error && { error: diagError(found.error) }) });
      if (found.error) throw new UnconfirmedDocumentOperation();
      if (!found.data) {
        if (status === 0 || status >= 500) throw new UnconfirmedDocumentOperation();
        throw error;
      }
      file = displayFile(found.data as DocumentRow);
    }
  }
  if (file.owner_user_id !== userId || file.family_profile_id !== family) {
    diagLog('metadata_owner_mismatch', { ownerMatches: file.owner_user_id === userId, familyMatches: file.family_profile_id === family });
    throw new UnconfirmedDocumentOperation();
  }
  checkPath(userId, file.storage_path);
  if (!newlyReserved) {
    const exists = await bucket().exists(file.storage_path);
    diagLog('storage_exists_check', { storagePath: file.storage_path, exists: exists.data, ...(exists.error && { error: diagError(exists.error) }) });
    if (exists.data) throw new DuplicateDocumentError(file);
    if (exists.error && !('code' in exists.error && exists.error.code === 'NoSuchKey')
        && !('status' in exists.error && Number(exists.error.status) === 404)
        && !('statusCode' in exists.error && Number(exists.error.statusCode) === 404)) throw exists.error;
  }
  if (file.mime_type !== draft.mimeType || (file.file_size_bytes !== null && file.file_size_bytes !== bytes.byteLength)) {
    diagLog('metadata_file_mismatch', { expectedMime: draft.mimeType, actualMime: file.mime_type, expectedSize: bytes.byteLength, actualSize: file.file_size_bytes });
    throw new UnconfirmedDocumentOperation();
  }
  const alreadyStored = await uploadVerifiedBytes(file.storage_path, draft.mimeType, bytes);
  // A deletion may have won while the original was being transferred. Clean
  // only this generation's now-unreferenced object, never a later upload.
  let confirmed: VaultFile | null;
  try {
    confirmed = await getDocument(userId, file.id);
    diagLog('db_confirm_after_upload', { documentId: file.id, confirmed: !!confirmed });
  } catch (confirmError) {
    diagLog('db_confirm_after_upload_error', { documentId: file.id, error: diagError(confirmError) });
    throw confirmError;
  }
  if (!confirmed) {
    await removeUnreferencedObject(userId, file.storage_path);
    throw new UnconfirmedDocumentOperation();
  }
  if (alreadyStored) throw new DuplicateDocumentError(confirmed);
  return confirmed;
}

export async function editDocument(userId: string, id: string, title: string, category?: string) {
  if (!title.trim() || (category !== undefined && (!category.trim() || category.trim() === PENDING_CATEGORY))) throw new Error('Enter a title and valid category.');
  const changes = { title: title.trim(), ...(category !== undefined && { document_type: category.trim() }) };
  const { data, error } = await supabase.from('documents').update(changes)
    .eq('owner_user_id', userId).eq('id', id).select(columns).single();
  if (error) throw error;
  return displayFile(data as DocumentRow);
}
export async function signedDocumentUrl(userId: string, id: string, download = false) {
  const file = await getDocument(userId, id);
  if (!file) throw new Error('Document unavailable.');
  checkPath(userId, file.storage_path);
  const { data, error } = await bucket().createSignedUrl(file.storage_path, PREVIEW_SECONDS, download ? { download: documentDownloadName(file) } : undefined);
  if (error || !data?.signedUrl) throw new Error('The file is unavailable or could not be opened.');
  return data.signedUrl;
}
export async function deleteDocumentRow(userId: string, id: string, path: string) {
  checkPath(userId, path);
  const file = await getDocument(userId, id);
  if (!file) return;
  if (file.storage_path !== path) throw new Error('The document changed. Refresh before deleting.');
  if (file.processing_status === 'processing') throw new Error('Wait for processing to finish before deleting this document.');
  const { data, error, status } = await supabase.from('documents').delete().eq('owner_user_id', userId).eq('id', id)
    .eq('storage_path', path).neq('processing_status', 'processing').select('id');
  if (error) {
    if (status === 0 || status >= 500) throw new UnconfirmedDocumentOperation();
    throw error;
  }
  if (!data.length && await getDocument(userId, id)) throw new Error('Document could not be deleted. Refresh and retry.');
}
// Never remove a file referenced by metadata, including duplicated paths and ambiguous commits.
export async function removeUnreferencedObject(userId: string, path: string, documentId?: string) {
  checkPath(userId, path);
  const { data: session } = await supabase.auth.getSession();
  if (session.session?.user.id !== userId) throw new Error('Sign in to the owning account to finish cleanup.');
  const { data, error } = await supabase.from('documents').select('id').eq('owner_user_id', userId).eq('storage_path', path).limit(1);
  if (error) throw error;
  // The extraction belongs to the document ID, even if multiple rows share
  // the same original file. Preserve it until that exact row is gone.
  if (documentId !== undefined) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(documentId)) throw new Error('Document recovery ID is invalid.');
    const deleted = await getDocument(userId, documentId);
    if (!deleted) await removeStorageObject(`${userId}/.elivo-extraction/${documentId.toLowerCase()}.json`);
  }
  if (data.length) return;
  await removeStorageObject(path);
}

async function removeStorageObject(path: string) {
  const removed = await bucket().remove([path]);
  if (removed.error) throw removed.error;
  const exists = await bucket().exists(path);
  if (exists.error && !('code' in exists.error && exists.error.code === 'NoSuchKey') && !('status' in exists.error && exists.error.status === 404)) throw exists.error;
  if (exists.data) throw new Error('Storage cleanup is incomplete. Retry later.');
}
export async function listDocumentFields(userId: string, id: string): Promise<DocumentField[]> {
  if (!await getDocument(userId, id)) throw new Error('Document unavailable.');
  const rows: DocumentField[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('document_fields').select(fieldColumns).eq('owner_user_id', userId)
      .eq('document_id', id).neq('field_name', DOCUMENT_ANALYSIS_VERSION_FIELD).neq('field_name', DOCUMENT_REVIEW_RECEIPT_FIELD).order('created_at').order('id').range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...data as DocumentField[]);
    if (data.length < pageSize) return rows;
  }
}
export async function saveDocumentField(userId: string, documentId: string, fieldId: string, value: string, status: ReviewStatus) {
  const normalized = value.trim();
  if (status === 'verified' && !normalized) throw new Error('Enter a value before verifying.');
  const { data, error } = await supabase.from('document_fields').update({ normalized_value: normalized || null, review_status: status })
    .eq('owner_user_id', userId).eq('document_id', documentId).eq('id', fieldId)
    .neq('field_name', DOCUMENT_ANALYSIS_VERSION_FIELD).neq('field_name', DOCUMENT_REVIEW_RECEIPT_FIELD).select(fieldColumns).single();
  if (error) throw error;
  return data as DocumentField;
}

export async function listCityFields(userId: string): Promise<DocumentField[]> {
  const { data, error } = await supabase.from('document_fields').select(fieldColumns).eq('owner_user_id', userId)
    .eq('field_name', 'city').in('review_status', ['pending', 'verified']).order('created_at', { ascending: false });
  if (error) throw error;
  return data as DocumentField[];
}
