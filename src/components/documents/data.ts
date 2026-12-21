export const filters = ['All', 'Personal', 'Finance', 'Health', 'Insurance', 'Education', 'Other'] as const;
export type Filter = (typeof filters)[number];
export const categories = ['Insurance', 'Education', 'Personal', 'Finance', 'Health', 'Other'] as const;
export type Category = (typeof categories)[number];
export const sorts = ['Newest first', 'Oldest first', 'Title A–Z', 'Largest first'] as const;
export type Sort = (typeof sorts)[number];
export const mimeExtensions = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png',
  'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif',
} as const;
export type SupportedMime = keyof typeof mimeExtensions;
// Match the health backend's default upload limit and bound memory use on mobile.
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const acceptedMimeTypes = Object.keys(mimeExtensions) as SupportedMime[];
export type DocumentRow = {
  id: string; owner_user_id: string; family_profile_id: string | null;
  title: string; document_type: string; storage_path: string; mime_type: string;
  file_size_bytes: number | null; processing_status: string; uploaded_at: string; updated_at: string;
};
export type VaultFile = DocumentRow & { name: string; category: string; size: string };
export type DocumentDraft = { title: string; category: string; mimeType: SupportedMime; familyProfileId?: string };
export type ReviewStatus = 'pending' | 'verified' | 'dismissed';
export type DocumentField = {
  id: string; document_id: string; field_name: string; field_value: string;
  normalized_value: string | null; confidence_score: number | null; page_number: number | null;
  review_status: string;
};
export function formatSize(bytes?: number | null) {
  if (bytes == null) return 'Size unavailable';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}
export function displayFile(row: DocumentRow): VaultFile {
  return { ...row, name: row.title, category: row.document_type, size: formatSize(row.file_size_bytes) };
}
export function documentDownloadName(file: VaultFile) {
  const extension = mimeExtensions[file.mime_type as SupportedMime] ?? 'file';
  const title = file.name.replace(/[<>:"/\\|?*]/g, '-').replace(/\p{Cc}/gu, '').trim().slice(0, 150).replace(/^[. ]+|[. ]+$/g, '') || 'Document';
  const suffix = title.split('.').pop()?.toLowerCase();
  return title.includes('.') && (suffix === extension || (extension === 'jpg' && suffix === 'jpeg')) ? title : `${title}.${extension}`;
}
export function groupFor(file: VaultFile): Exclude<Filter, 'All'> {
  const category = file.category.toLowerCase();
  if (file.storage_path.startsWith(`${file.owner_user_id}/health/`) || /health|medical|lab.report|prescription/.test(category)) return 'Health';
  if (['personal', 'education'].includes(category)) return 'Personal';
  if (['finance', 'insurance'].includes(category)) return 'Finance';
  return 'Other';
}
export function statusLabel(status: string) {
  return ({ uploaded: 'Uploaded', processing: 'Processing', completed: 'Processed', failed: 'Processing failed' } as Record<string, string>)[status] ?? status;
}
export function formatUploaded(date: string) {
  const value = new Date(date);
  return Number.isNaN(value.getTime()) ? 'Date unavailable' : value.toLocaleDateString();
}
export function filterFiles(files: VaultFile[], search: string, filter: Filter, sort: Sort) {
  const query = search.trim().toLowerCase();
  return files.filter(file => (filter === 'All' || groupFor(file) === filter || file.category.toLowerCase() === filter.toLowerCase()) &&
    [file.name, file.category, groupFor(file), file.mime_type, statusLabel(file.processing_status), formatUploaded(file.uploaded_at)].some(value => value.toLowerCase().includes(query)))
    .sort((a, b) => sort === 'Title A–Z' ? a.name.localeCompare(b.name) : sort === 'Largest first' ? (b.file_size_bytes ?? 0) - (a.file_size_bytes ?? 0) : sort === 'Oldest first' ? a.uploaded_at.localeCompare(b.uploaded_at) : b.uploaded_at.localeCompare(a.uploaded_at));
}
export function supportedMime(name: string, type?: string | null): SupportedMime | undefined {
  const reported = type?.split(';')[0].trim().toLowerCase();
  const extension = name.split('.').pop()?.toLowerCase();
  // Document providers may report a PDF as a download or generic binary. The
  // actual PDF header is checked by validateDocumentBytes before upload.
  if (extension === 'pdf' || reported === 'application/x-pdf' || reported === 'application/acrobat' || reported === 'text/pdf') return 'application/pdf';
  if (reported && acceptedMimeTypes.includes(reported as SupportedMime)) return reported as SupportedMime;
  if (reported && reported !== 'application/octet-stream' && reported !== 'binary/octet-stream' && reported !== 'image/jpg') return undefined;
  return extension === 'jpeg' || reported === 'image/jpg' ? 'image/jpeg' : acceptedMimeTypes.find(mime => mimeExtensions[mime] === extension);
}
export function validateFile(mime: SupportedMime | undefined, size: number) {
  if (!mime || !acceptedMimeTypes.includes(mime)) return 'Choose a PDF or supported image (JPEG, PNG, WebP, GIF, HEIC or HEIF).';
  if (!Number.isFinite(size) || size <= 0) return 'The selected file is empty or unavailable.';
  if (size > MAX_FILE_BYTES) return 'Choose a file no larger than 10 MB.';
}

export function validateDocumentBytes(mime: SupportedMime, buffer: ArrayBuffer) {
  const sizeIssue = validateFile(mime, buffer.byteLength);
  if (sizeIssue) return sizeIssue;
  const bytes = new Uint8Array(buffer);
  const text = String.fromCharCode(...bytes.slice(0, 1024));
  const valid = mime === 'application/pdf' ? text.includes('%PDF-')
    : mime === 'image/jpeg' ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    : mime === 'image/png' ? bytes[0] === 137 && text.slice(1, 4) === 'PNG' && bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10
    : mime === 'image/gif' ? text.startsWith('GIF87a') || text.startsWith('GIF89a')
    : mime === 'image/webp' ? text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP'
    : text.slice(4, 8) === 'ftyp' && /heic|heix|hevc|hevx|mif1|msf1/.test(text.slice(8, 64));
  if (!valid) return 'The file content does not match the selected PDF or image type.';
}
