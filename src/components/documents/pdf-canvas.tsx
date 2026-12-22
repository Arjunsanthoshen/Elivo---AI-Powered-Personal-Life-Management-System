'use dom';

import { IS_DOM, type DOMProps } from 'expo/dom';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { useEffect, useRef, useState } from 'react';

type PdfProgress = (phase: 'transfer' | 'parse' | 'page', bytes?: number, total?: number) => Promise<void>;

// Progress/ready/failure are UI notifications. A WebView can disappear while
// a native action is in flight; its rejected reply must not escape as an
// unhandled promise. Required byte-transfer actions still propagate failures.
async function notifyNative(action: () => Promise<void>) {
  try { await action(); }
  catch { /* The native preview may have been disposed. */ }
}

async function fetchPdf(url: string, expectedSize: number, signal: AbortSignal, progress: PdfProgress) {
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('PDF download failed.');
  const total = expectedSize || Number(response.headers.get('content-length')) || 0;
  const reader = response.body?.getReader();
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length || (expectedSize && bytes.length !== expectedSize)) throw new Error('Incomplete PDF.');
    void progress('transfer', bytes.length, bytes.length);
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  let lastPercent = -1;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
      const percent = total ? Math.min(100, Math.floor(size / total * 100)) : 0;
      if (lastPercent < 0 || percent === 100 || percent - lastPercent >= 5) {
        lastPercent = percent;
        void progress('transfer', size, total);
      }
    }
  } finally { reader.releaseLock(); }
  if (!size || (expectedSize && size !== expectedSize)) throw new Error('Incomplete PDF.');
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  void progress('transfer', size, size);
  return bytes;
}

export default function PdfCanvas({ url, expectedSize, density, prepareLocal, readChunk, onProgress, onReady, onFailure, zoom, background, color, accent }: {
  url: string;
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
  dom?: DOMProps;
}) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [pageNumber, setPageNumber] = useState(1);
  const [rendering, setRendering] = useState(true);
  const [displayWidth, setDisplayWidth] = useState(400);
  const [pagePercent, setPagePercent] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pageArea = useRef<HTMLDivElement>(null);
  // Keep native action references current without restarting PDF parsing when
  // the parent updates zoom, theme or the loading indicator.
  const actions = useRef({ prepareLocal, readChunk, onProgress, onReady, onFailure });
  useEffect(() => { actions.current = { prepareLocal, readChunk, onProgress, onReady, onFailure }; }, [prepareLocal, readChunk, onProgress, onReady, onFailure]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let task: PDFDocumentLoadingTask | undefined;
    const report: PdfProgress = async (phase, bytes = 0, total = 0) => {
      if (active) await notifyNative(() => actions.current.onProgress(phase, bytes, total));
    };
    async function loadBytes() {
      // Expo Go's HTTP(S) DOM can fetch the signed document directly. Start the
      // request while PDF.js initializes, avoiding native disk and bridge copies.
      if (location.protocol === 'http:' || location.protocol === 'https:') {
        try {
          void report('transfer');
          return await fetchPdf(url, expectedSize, controller.signal, report);
        } catch (error) { if (!active) throw error; }
      }
      // Embedded file-origin WebViews use the private native download fallback.
      // Read three bounded chunks concurrently to reduce bridge round trips.
      if (!active) throw new Error('PDF preview closed.');
      const { encodedLength, size, chunkSize } = await actions.current.prepareLocal();
      if (!active) throw new Error('PDF preview closed.');
      const data = new Uint8Array(size);
      let position = 0;
      for (let offset = 0; offset < encodedLength && active; offset += chunkSize * 3) {
        const offsets = [offset, offset + chunkSize, offset + 2 * chunkSize].filter(value => value < encodedLength);
        const chunks = await Promise.all(offsets.map(value => actions.current.readChunk(value)));
        if (!active) throw new Error('PDF preview closed.');
        for (const chunk of chunks) {
          if (!chunk) throw new Error('Incomplete PDF transfer.');
          const decoded = atob(chunk);
          for (let index = 0; index < decoded.length; index++) data[position++] = decoded.charCodeAt(index);
        }
      }
      if (position !== size) throw new Error('Incomplete PDF transfer.');
      return data;
    }
    async function load() {
      try {
        const [[{ getDocument }, pdfWorker], data] = await Promise.all([
          Promise.all([
            import('pdfjs-dist/legacy/build/pdf.mjs'),
            // @ts-expect-error Missing declaration for the worker entry point.
            import('pdfjs-dist/legacy/build/pdf.worker.mjs'),
          ]),
          loadBytes(),
        ]);
        if (!active) return;
        // The bundled renderer receives only document bytes and runs locally.
        Object.assign(globalThis, { pdfjsWorker: pdfWorker });
        void report('parse');
        task = getDocument({ data, useWasm: false, useSystemFonts: true, useWorkerFetch: false });
        const document = await task.promise;
        if (active) { void report('page'); setPdf(document); }
      } catch {
        if (active) void notifyNative(actions.current.onFailure);
      }
    }
    void load();
    return () => { active = false; controller.abort(); void task?.destroy().catch(() => {}); };
  }, [url, expectedSize]);

  useEffect(() => {
    const area = pageArea.current;
    if (!area) return;
    const measure = () => {
      const width = Math.round(area.getBoundingClientRect().width);
      if (width > 0) setDisplayWidth(width);
    };
    measure();
    // The preview can resize on web and when the device window changes size.
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : undefined;
    observer?.observe(area);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  useEffect(() => {
    if (!pdf || !canvas.current) return;
    const target = canvas.current;
    const document = pdf;
    let active = true;
    let task: RenderTask | undefined;
    setRendering(true);
    setPagePercent(0);
    pageArea.current?.scrollTo(0, 0);
    async function render() {
      try {
        const page = await document.getPage(pageNumber);
        if (!active) return;
        setPagePercent(35);
        const original = page.getViewport({ scale: 1 });
        // Render at actual device density (including WebViews that report a
        // lower ratio), with a sharp minimum and a separate bounded zoom render.
        const pixelRatio = Math.max(2.5, density || 1, window.devicePixelRatio || 1);
        const targetWidth = Math.max(1500, displayWidth * pixelRatio * 1.15 * (zoom ? 2 : 1));
        const scale = Math.min(
          targetWidth / original.width,
          2600 / original.width,
          3600 / original.height,
          Math.sqrt(8_000_000 / (original.width * original.height)),
        );
        const viewport = page.getViewport({ scale });
        target.width = Math.ceil(viewport.width);
        target.height = Math.ceil(viewport.height);
        setPagePercent(70);
        task = page.render({ canvas: target, viewport });
        await task.promise;
        if (active) { setPagePercent(100); setRendering(false); void notifyNative(actions.current.onReady); }
      } catch {
        if (active) void notifyNative(actions.current.onFailure);
      }
    }
    void render();
    return () => { active = false; task?.cancel(); };
  }, [pdf, pageNumber, zoom, displayWidth, density]);

  return <div style={{ background, color, ...(IS_DOM ? { position: 'fixed', inset: 0 } : { flex: 1 }), width: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', fontFamily: 'system-ui, sans-serif', overflow: 'hidden' }}>
    <div ref={pageArea} style={{ flex: 1, overflow: 'auto', minHeight: 0, textAlign: 'center' }}>
      <canvas ref={canvas} aria-label={`PDF page ${pageNumber}`} style={{ margin: '0 auto', width: zoom ? '200%' : '100%', height: 'auto', display: rendering ? 'none' : 'block' }} />
      {rendering && pdf && <div role="status" style={{ padding: 12 }}>
        <p>Loading page…</p>
        <div role="progressbar" aria-label="Loading page" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pagePercent} style={{ width: '80%', maxWidth: 280, height: 8, margin: '0 auto', borderRadius: 4, overflow: 'hidden', background: `${color}22` }}>
          <div style={{ height: '100%', width: '100%', borderRadius: 4, background: accent, transformOrigin: 'left center', transform: `scaleX(${pagePercent / 100})`, transition: 'transform 180ms ease-out' }} />
        </div>
      </div>}
    </div>
    {pdf && <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 8, gap: 8 }}>
      <button style={{ minHeight: 44, padding: '0 12px', border: '1px solid currentColor', borderRadius: 8, background, color }} disabled={rendering || pageNumber <= 1} onClick={() => setPageNumber(page => page - 1)}>Previous</button>
      <span aria-live="polite">{pageNumber} / {pdf.numPages}</span>
      <button style={{ minHeight: 44, padding: '0 12px', border: '1px solid currentColor', borderRadius: 8, background, color }} disabled={rendering || pageNumber >= pdf.numPages} onClick={() => setPageNumber(page => page + 1)}>Next</button>
    </div>}
  </div>;
}
