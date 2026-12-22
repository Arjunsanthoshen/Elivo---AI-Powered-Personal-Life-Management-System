import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import type { VaultFile } from './data';
import { downloadLocalDocument, verifyDownloadSize } from './device-files';
import PdfCanvas from './pdf-canvas';
import { signedDocumentUrl } from './service';
import { DocumentStatus } from './ui';

const CHUNK_SIZE = 1024 * 1024;

function PdfLoadingBar({ percent, onComplete }: { percent: number; onComplete: () => void }) {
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
    animation.start(({ finished }) => { if (finished && percent === 100) onComplete(); });
    return () => animation.stop();
  }, [fill, percent, onComplete]);

  return <View
    accessibilityRole="progressbar"
    accessibilityLabel="Loading PDF preview"
    accessibilityState={{ busy: percent < 100 }}
    accessibilityValue={{ min: 0, max: 100, now: percent }}
    style={[styles.track, { backgroundColor: theme.divider }]}>
    <Animated.View style={[styles.fill, { backgroundColor: theme.accent, transform: [{ scaleX: fill }] }]} />
  </View>;
}

export function DocumentPdfPreview(props: { userId: string; file: VaultFile; zoom: boolean }) {
  const [attempt, setAttempt] = useState(0);
  return <PdfPreviewAttempt key={`${props.userId}/${props.file.id}/${props.file.storage_path}/${attempt}`} {...props} retry={() => setAttempt(value => value + 1)} />;
}

function PdfPreviewAttempt({ userId, file, zoom, retry }: { userId: string; file: VaultFile; zoom: boolean; retry: () => void }) {
  const theme = useTheme();
  const [url, setUrl] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [percent, setPercent] = useState(5);
  const { scale: density } = useWindowDimensions();
  const controller = useRef<AbortController | undefined>(undefined);
  const contents = useRef<string | undefined>(undefined);
  const { id, file_size_bytes, mime_type } = file;

  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    void signedDocumentUrl(userId, id).then(signed => {
      if (!abort.signal.aborted) {
        setPercent(current => Math.max(current, 12));
        setUrl(signed);
      }
    }, () => { if (!abort.signal.aborted) setError(true); });
    return () => { abort.abort(); contents.current = undefined; };
  }, [userId, id]);

  const reportProgress = useCallback(async (phase: 'transfer' | 'parse' | 'page', bytes = 0, total = 0) => {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted) return;
    // Stage-based progress combines completed milestones with measured bytes.
    // Keep it monotonic even if direct loading falls back to the native path.
    const fraction = total > 0 ? Math.min(1, Math.max(0, bytes / total)) : 0;
    const next = phase === 'page' ? 95 : phase === 'parse' ? 90 : 15 + Math.round(70 * fraction);
    setPercent(current => Math.max(current, next));
  }, []);

  // File-origin DOM runtimes may block cross-origin requests. Keep the original
  // owner-scoped native transfer available without enabling universal file access.
  const prepareLocal = useCallback(async () => {
    const signal = controller.current?.signal;
    if (!url || !signal || signal.aborted) throw new Error('PDF unavailable.');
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
      }
      finally { if (local.exists) local.delete(); }
    }
    if (!encoded || signal.aborted) throw new Error('PDF unavailable.');
    contents.current = encoded;
    await reportProgress('transfer', size, size);
    if (signal.aborted) throw new Error('PDF unavailable.');
    return { encodedLength: encoded.length, size, chunkSize: CHUNK_SIZE };
  }, [url, file_size_bytes, mime_type, reportProgress]);
  const readChunk = useCallback(async (offset: number) => {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted) return '';
    return contents.current?.slice(offset, offset + CHUNK_SIZE) ?? '';
  }, []);
  const ready = useCallback(async () => {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted) return;
    contents.current = undefined;
    setPercent(100);
  }, []);
  const complete = useCallback(() => {
    const signal = controller.current?.signal;
    if (signal && !signal.aborted) setLoaded(true);
  }, []);
  const failed = useCallback(async () => {
    const abort = controller.current;
    if (!abort || abort.signal.aborted) return;
    abort.abort();
    contents.current = undefined;
    setError(true);
  }, []);
  useEffect(() => {
    if (!url || loaded || error) return;
    const timeout = setTimeout(() => void failed(), 90_000);
    return () => clearTimeout(timeout);
  }, [url, loaded, error, failed]);

  return <View style={styles.area}>
    {url && !error && <PdfCanvas
      url={url} expectedSize={file_size_bytes ?? 0} density={density} prepareLocal={prepareLocal} readChunk={readChunk}
      onProgress={reportProgress} onReady={ready} onFailure={failed} zoom={zoom}
      background={theme.backgroundElement} color={theme.text} accent={theme.accent}
      dom={{
        // Expo SDK 58's native DOM bridge resolves view tags asynchronously.
        // Its Android mount/unmount race can reject internal prop/action sends.
        useExpoDOMWebView: Platform.OS !== 'android',
        style: { flex: 1 }, webviewDebuggingEnabled: false,
        onContentProcessDidTerminate: () => void failed(),
        onRenderProcessGone: () => void failed(),
      }}
    />}
    {!loaded && !error && <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: theme.backgroundElement, gap: 12, padding: 24 }]}>
      <ThemedText type="smallBold" style={{ textAlign: 'center' }}>Loading PDF…</ThemedText>
      <PdfLoadingBar percent={percent} onComplete={complete} />
    </View>}
    {error && <View style={[styles.center, { flex: 1, padding: 16 }]}>
      <DocumentStatus error="The PDF could not be previewed. Try again or open the document." retry={retry} />
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  area: { flex: 1, minHeight: 360 },
  center: { alignItems: 'center', justifyContent: 'center' },
  track: { width: '80%', maxWidth: 280, height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { width: '100%', height: '100%', borderRadius: 4, transformOrigin: 'left center' },
});
