import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import type { VaultFile } from './data';
import { downloadLocalDocument, verifyDownloadSize } from './device-files';
import { evictPdfCache, getCachedPdf, pdfCacheKey, setCachedPdf } from './pdf-cache';
import PdfCanvas from './pdf-canvas';
import { signedDocumentUrl } from './service';
import { DocumentStatus } from './ui';

const CHUNK_SIZE = 256 * 1024;

function PdfLoadingBar({ percent }: { percent: number }) {
  const theme = useTheme();
  const [fill] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const animation = Animated.timing(fill, {
      toValue: percent / 100,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [fill, percent]);

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="Loading PDF preview"
      accessibilityState={{ busy: percent < 100 }}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={[styles.track, { backgroundColor: theme.divider }]}>
      <Animated.View style={[styles.fill, { backgroundColor: theme.accent, transform: [{ scaleX: fill }] }]} />
    </View>
  );
}

export function DocumentPdfPreview(props: { userId: string; file: VaultFile; zoom: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    evictPdfCache(props.userId, props.file.id);
    setAttempt(value => value + 1);
  };
  return (
    <PdfPreviewAttempt
      key={`${props.userId}/${props.file.id}/${props.file.storage_path}/${attempt}`}
      {...props}
      retry={retry}
    />
  );
}

function PdfPreviewAttempt({ userId, file, zoom, retry }: {
  userId: string;
  file: VaultFile;
  zoom: boolean;
  retry: () => void;
}) {
  const theme = useTheme();
  const cacheKey = pdfCacheKey(userId, file);
  const initialCached = Platform.OS === 'web' ? undefined : getCachedPdf(cacheKey);
  const [url, setUrl] = useState<string>();
  const [readyToRender, setReadyToRender] = useState(!!initialCached);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [percent, setPercent] = useState(initialCached ? 15 : 5);
  const { scale: density } = useWindowDimensions();
  const controller = useRef<AbortController | undefined>(undefined);
  const contents = useRef<string | undefined>(initialCached?.encoded);
  const cachedSize = useRef<number | undefined>(initialCached?.size);
  const { id, file_size_bytes, mime_type } = file;

  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    if (Platform.OS !== 'web') {
      const cached = getCachedPdf(cacheKey);
      if (cached) {
        contents.current = cached.encoded;
        cachedSize.current = cached.size;
        return () => {
          abort.abort();
          contents.current = undefined;
          cachedSize.current = undefined;
        };
      }
    }
    void signedDocumentUrl(userId, id).then(signed => {
      if (!abort.signal.aborted) {
        setPercent(current => Math.max(current, 12));
        setUrl(signed);
        setReadyToRender(true);
      }
    }, () => {
      if (!abort.signal.aborted) setError(true);
    });
    return () => {
      abort.abort();
      contents.current = undefined;
      cachedSize.current = undefined;
    };
  }, [userId, id, cacheKey]);

  const reportProgress = useCallback(async (phase: 'transfer' | 'parse' | 'page', bytes = 0, total = 0) => {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted) return;
    // Stage-based progress combines completed milestones with measured bytes.
    const fraction = total > 0 ? Math.min(1, Math.max(0, bytes / total)) : 0;
    const next = phase === 'page' ? 95 : phase === 'parse' ? 90 : 15 + Math.round(70 * fraction);
    setPercent(current => Math.max(current, next));
  }, []);

  const prepareLocal = useCallback(async () => {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted) throw new Error('PDF unavailable.');
    if (contents.current && cachedSize.current) {
      return { encodedLength: contents.current.length, size: cachedSize.current, chunkSize: CHUNK_SIZE };
    }
    if (!url) throw new Error('PDF unavailable.');
    await reportProgress('transfer');
    if (signal.aborted) throw new Error('PDF unavailable.');
    let encoded: string;
    let size: number;
    if (Platform.OS === 'web') {
      const response = await fetch(url, { signal, cache: 'no-store' });
      if (!response.ok) throw new Error('Unable to download PDF.');
      const blob = await response.blob();
      size = blob.size;
      verifyDownloadSize({ file_size_bytes, mime_type }, size);
      encoded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        const abort = () => reader.abort();
        if (signal.aborted) { reject(new Error('PDF unavailable.')); return; }
        signal.addEventListener('abort', abort, { once: true });
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(reader.error ?? new Error('Unable to read PDF.'));
        reader.onabort = () => reject(new Error('PDF unavailable.'));
        reader.onloadend = () => signal.removeEventListener('abort', abort);
        reader.readAsDataURL(blob);
      });
    } else {
      const local = await downloadLocalDocument({ file_size_bytes, mime_type }, url, signal, progress => {
        void reportProgress('transfer', progress.bytesWritten, progress.totalBytes > 0 ? progress.totalBytes : file_size_bytes ?? 0);
      });
      try {
        if (signal.aborted) throw new Error('PDF unavailable.');
        size = local.size;
        encoded = await local.base64();
      } finally {
        if (local.exists) local.delete();
      }
    }
    if (!encoded || signal.aborted) throw new Error('PDF unavailable.');
    contents.current = encoded;
    cachedSize.current = size;
    if (Platform.OS !== 'web') {
      setCachedPdf(cacheKey, encoded, size);
    }
    await reportProgress('transfer', size, size);
    if (signal.aborted) throw new Error('PDF unavailable.');
    return { encodedLength: encoded.length, size, chunkSize: CHUNK_SIZE };
  }, [url, file_size_bytes, mime_type, reportProgress, cacheKey]);

  const readChunk = useCallback(async (offset: number) => {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted) return '';
    return contents.current?.slice(offset, offset + CHUNK_SIZE) ?? '';
  }, []);

  const ready = useCallback(async () => {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted) return;
    contents.current = undefined;
    cachedSize.current = undefined;
    setPercent(100);
    setLoaded(true);
  }, []);

  const failed = useCallback(async () => {
    const abort = controller.current;
    if (!abort || abort.signal.aborted) return;
    abort.abort();
    contents.current = undefined;
    cachedSize.current = undefined;
    setError(true);
  }, []);

  useEffect(() => {
    if (loaded || error) return;
    const timeout = setTimeout(() => void failed(), 60_000);
    return () => clearTimeout(timeout);
  }, [loaded, error, failed]);

  return (
    <View style={styles.area}>
      {readyToRender && !error && (
        <PdfCanvas
          url={url}
          expectedSize={file_size_bytes ?? 0}
          density={density}
          prepareLocal={prepareLocal}
          readChunk={readChunk}
          onProgress={reportProgress}
          onReady={ready}
          onFailure={failed}
          zoom={zoom}
          background={theme.backgroundElement}
          color={theme.text}
          accent={theme.accent}
        />
      )}
      {!loaded && !error && (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: theme.backgroundElement, gap: 12, padding: 24 }]}>
          <ThemedText type="smallBold" style={{ textAlign: 'center' }}>Loading PDF…</ThemedText>
          <PdfLoadingBar percent={percent} />
        </View>
      )}
      {error && (
        <View style={[styles.center, { flex: 1, padding: 16 }]}>
          <DocumentStatus error="The PDF could not be previewed. Try again or open the document." retry={retry} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  area: { flex: 1, minHeight: 360 },
  center: { alignItems: 'center', justifyContent: 'center' },
  track: { width: '80%', maxWidth: 280, height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { width: '100%', height: '100%', borderRadius: 4, transformOrigin: 'left center' },
});
