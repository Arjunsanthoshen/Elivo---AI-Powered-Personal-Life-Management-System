import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Directory, File, Paths } from 'expo-file-system';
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
  if (source === 'choose') {
    const result = await DocumentPicker.getDocumentAsync({ type: [...acceptedMimeTypes, 'application/x-pdf', 'application/acrobat', 'text/pdf', 'application/octet-stream', 'binary/octet-stream'], copyToCacheDirectory: Platform.OS !== 'android', multiple: false, base64: false });
    if (!result.canceled) return Platform.OS === 'android' ? importAndroidDocument(result.assets[0]) : selected(result.assets[0]);
    return;
  }
  if (source === 'scan' && Platform.OS !== 'web') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('Camera permission is required to take a photo.');
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: false };
  const result = source === 'scan' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (!result.canceled) return selectedImage(result.assets[0]);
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
function extension(file: VaultFile) { return mimeExtensions[file.mime_type as SupportedMime] ?? 'file'; }
async function withLocalFile<T>(file: VaultFile, url: string, action: (local: File) => Promise<T>): Promise<T> {
  const local = new File(Paths.cache, `elivo-${randomUUID()}.${extension(file)}`);
  try {
    await File.downloadFileAsync(url, local);
    return await action(local);
  } finally { if (local.exists) local.delete(); }
}
export async function downloadDocumentFile(file: VaultFile, url: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    await Linking.openURL(url);
    return true;
  }
  return withLocalFile(file, url, async local => {
    const name = documentDownloadName(file);
    const mimeType = file.mime_type || 'application/octet-stream';
    let destination: File;
    if (Platform.OS === 'android') {
      // The system Save As picker grants access to a new file in the user's chosen location.
      const result = await IntentLauncher.startActivityAsync('android.intent.action.CREATE_DOCUMENT', {
        category: 'android.intent.category.OPENABLE',
        type: mimeType,
        extra: { 'android.intent.extra.TITLE': name },
        flags: 3,
      });
      if (result.resultCode === IntentLauncher.ResultCode.Canceled) return false;
      if (result.resultCode !== IntentLauncher.ResultCode.Success || !result.data) throw new Error('No save location selected.');
      destination = new File(result.data);
    } else {
      let directory: Directory;
      try { directory = await Directory.pickDirectoryAsync(); }
      catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 'ERR_FILE_PICKING_CANCELLED') return false;
        throw error;
      }
      const existing = new Set(directory.list().map(entry => entry.name.toLowerCase()));
      const dot = name.lastIndexOf('.');
      let availableName = name;
      for (let index = 2; existing.has(availableName.toLowerCase()); index++) {
        availableName = `${name.slice(0, dot)} (${index})${name.slice(dot)}`;
      }
      destination = directory.createFile(availableName, mimeType);
    }
    try {
      await destination.write(await local.bytes());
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
