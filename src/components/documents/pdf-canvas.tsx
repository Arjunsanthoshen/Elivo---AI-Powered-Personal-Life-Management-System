import { useEffect, useRef, useState } from 'react';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { getPdfViewerHtmlUri } from './pdf-cache';

type PdfProgress = (phase: 'transfer' | 'parse' | 'page', bytes?: number, total?: number) => Promise<void>;

export type PdfCanvasProps = {
  url?: string;
  expectedSize: number;
  density: number;
  prepareLocal: () => Promise<{ encodedLength: number; size: number; chunkSize: number }>;
  readChunk: (offset: number) => Promise<string>;
  onProgress: PdfProgress;
  onReady: () => Promise<void>;
  onFailure: () => Promise<void>;
  zoom: boolean;
  background: string;
  color: string;
  accent: string;
};

type ViewerMessage =
  | { type: 'viewerReady' }
  | { type: 'needChunk'; offset: number }
  | { type: 'progress'; phase: 'transfer' | 'parse' | 'page'; bytes?: number; total?: number }
  | { type: 'ready'; numPages?: number }
  | { type: 'error'; message?: string };

function viewerCall(method: string, args: unknown[]) {
  const serialized = args.map(value => JSON.stringify(value)).join(',');
  return `(function(){if(window.__elivoPdf&&typeof window.__elivoPdf.${method}==='function'){window.__elivoPdf.${method}(${serialized});}})();true;`;
}

export default function PdfCanvas({
  expectedSize,
  density,
  prepareLocal,
  readChunk,
  onProgress,
  onReady,
  onFailure,
  zoom,
  background,
  color,
  accent,
}: PdfCanvasProps) {
  const [viewerUri, setViewerUri] = useState<string>();
  const webviewRef = useRef<WebView<object>>(null);
  const mountedRef = useRef(true);
  const startedRef = useRef(false);
  const viewerReadyRef = useRef(false);
  const chunkSizeRef = useRef(256 * 1024);
  const actionsRef = useRef({ prepareLocal, readChunk, onProgress, onReady, onFailure });
  const viewOptionsRef = useRef({ density, zoom, background, color, accent });

  useEffect(() => {
    actionsRef.current = { prepareLocal, readChunk, onProgress, onReady, onFailure };
  }, [prepareLocal, readChunk, onProgress, onReady, onFailure]);

  useEffect(() => {
    viewOptionsRef.current = { density, zoom, background, color, accent };
  }, [density, zoom, background, color, accent]);

  useEffect(() => {
    mountedRef.current = true;
    startedRef.current = false;
    viewerReadyRef.current = false;
    let active = true;
    void getPdfViewerHtmlUri().then(
      uri => { if (active) setViewerUri(uri); },
      () => { if (active) void actionsRef.current.onFailure(); },
    );
    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const view = webviewRef.current;
    return () => {
      view?.injectJavaScript(viewerCall('dispose', []));
    };
  }, [viewerUri]);

  // Update zoom in-place without reloading the WebView or re-downloading the PDF.
  useEffect(() => {
    if (!viewerReadyRef.current) return;
    webviewRef.current?.injectJavaScript(viewerCall('setZoom', [zoom]));
  }, [zoom]);

  // Update theme in-place without reloading the WebView or re-downloading the PDF.
  useEffect(() => {
    if (!viewerReadyRef.current) return;
    webviewRef.current?.injectJavaScript(viewerCall('setTheme', [{ background, color, accent }]));
  }, [background, color, accent]);

  async function startTransfer() {
    if (!mountedRef.current || startedRef.current) return;
    startedRef.current = true;
    try {
      const { encodedLength, size, chunkSize } = await actionsRef.current.prepareLocal();
      if (!mountedRef.current) return;
      if (encodedLength <= 0 || size <= 0 || chunkSize <= 0) {
        throw new Error('Invalid PDF transfer.');
      }
      chunkSizeRef.current = chunkSize;
      const options = viewOptionsRef.current;
      webviewRef.current?.injectJavaScript(viewerCall('init', [{
        theme: { background: options.background, color: options.color, accent: options.accent },
        zoom: options.zoom,
        density: options.density,
        size: size || expectedSize,
        encodedLength,
        chunkSize,
      }]));
    } catch {
      if (mountedRef.current) void actionsRef.current.onFailure();
    }
  }

  async function sendChunk(offset: number) {
    if (!mountedRef.current || !Number.isFinite(offset) || offset < 0) return;
    try {
      const chunk = await actionsRef.current.readChunk(offset);
      if (!mountedRef.current) return;
      if (!chunk) {
        void actionsRef.current.onFailure();
        return;
      }
      webviewRef.current?.injectJavaScript(viewerCall('receiveChunk', [offset, chunk]));
    } catch {
      if (mountedRef.current) void actionsRef.current.onFailure();
    }
  }

  function handleMessage(event: WebViewMessageEvent) {
    if (!mountedRef.current) return;
    let message: ViewerMessage;
    try {
      message = JSON.parse(event.nativeEvent.data) as ViewerMessage;
    } catch {
      return;
    }
    if (!message || typeof message.type !== 'string') return;
    if (message.type === 'viewerReady') {
      viewerReadyRef.current = true;
      void startTransfer();
    } else if (message.type === 'needChunk') {
      void sendChunk(message.offset);
    } else if (message.type === 'progress') {
      void actionsRef.current.onProgress(message.phase, message.bytes, message.total);
    } else if (message.type === 'ready') {
      void actionsRef.current.onReady();
    } else if (message.type === 'error') {
      void actionsRef.current.onFailure();
    }
  }

  function allowRequest(requestUrl: string) {
    if (!requestUrl) return false;
    if (requestUrl === 'about:blank') return true;
    if (!viewerUri) return false;
    return requestUrl === viewerUri
      || requestUrl.startsWith(`${viewerUri}#`)
      || requestUrl.startsWith(`${viewerUri}?`);
  }

  if (!viewerUri) return null;

  return (
    <WebView<object>
      ref={webviewRef}
      source={{ uri: viewerUri }}
      style={{ flex: 1, backgroundColor: background }}
      originWhitelist={['about:blank', 'file://*']}
      onShouldStartLoadWithRequest={request => allowRequest(request.url)}
      javaScriptEnabled
      domStorageEnabled={false}
      allowFileAccess
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      mixedContentMode="never"
      nestedScrollEnabled
      scalesPageToFit
      setBuiltInZoomControls
      setDisplayZoomControls={false}
      bounces
      webviewDebuggingEnabled={false}
      onMessage={handleMessage}
      onError={() => { if (mountedRef.current) void actionsRef.current.onFailure(); }}
      onHttpError={() => { if (mountedRef.current) void actionsRef.current.onFailure(); }}
      onContentProcessDidTerminate={() => { if (mountedRef.current) void actionsRef.current.onFailure(); }}
      onRenderProcessGone={() => { if (mountedRef.current) void actionsRef.current.onFailure(); }}
    />
  );
}
