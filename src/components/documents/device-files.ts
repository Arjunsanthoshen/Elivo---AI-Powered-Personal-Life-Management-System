import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Directory, File, FileMode, Paths, type DownloadProgress } from 'expo-file-system';
import { copyAsync } from 'expo-file-system/legacy';
import { randomUUID } from 'expo-crypto';
import * as Sharing from 'expo-sharing';
import * as IntentLauncher from 'expo-intent-launcher';
import * as WebBrowser from 'expo-web-browser';
import { Linking, Platform } from 'react-native';
import { acceptedMimeTypes, documentDownloadName, mimeExtensions, supportedMime, validateDocumentBytes, validateFile, type SupportedMime, type VaultFile } from './data';

export type PickedFile = { name: string; uri: string; size: number; mimeType: SupportedMime; webFile?: Blob; contents?: ArrayBuffer };
export type Source = 'scan' | 'gallery' | 'choose';
function errorReference(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(error.code)) return ` (${error.code})`;
  return '';
}
async function selected(asset: { uri: string; name?: string; mimeType?: string | null; size?: number; file?: Blob }): Promise<PickedFile> {
  const name = asset.name || asset.uri.split('/').pop()?.split('?')[0] || 'Document';
  const mime = supportedMime(name, asset.mimeType);
  // The picker copies native documents to cache. Use the size of that copy:
  // cloud and downloads providers can return stale or zero size metadata.
  const reportedSize = asset.file?.size ?? asset.size;
  let cachedSize: number | undefined;
  if (Platform.OS !== 'web') {
    try { cachedSize = new File(asset.uri).size; }
    catch { /* Some providers cannot stat a URI before it is read. */ }
  }
  const size = cachedSize && cachedSize > 0 ? cachedSize : reportedSize ?? (Platform.OS === 'web' ? (await (await fetch(asset.uri)).blob()).size : 0);
  const error = validateFile(mime, size);
  if (error || !mime) throw new Error(error);
  return { name, uri: asset.uri, size, mimeType: mime, webFile: asset.file };
}
export async function pickFile(source: Source): Promise<PickedFile | undefined> {
  const result = await pickFiles(source, false);
  if (result.files.length) return result.files[0];
  if (result.errors.length) throw new Error(result.errors[0]);
  return undefined;
}

export async function pickFiles(source: Source, multiple = true): Promise<{ files: PickedFile[]; errors: string[] }> {
  const files: PickedFile[] = [];
  const errors: string[] = [];
  if (source === 'choose') {
    const result = await DocumentPicker.getDocumentAsync({
      type: [...acceptedMimeTypes, 'application/x-pdf', 'application/acrobat', 'text/pdf', 'application/octet-stream', 'binary/octet-stream'],
      copyToCacheDirectory: Platform.OS !== 'android',
      multiple,
      base64: false,
    });
    if (result.canceled) return { files, errors };
    for (const asset of result.assets) {
      try {
        files.push(Platform.OS === 'android' ? await importAndroidDocument(asset) : await selected(asset));
      } catch (err) {
        errors.push(`${asset.name || 'File'}: ${err instanceof Error ? err.message : 'Unsupported file.'}`);
      }
    }
    return { files, errors };
  }
  if (source === 'scan' && Platform.OS !== 'web') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('Camera permission is required to take a photo.');
  }
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 1,
    allowsEditing: false,
    ...(source === 'gallery' && multiple && { allowsMultipleSelection: true }),
  };
  const result = source === 'scan' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled) return { files, errors };
  for (const asset of result.assets) {
    try {
      files.push(await selectedImage(asset));
    } catch (err) {
      errors.push(`${asset.fileName || 'Image'}: ${err instanceof Error ? err.message : 'Unsupported image.'}`);
    }
  }
  return { files, errors };
}
async function importAndroidDocument(asset: DocumentPicker.DocumentPickerAsset): Promise<PickedFile> {
  const mimeType = supportedMime(asset.name, asset.mimeType);
  // Providers can omit the size or report zero. Validate the actual copy below.
  const issue = validateFile(mimeType, asset.size || 1);
  if (issue || !mimeType) throw new Error(issue);
  // Android's document picker may copy into Expo Go's shared cache, which the
  // scoped FileSystem cannot read. Copy the granted URI into our own cache.
  const local = new File(Paths.cache, `elivo-import-${randomUUID()}.${mimeExtensions[mimeType]}`);
  try {
    try {
      await copyAsync({ from: asset.uri, to: local.uri });
    } catch {
      try { await new File(asset.uri).copy(local, { overwrite: true }); }
      catch (error) { throw new Error(`Android couldn’t copy the selected file into Elivo${errorReference(error)}. Choose it again from Files.`); }
    }
    const picked = await selected({ ...asset, uri: local.uri, size: local.size });
    // Read while the picker grant is available. Retain the validated bytes for
    // upload and retries, even if the temporary copy or provider becomes unavailable.
    const contents = await readPickedFile(picked);
    return { ...picked, uri: asset.uri, size: contents.byteLength, contents };
  } finally {
    if (local.exists) local.delete();
  }
}
function selectedImage(asset: ImagePicker.ImagePickerAsset) {
  return selected({ uri: asset.uri, name: asset.fileName ?? undefined, mimeType: asset.mimeType, size: asset.fileSize, file: asset.file });
}
export async function recoverImage(): Promise<PickedFile | undefined> {
  if (Platform.OS !== 'android') return;
  const result = await ImagePicker.getPendingResultAsync();
  if (result && 'canceled' in result && !result.canceled) return selectedImage(result.assets[0]);
}
export async function readPickedFile(file: PickedFile) {
  let bytes: ArrayBuffer;
  try {
    if (file.contents) {
      bytes = file.contents;
    } else if (Platform.OS === 'web') {
      bytes = await (file.webFile ?? await (await fetch(file.uri)).blob()).arrayBuffer();
    } else {
      const contents = await new File(file.uri).bytes();
      bytes = contents.byteOffset === 0 && contents.byteLength === contents.buffer.byteLength
        ? contents.buffer
        : contents.buffer.slice(contents.byteOffset, contents.byteOffset + contents.byteLength);
    }
  } catch (error) {
    throw new Error(`Couldn’t read the selected file${errorReference(error)}. Choose it again from Files or Gallery.`);
  }
  const issue = validateDocumentBytes(file.mimeType, bytes);
  if (issue) throw new Error(issue);
  return bytes;
}
type DocumentContent = Pick<VaultFile, 'mime_type' | 'file_size_bytes'>;
function extension(file: DocumentContent) { return mimeExtensions[file.mime_type as SupportedMime] ?? 'file'; }
export function verifyDownloadSize(file: DocumentContent, size: number) {
  if (!Number.isFinite(size) || size <= 0 || (file.file_size_bytes && size !== file.file_size_bytes)) {
    throw new Error('The downloaded document is empty or incomplete.');
  }
}

export async function downloadLocalDocument(file: DocumentContent, url: string, signal?: AbortSignal, onProgress?: (progress: DownloadProgress) => void): Promise<File> {
  const local = new File(Paths.cache, `elivo-${randomUUID()}.${extension(file)}`);
  try {
    await File.downloadFileAsync(url, local, { signal, onProgress });
    verifyDownloadSize(file, local.size);
    return local;
  } catch (error) {
    if (local.exists) local.delete();
    throw error;
  }
}

async function withLocalFile<T>(file: VaultFile, url: string, action: (local: File) => Promise<T>): Promise<T> {
  const local = await downloadLocalDocument(file, url);
  try { return await action(local); }
  finally { if (local.exists) local.delete(); }
}

export async function downloadDocumentFile(file: VaultFile, url: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error('The document could not be downloaded.');
    const blob = await response.blob();
    verifyDownloadSize(file, blob.size);
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = documentDownloadName(file);
    document.body.appendChild(link);
    try { link.click(); }
    finally {
      link.remove();
      // Give browsers time to start reading the Blob before releasing it.
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }
    return true;
  }
  return withLocalFile(file, url, async local => {
    const name = documentDownloadName(file);
    const mimeType = file.mime_type || 'application/octet-stream';
    // The Android intent launcher serializes its result as an Intent string,
    // which may redact the content URI. FileSystem's picker returns the actual
    // directory with the provider's read/write grant on both platforms.
    let directory: Directory;
    try { directory = await Directory.pickDirectoryAsync(); }
    catch (error) {
      if (error && typeof error === 'object' && 'code' in error && ['ERR_FILE_PICKING_CANCELLED', 'ERR_PICKER_CANCELLED'].includes(String(error.code))) return false;
      throw error;
    }
    const existing = new Set(directory.list().map(entry => entry.name.toLowerCase()));
    const dot = name.lastIndexOf('.');
    let availableName = name;
    for (let index = 2; existing.has(availableName.toLowerCase()); index++) {
      availableName = `${name.slice(0, dot)} (${index})${name.slice(dot)}`;
    }
    const destination = directory.createFile(availableName, mimeType);
    try {
      const sourceHash = await local.digest('SHA-256');
      if (!sourceHash) throw new Error('The downloaded document is incomplete.');
      try {
        const input = local.open(FileMode.ReadOnly);
        try {
          const output = destination.open(FileMode.Truncate);
          try {
            let remaining = local.size;
            while (remaining > 0) {
              const bytes = await input.readBytes(Math.min(256 * 1024, remaining));
              if (!bytes.length || bytes.length > remaining) throw new Error('Incomplete cached document.');
              await output.writeBytes(bytes);
              remaining -= bytes.length;
            }
          } finally { output.close(); }
        } finally { input.close(); }
        if (await destination.digest('SHA-256') !== sourceHash) throw new Error('The saved document is incomplete.');
      } catch {
        // Some cloud document providers only support streams, not file handles.
        // Native base64 decoding is a fallback for the same newly created file.
        const contents = await local.base64();
        const padding = contents.endsWith('==') ? 2 : contents.endsWith('=') ? 1 : 0;
        if (!contents || contents.length / 4 * 3 - padding !== local.size) throw new Error('The downloaded document is incomplete.');
        await destination.write(contents, { encoding: 'base64' });
        if (await destination.digest('SHA-256') !== sourceHash) throw new Error('The saved document is incomplete.');
      }
    } catch (error) {
      // Only the newly created destination is eligible for cleanup.
      try { destination.delete(); } catch { /* The provider may deny deletion. */ }
      throw error;
    }
    return true;
  });
}
export async function openDocumentFile(file: VaultFile, url: string) {
  if (Platform.OS === 'android') {
    await withLocalFile(file, url, async local => {
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: local.contentUri, type: file.mime_type, flags: 1 });
    });
  } else if (Platform.OS === 'web') await Linking.openURL(url);
  else await WebBrowser.openBrowserAsync(url);
}
export async function shareDocumentFile(file: VaultFile, url: string) {
  if (Platform.OS === 'web') { await Linking.openURL(url); return; }
  if (!await Sharing.isAvailableAsync()) throw new Error('Sharing is unavailable on this device.');
  await withLocalFile(file, url, local => Sharing.shareAsync(local.uri, { mimeType: file.mime_type, dialogTitle: file.name }));
}

export type BulkShareResult = {
  shared: string[];
  failed: { id: string; name: string; reason: string }[];
  unsupported?: boolean;
};

/**
 * Share one or more private documents using the platform share sheet.
 * Each temporary local file is deleted immediately after sharing (or on error).
 * On Expo Go / expo-sharing, multiple native files are shared sequentially.
 */
export async function shareDocumentFiles(
  items: { file: VaultFile; getUrl: () => Promise<string> }[],
  onProgress?: (index: number, total: number, name: string) => void,
): Promise<BulkShareResult> {
  const result: BulkShareResult = { shared: [], failed: [] };
  if (!items.length) return result;
  if (Platform.OS === 'web') {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (items.length === 1) {
      try {
        const url = await items[0].getUrl();
        await Linking.openURL(url);
        result.shared.push(items[0].file.id);
      } catch {
        result.failed.push({ id: items[0].file.id, name: items[0].file.name, reason: 'Could not open file to share.' });
      }
      return result;
    }
    if (!nav || typeof nav.share !== 'function' || typeof nav.canShare !== 'function' || typeof globalThis.File !== 'function') {
      return { ...result, unsupported: true };
    }
    const webFiles: globalThis.File[] = [];
    const preparedIds: string[] = [];
    for (let i = 0; i < items.length; i++) {
      const { file, getUrl } = items[i];
      onProgress?.(i + 1, items.length, file.name);
      try {
        const url = await getUrl();
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) throw new Error('Download failed.');
        const blob = await response.blob();
        verifyDownloadSize(file, blob.size);
        webFiles.push(new globalThis.File([blob], documentDownloadName(file), { type: file.mime_type }));
        preparedIds.push(file.id);
      } catch {
        result.failed.push({ id: file.id, name: file.name, reason: 'Could not prepare file.' });
      }
    }
    if (!webFiles.length) return result;
    if (!nav.canShare({ files: webFiles })) {
      return { ...result, failed: [], unsupported: true };
    }
    await nav.share({ files: webFiles });
    result.shared.push(...preparedIds);
    return result;
  }

  if (!await Sharing.isAvailableAsync()) {
    return { ...result, unsupported: true };
  }
  for (let i = 0; i < items.length; i++) {
    const { file, getUrl } = items[i];
    onProgress?.(i + 1, items.length, file.name);
    try {
      const url = await getUrl();
      await withLocalFile(file, url, local => Sharing.shareAsync(local.uri, {
        mimeType: file.mime_type,
        dialogTitle: items.length > 1 ? `Share (${i + 1}/${items.length}): ${file.name}` : file.name,
      }));
      result.shared.push(file.id);
    } catch {
      result.failed.push({ id: file.id, name: file.name, reason: 'Could not share file.' });
    }
  }
  return result;
}
