import { File, Paths } from 'expo-file-system';
import { Image, Platform } from 'react-native';

export type CachedPdfEntry = {
  encoded: string;
  size: number;
  byteEstimate: number;
};

const MAX_CACHE_ENTRIES = 5;
const MAX_CACHE_BYTES = 24 * 1024 * 1024;
const VIEWER_HTML_FILE = 'elivo-pdf-viewer-pdfjs-6.5.438-v1.html';

const entries = new Map<string, CachedPdfEntry>();
let totalCachedBytes = 0;
let viewerHtmlPromise: Promise<string> | undefined;

export function pdfCacheKey(userId: string, file: {
  id: string;
  storage_path: string;
  updated_at?: string | null;
  file_size_bytes?: number | null;
}) {
  return [userId, file.id, file.storage_path, file.updated_at ?? '', file.file_size_bytes ?? ''].join('\n');
}

export function getCachedPdf(key: string): CachedPdfEntry | undefined {
  const entry = entries.get(key);
  if (!entry) return undefined;
  // Refresh LRU order.
  entries.delete(key);
  entries.set(key, entry);
  return entry;
}

export function setCachedPdf(key: string, encoded: string, size: number) {
  if (!key || !encoded || size <= 0) return;
  const byteEstimate = encoded.length * 2;
  if (byteEstimate > MAX_CACHE_BYTES) return;
  const previous = entries.get(key);
  if (previous) {
    totalCachedBytes -= previous.byteEstimate;
    entries.delete(key);
  }
  while (entries.size >= MAX_CACHE_ENTRIES || totalCachedBytes + byteEstimate > MAX_CACHE_BYTES) {
    const oldestKey = entries.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = entries.get(oldestKey);
    if (oldest) totalCachedBytes -= oldest.byteEstimate;
    entries.delete(oldestKey);
  }
  entries.set(key, { encoded, size, byteEstimate });
  totalCachedBytes += byteEstimate;
}

export function evictPdfCache(userId?: string, fileId?: string) {
  if (!userId) {
    entries.clear();
    totalCachedBytes = 0;
    return;
  }
  const prefix = fileId ? `${userId}\n${fileId}\n` : `${userId}\n`;
  for (const [key, entry] of entries) {
    if (key.startsWith(prefix)) {
      totalCachedBytes -= entry.byteEstimate;
      entries.delete(key);
    }
  }
}

export function clearPdfCache() {
  entries.clear();
  totalCachedBytes = 0;
}

export function getPdfViewerHtmlUri(): Promise<string> {
  if (Platform.OS === 'web') return Promise.reject(new Error('Viewer HTML is native-only.'));
  if (viewerHtmlPromise) return viewerHtmlPromise;
  const pending = (async () => {
    const target = new File(Paths.cache, VIEWER_HTML_FILE);
    if (target.exists && target.size > 0) return target.uri;
    const source = Image.resolveAssetSource(require('@/assets/pdf-viewer.html'));
    const uri = source?.uri;
    if (!uri) throw new Error('PDF viewer asset unavailable.');
    if (uri.startsWith('file://')) return uri;
    const temp = new File(Paths.cache, `${VIEWER_HTML_FILE}.tmp`);
    try {
      if (temp.exists) temp.delete();
      await File.downloadFileAsync(uri, temp);
      if (!temp.exists || temp.size <= 0) throw new Error('PDF viewer asset download incomplete.');
      if (target.exists) target.delete();
      temp.move(target);
      return target.uri;
    } catch (error) {
      if (temp.exists) temp.delete();
      throw error;
    }
  })();
  viewerHtmlPromise = pending.catch(error => {
    viewerHtmlPromise = undefined;
    throw error;
  });
  return viewerHtmlPromise;
}
