import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, View } from 'react-native';
import type { File } from 'expo-file-system';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import type { VaultFile } from './data';
import { downloadLocalDocument } from './device-files';
import { PREVIEW_SECONDS, signedDocumentUrl } from './service';
import { DocumentStatus } from './ui';

type PreviewResult = {
  generation: number;
  url?: string;
  expiresAt?: number;
  loaded?: boolean;
  percent?: number;
  error?: string;
};

export function DocumentImagePreview({ userId, file, zoom }: {
  userId: string;
  file: VaultFile;
  zoom: boolean;
}) {
  const theme = useTheme();
  const [request, setRequest] = useState({ generation: 0, automaticRetry: false });
  const [result, setResult] = useState<PreviewResult>();
  const { generation, automaticRetry } = request;
  const timeoutRef = useRef<{ generation: number; timer: ReturnType<typeof setTimeout> } | undefined>(undefined);
  const preview = result?.generation === generation ? result : undefined;
  const expiresAt = preview?.error ? undefined : preview?.expiresAt;
  const { id: documentId, file_size_bytes, mime_type } = file;

  useEffect(() => {
    if (!userId || !documentId) return;
    let active = true;
    let local: File | undefined;
    const controller = new AbortController();
    const requestedAt = Date.now();
    const timeout = setTimeout(() => {
      if (!active) return;
      active = false;
      controller.abort();
      if (local?.exists) local.delete();
      setResult({ generation, error: 'Image loading timed out. Check your connection and retry.' });
    }, 45_000);
    timeoutRef.current = { generation, timer: timeout };
    async function load() {
      try {
        let url = await signedDocumentUrl(userId, documentId);
        if (!active) return;
        if (Platform.OS !== 'web') {
          local = await downloadLocalDocument({ file_size_bytes, mime_type }, url, controller.signal, progress => {
            const total = progress.totalBytes > 0 ? progress.totalBytes : file_size_bytes;
            if (active && total) {
              const percent = Math.min(99, Math.floor(100 * progress.bytesWritten / total));
              setResult(current => ({ ...current, generation, percent: Math.max(current?.generation === generation ? current.percent ?? 0 : 0, percent) }));
            }
          });
          if (!active) { if (local.exists) local.delete(); return; }
          url = local.uri;
        }
        setResult({ generation, url, expiresAt: requestedAt + PREVIEW_SECONDS * 1000 });
      } catch {
        if (active) { clearTimeout(timeout); setResult({ generation, error: 'Couldn’t retrieve this image. The file may be unavailable.' }); }
      }
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
      if (local?.exists) local.delete();
    };
  }, [userId, documentId, file_size_bytes, mime_type, generation]);

  useFocusEffect(useCallback(() => {
    if (expiresAt === undefined) return;
    const renewIfExpired = () => {
      if (Date.now() >= expiresAt) {
        setRequest(current => current.generation === generation ? { generation: generation + 1, automaticRetry: false } : current);
      }
    };
    renewIfExpired();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') renewIfExpired();
    });
    return () => subscription.remove();
  }, [expiresAt, generation]));

  function retry(automatic: boolean) {
    setRequest(current => current.generation === generation ? { generation: generation + 1, automaticRetry: automatic } : current);
  }

  function clearCurrentTimeout() {
    if (timeoutRef.current?.generation === generation) clearTimeout(timeoutRef.current.timer);
  }
  function handleImageError() {
    clearCurrentTimeout();
    if (!automaticRetry || preview?.loaded) retry(true);
    else setResult(current => current?.generation === generation ? { generation, error: 'The image could not be loaded. Try again.' } : current);
  }

  return (
    <View style={styles.imageArea}>
      {!!preview?.url && !preview.error && <Image
        key={generation}
        source={{ uri: preview.url }}
        contentFit={zoom ? 'cover' : 'contain'}
        cachePolicy="none"
        allowDownscaling
        style={StyleSheet.absoluteFill}
        accessibilityLabel={file.name}
        onLoad={() => { clearCurrentTimeout(); setResult(current => current?.generation === generation && !current.error ? { ...current, loaded: true } : current); }}
        onError={handleImageError}
      />}
      {!preview?.error && !preview?.loaded && <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
        <ActivityIndicator color={theme.accent} accessibilityLabel="Loading document preview" />
        {preview?.percent !== undefined && <ThemedText type="small" themeColor="textSecondary">{preview.percent}%</ThemedText>}
      </View>}
      {preview?.error && <View style={[styles.center, { flex: 1, padding: 16 }]}>
        <DocumentStatus error={preview.error} retry={() => retry(false)} />
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  imageArea: { flex: 1, minHeight: 208 },
  center: { alignItems: 'center', justifyContent: 'center' },
});
