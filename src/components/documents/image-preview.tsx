import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { useTheme } from '@/hooks/use-theme';
import { PREVIEW_SECONDS, signedDocumentUrl } from './service';
import { DocumentStatus } from './ui';

type PreviewResult = {
  generation: number;
  url?: string;
  expiresAt?: number;
  loaded?: boolean;
  error?: string;
};

export function DocumentImagePreview({ userId, documentId, name, zoom }: {
  userId: string;
  documentId: string;
  name: string;
  zoom: boolean;
}) {
  const theme = useTheme();
  const [request, setRequest] = useState({ generation: 0, automaticRetry: false });
  const [result, setResult] = useState<PreviewResult>();
  const { generation, automaticRetry } = request;
  const preview = result?.generation === generation ? result : undefined;
  const expiresAt = preview?.error ? undefined : preview?.expiresAt;

  useEffect(() => {
    if (!userId || !documentId) return;
    let active = true;
    const requestedAt = Date.now();
    void signedDocumentUrl(userId, documentId).then(url => {
      if (active) setResult({ generation, url, expiresAt: requestedAt + PREVIEW_SECONDS * 1000 });
    }, () => {
      if (active) setResult({ generation, error: 'Couldn’t retrieve this image. The file may be unavailable.' });
    });
    return () => { active = false; };
  }, [userId, documentId, generation, setResult]);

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
  }, [expiresAt, generation, setRequest]));

  function retry(automatic: boolean) {
    setRequest(current => current.generation === generation ? { generation: generation + 1, automaticRetry: automatic } : current);
  }

  function handleImageError() {
    // A failed image request can be caused by an expired signed URL. Renew it
    // once before showing Retry, and allow a new renewal after a successful load.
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
        style={StyleSheet.absoluteFill}
        accessibilityLabel={name}
        onLoad={() => setResult(current => current?.generation === generation && !current.error ? { ...current, loaded: true } : current)}
        onError={handleImageError}
      />}
      {!preview?.error && !preview?.loaded && <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
        <ActivityIndicator color={theme.accent} accessibilityLabel="Loading document preview" />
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
