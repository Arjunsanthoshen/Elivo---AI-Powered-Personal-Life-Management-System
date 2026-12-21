import { supabase } from '@/lib/supabase';
import { displayFile, documentDownloadName, mimeExtensions, validateDocumentBytes, type DocumentDraft, type DocumentField, type DocumentRow, type ReviewStatus, type VaultFile } from './data';

export const DOCUMENT_BUCKET = 'documents';
export const PREVIEW_SECONDS = 300;
export class UnconfirmedDocumentOperation extends Error {
  constructor() { super('The server did not confirm the document operation.'); }
}
export function uploadErrorMessage(error: unknown): string {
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
function checkPath(userId: string, path: string) {
  if (!path.startsWith(`${userId}/`) || path.split('/').some(part => part === '..' || part === '.')) throw new Error('Document storage path is unavailable.');
}
function bucket() { return supabase.storage.from(DOCUMENT_BUCKET); }
export async function listDocuments(userId: string): Promise<VaultFile[]> {
  const files: VaultFile[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('documents').select(columns).eq('owner_user_id', userId)
      .order('uploaded_at', { ascending: false }).order('id').range(offset, offset + pageSize - 1);
    if (error) throw error;
    files.push(...(data as DocumentRow[]).map(displayFile));
    if (data.length < pageSize) return files;
  }
}
export async function getDocument(userId: string, id: string): Promise<VaultFile | null> {
  const { data, error } = await supabase.from('documents').select(columns).eq('owner_user_id', userId).eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? displayFile(data as DocumentRow) : null;
}
export async function uploadDocument(userId: string, id: string, draft: DocumentDraft, bytes: ArrayBuffer) {
  const issue = validateDocumentBytes(draft.mimeType, bytes);
  if (issue || !draft.title.trim() || !draft.category.trim()) throw new Error(issue || 'Enter a title and category.');
  if (draft.familyProfileId) {
    const { data, error } = await supabase.from('family_profiles').select('id').eq('owner_user_id', userId).eq('id', draft.familyProfileId).maybeSingle();
    if (error || !data) throw new Error('The selected family profile is unavailable.');
  }
  const storagePath = objectPath(userId, id, draft.mimeType, draft.category);
  // Retrying the same selected upload after an ambiguous response must not create a second row.
  const previous = await getDocument(userId, id);
  if (previous) return previous;
  const { error: uploadError } = await bucket().upload(storagePath, bytes, { contentType: draft.mimeType, upsert: false, cacheControl: '0' });
  if (uploadError) {
    if (uploadError.name === 'StorageUnknownError' || ('status' in uploadError && Number(uploadError.status) >= 500)) throw new UnconfirmedDocumentOperation();
    // An earlier interrupted attempt can have uploaded the file, while its row is still unknown.
    if (('status' in uploadError && Number(uploadError.status) === 409) || ('code' in uploadError && ['Duplicate', 'ResourceAlreadyExists', 'KeyAlreadyExists'].includes(String(uploadError.code)))) throw new UnconfirmedDocumentOperation();
    throw uploadError;
  }
  const { data, error, status } = await supabase.from('documents').insert({
    id, owner_user_id: userId, family_profile_id: draft.familyProfileId || null,
    title: draft.title.trim(), document_type: draft.category.trim(), storage_path: storagePath,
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
export async function editDocument(userId: string, id: string, title: string, category: string) {
  if (!title.trim() || !category.trim()) throw new Error('Enter a title and category.');
  const { data, error } = await supabase.from('documents').update({ title: title.trim(), document_type: category.trim() })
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
export async function removeUnreferencedObject(userId: string, path: string) {
  checkPath(userId, path);
  const { data: session } = await supabase.auth.getSession();
  if (session.session?.user.id !== userId) throw new Error('Sign in to the owning account to finish cleanup.');
  const { data, error } = await supabase.from('documents').select('id').eq('owner_user_id', userId).eq('storage_path', path).limit(1);
  if (error) throw error;
  if (data.length) return;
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
      .eq('document_id', id).order('created_at').order('id').range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...data as DocumentField[]);
    if (data.length < pageSize) return rows;
  }
}
export async function saveDocumentField(userId: string, documentId: string, fieldId: string, value: string, status: ReviewStatus) {
  const normalized = value.trim();
  if (status === 'verified' && !normalized) throw new Error('Enter a value before verifying.');
  const { data, error } = await supabase.from('document_fields').update({ normalized_value: normalized || null, review_status: status })
    .eq('owner_user_id', userId).eq('document_id', documentId).eq('id', fieldId).select(fieldColumns).single();
  if (error) throw error;
  return data as DocumentField;
}

export async function listCityFields(userId: string): Promise<DocumentField[]> {
  const { data, error } = await supabase.from('document_fields').select(fieldColumns).eq('owner_user_id', userId)
    .eq('field_name', 'city').in('review_status', ['pending', 'verified']).order('created_at', { ascending: false });
  if (error) throw error;
  return data as DocumentField[];
}
