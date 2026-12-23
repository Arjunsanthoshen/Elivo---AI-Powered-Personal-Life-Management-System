import { router, useLocalSearchParams } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Button } from '@/components/button';
import { UNCATEGORISED, formatSize } from '@/components/documents/data';
import { pickFile, readPickedFile, recoverImage, type PickedFile, type Source } from '@/components/documents/device-files';
import { DocumentScreen, FileRow, Icon, icons, styles } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { uploadErrorMessage } from '@/components/documents/service';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

const choices = [
  { key: 'scan', label: 'Take photo', icon: 'scan' },
  { key: 'gallery', label: 'Gallery', icon: 'file' },
  { key: 'choose', label: 'Choose file', icon: 'choose' },
] as const;

export default function Upload() {
  const params = useLocalSearchParams<{ familyProfileId?: string }>();
  const [file, setFile] = useState<PickedFile>();
  const [source, setSource] = useState<Source>();
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string>();
  const lock = useRef(false);
  const uploadId = useRef<string | undefined>(undefined);
  const { upload, busy } = useVault();
  const theme = useTheme();
  const card = useCardStyle();

  useEffect(() => {
    let active = true;
    void recoverImage().then(
      value => {
        if (active && value) {
          uploadId.current = randomUUID();
          setFile(value);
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
    setError(undefined);
    try {
      const picked = await pickFile(key);
      if (picked) {
        uploadId.current = randomUUID();
        setFile(picked);
        setSource(key);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t select a file. Try again.');
    } finally {
      lock.current = false;
      setPicking(false);
    }
  }

  async function submit() {
    if (!file || lock.current || busy) return;
    lock.current = true;
    setUploading(true);
    setError(undefined);
    try {
      let bytes: ArrayBuffer;
      try { bytes = await readPickedFile(file); }
      catch (err) {
        setError(err instanceof Error ? err.message : 'Couldn’t read the selected file. Choose it again.');
        return;
      }
      const initialTitle = file.name.trim().slice(0, 200) || 'Document';
      const uploaded = await upload({ title: initialTitle, mimeType: file.mimeType, familyProfileId: params.familyProfileId }, bytes, uploadId.current);
      router.replace({ pathname: '/documents/review', params: { id: uploaded.id } });
    } catch (err) {
      setError(uploadErrorMessage(err));
    } finally {
      lock.current = false;
      setUploading(false);
    }
  }

  const disabled = picking || uploading || busy;
  return (
    <DocumentScreen
      hero="upload"
      footer={
        <Button
          label={uploading ? 'Uploading…' : 'Upload'}
          icon={icons.cloud}
          tintIcon
          disabled={disabled || !file}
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
        Use Choose file for PDFs. PDF or supported image, up to 10 MB. Stored privately in your account.
      </ThemedText>
      <View style={{ gap: 8 }}>
        <ThemedText style={styles.label}>Selected File</ThemedText>
        {file ? (
          <FileRow
            file={{ name: file.name, size: formatSize(file.size), category: UNCATEGORISED, mime_type: file.mimeType }}
            onRemove={disabled ? undefined : () => { uploadId.current = undefined; setFile(undefined); setSource(undefined); }}
          />
        ) : (
          <View style={[card, { padding: 16, alignItems: 'center' }]}>
            <ThemedText type="small" themeColor="textSecondary">Choose a file or take a photo to continue.</ThemedText>
          </View>
        )}
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        Title and category are suggested automatically after analysis. You can edit both on the review screen.
      </ThemedText>
      {!!params.familyProfileId && (
        <ThemedText type="small" themeColor="textSecondary">
          This report will be linked to the selected family profile.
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
      {!!error && <ThemedText accessibilityRole="alert" themeColor="error">{error}</ThemedText>}
    </DocumentScreen>
  );
}
