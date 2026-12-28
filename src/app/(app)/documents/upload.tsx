import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Button } from '@/components/button';
import { UNCATEGORISED, formatSize } from '@/components/documents/data';
import { pickFiles, readPickedFile, recoverImage, type PickedFile, type Source } from '@/components/documents/device-files';
import { DocumentScreen, FileRow, Icon, icons, styles } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { DuplicateDocumentError, uploadErrorMessage } from '@/components/documents/service';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

const choices = [
  { key: 'scan', label: 'Take photo', icon: 'scan' },
  { key: 'gallery', label: 'Gallery', icon: 'file' },
  { key: 'choose', label: 'Choose files', icon: 'choose' },
] as const;

export default function Upload() {
  const params = useLocalSearchParams<{ familyProfileId?: string }>();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [source, setSource] = useState<Source>();
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string>();
  const [duplicateId, setDuplicateId] = useState<string>();
  const lock = useRef(false);
  const { upload, enqueueBatch, busy } = useVault();
  const theme = useTheme();
  const card = useCardStyle();

  useEffect(() => {
    let active = true;
    void recoverImage().then(
      value => {
        if (active && value) {
          setFiles([value]);
          setSource('gallery');
        }
      },
      () => { if (active) setError('Couldn’t recover the selected picture. Choose it again.'); },
    );
    return () => { active = false; };
  }, []);

  async function choose(key: Source) {
    if (lock.current || busy) return;
    lock.current = true;
    setPicking(true);
    setError(undefined); setDuplicateId(undefined);
    try {
      const result = await pickFiles(key, true);
      if (result.files.length) {
        setFiles(current => {
          const seen = new Set(current.map(item => item.uri));
          const additions = result.files.filter(item => {
            const signature = item.uri;
            if (seen.has(signature)) return false;
            seen.add(signature);
            return true;
          });
          const next = [...current, ...additions];
          return next;
        });
        setSource(key);
      }
      if (result.errors.length) {
        setError(result.errors.join('\n'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t select files. Try again.');
    } finally {
      lock.current = false;
      setPicking(false);
    }
  }

  async function submit() {
    if (!files.length || lock.current || busy) return;
    // Multiple documents: upload sequentially via VaultProvider's in-app queue
    // and return straight to the Vault instead of forcing consecutive reviews.
    if (files.length > 1) {
      enqueueBatch(files, params.familyProfileId);
      router.dismissTo('/documents');
      return;
    }
    const file = files[0];
    lock.current = true;
    setUploading(true);
    setError(undefined); setDuplicateId(undefined);
    try {
      let bytes: ArrayBuffer;
      try { bytes = await readPickedFile(file); }
      catch (err) {
        setError(err instanceof Error ? err.message : 'Couldn’t read the selected file. Choose it again.');
        return;
      }
      const initialTitle = file.name.trim().slice(0, 200) || 'Document';
      if (typeof __DEV__ !== 'undefined' && __DEV__) {
        console.log('[upload-diag] upload_start', { mimeType: file.mimeType, byteLength: bytes.byteLength, hasFamilyProfile: !!params.familyProfileId });
      }
      const uploaded = await upload({ title: initialTitle, mimeType: file.mimeType, familyProfileId: params.familyProfileId }, bytes);
      if (typeof __DEV__ !== 'undefined' && __DEV__) {
        console.log('[upload-diag] upload_complete', { documentId: uploaded.id });
      }
      router.replace({ pathname: '/documents/review', params: { id: uploaded.id, autoSkip: '1' } });
    } catch (err) {
      if (typeof __DEV__ !== 'undefined' && __DEV__) {
        const record = err && typeof err === 'object' ? (err as Record<string, unknown>) : {};
        console.warn('[upload-diag] upload_failed', {
          name: err instanceof Error ? err.name : typeof err,
          message: err instanceof Error ? err.message : String(err),
          code: record.code,
          status: record.status,
          statusCode: record.statusCode,
          displayMessage: err instanceof DuplicateDocumentError ? 'duplicate' : uploadErrorMessage(err),
        });
      }
      if (err instanceof DuplicateDocumentError) setDuplicateId(err.file.id);
      else setError(uploadErrorMessage(err));
    } finally {
      lock.current = false;
      setUploading(false);
    }
  }

  function removeAt(index: number) {
    setFiles(current => {
      const next = current.filter((_, idx) => idx !== index);
      if (!next.length) {
        setSource(undefined);
      }
      return next;
    });
  }

  const disabled = picking || uploading || busy;
  const uploadLabel = uploading
    ? 'Uploading…'
    : files.length > 1
      ? `Upload ${files.length} Documents`
      : 'Upload';

  return (
    <DocumentScreen
      hero="upload"
      footer={
        <Button
          label={uploadLabel}
          icon={icons.cloud}
          tintIcon
          disabled={disabled || !files.length}
          onPress={() => void submit()}
        />
      }>
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        {choices.map(choice => (
          <Pressable
            key={choice.key}
            accessibilityRole="button"
            accessibilityState={{ disabled, selected: source === choice.key }}
            disabled={disabled}
            onPress={() => void choose(choice.key)}
            style={[
              card,
              styles.center,
              { flex: 1, minHeight: 112, gap: 8, padding: 8 },
              source === choice.key && { borderColor: theme.accent, backgroundColor: theme.tile },
            ]}>
            <Icon name={choice.icon} size={32} color="accent" />
            <ThemedText style={[styles.label, { textAlign: 'center' }]}>{choice.label}</ThemedText>
          </Pressable>
        ))}
      </View>
      <ThemedText themeColor="textSecondary" style={Typography.caption}>
        Select one or more PDFs or supported images (up to 10 MB each). Files are stored privately in your account.
      </ThemedText>
      <View style={{ gap: 8 }}>
        <ThemedText style={styles.label}>
          {files.length > 1 ? `Selected Files (${files.length})` : 'Selected File'}
        </ThemedText>
        {files.length > 0 ? (
          <View style={{ gap: Spacing.two }}>
            {files.map((file, index) => (
              <FileRow
                key={`${file.uri}-${index}`}
                file={{ name: file.name, size: formatSize(file.size), category: UNCATEGORISED, mime_type: file.mimeType }}
                onRemove={disabled ? undefined : () => removeAt(index)}
              />
            ))}
          </View>
        ) : (
          <View style={[card, { padding: 16, alignItems: 'center' }]}>
            <ThemedText type="small" themeColor="textSecondary">Choose files or take a photo to continue.</ThemedText>
          </View>
        )}
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {files.length > 1
          ? 'Files upload and analyse sequentially while Elivo stays open. Track progress and retries in the Vault.'
          : 'Title and category are suggested automatically after analysis. You can edit both on the review screen.'}
      </ThemedText>
      {!!params.familyProfileId && (
        <ThemedText type="small" themeColor="textSecondary">
          Selected files will be linked to the chosen family profile.
        </ThemedText>
      )}
      {uploading && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ActivityIndicator color={theme.accent} />
          <ThemedText accessibilityLiveRegion="polite" themeColor="accent" style={{ flex: 1 }}>
            Uploading file…
          </ThemedText>
        </View>
      )}
      {duplicateId && <View style={[card, { padding: 12, gap: 8 }]}><ThemedText>This document is already in your Vault.</ThemedText><Button label="Open Existing Document" variant="outline" onPress={() => router.replace({ pathname: '/documents/viewer', params: { id: duplicateId } })} /></View>}
      {!!error && <ThemedText accessibilityRole="alert" themeColor="error">{error}</ThemedText>}
    </DocumentScreen>
  );
}
