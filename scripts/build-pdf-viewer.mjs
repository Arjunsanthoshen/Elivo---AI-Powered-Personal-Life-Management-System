import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workerPath = path.join(root, 'node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs');
const pdfPath = path.join(root, 'node_modules/pdfjs-dist/legacy/build/pdf.min.mjs');
const outPath = path.join(root, 'assets/pdf-viewer.html');

const workerCode = fs.readFileSync(workerPath, 'utf8');
const pdfCode = fs.readFileSync(pdfPath, 'utf8');

if (/<\/script/i.test(workerCode) || /<\/script/i.test(pdfCode)) {
  throw new Error('pdfjs-dist bundle contains a closing script tag; cannot inline safely.');
}

const viewerScript = `
(function () {
  var state = {
    pdf: null,
    numPages: 0,
    currentPage: 1,
    zoom: false,
    density: 2,
    expectedSize: 0,
    encodedLength: 0,
    nextOffset: 0,
    position: 0,
    buffer: null,
    readyPosted: false,
    booted: false,
    readySignaled: false,
    disposed: false,
    pages: [],
    renderQueue: [],
    rendering: false,
    activeTask: null,
    observer: null,
    pageObserver: null,
    baseAspect: 1.414,
    viewerWidth: 360,
    theme: { background: '#ffffff', color: '#111111', accent: '#0d9488' }
  };

  function post(message) {
    try {
      if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === 'function') {
        window.ReactNativeWebView.postMessage(JSON.stringify(message));
      }
    } catch (_e) {
      /* Ignore post errors if WebView is being torn down. */
    }
  }

  function reportError(err) {
    if (state.disposed) return;
    var message = err && err.message ? String(err.message) : String(err || 'Unable to render PDF.');
    post({ type: 'error', message: message });
  }

  window.addEventListener('error', function (event) {
    reportError(event.error || event.message || 'PDF viewer error.');
  });
  window.addEventListener('unhandledrejection', function (event) {
    reportError(event.reason || 'PDF viewer error.');
  });

  function applyTheme(theme) {
    if (!theme) return;
    state.theme = {
      background: theme.background || state.theme.background,
      color: theme.color || state.theme.color,
      accent: theme.accent || state.theme.accent
    };
    var style = document.documentElement.style;
    style.setProperty('--bg', state.theme.background);
    style.setProperty('--fg', state.theme.color);
    style.setProperty('--accent', state.theme.accent);
  }

  function updateToolbar() {
    var toolbar = document.getElementById('toolbar');
    var label = document.getElementById('pageLabel');
    var prev = document.getElementById('prevBtn');
    var next = document.getElementById('nextBtn');
    if (!toolbar || !label || !prev || !next) return;
    if (state.numPages > 1) {
      toolbar.hidden = false;
      label.textContent = state.currentPage + ' / ' + state.numPages;
      prev.disabled = state.currentPage <= 1;
      next.disabled = state.currentPage >= state.numPages;
    } else {
      toolbar.hidden = true;
    }
  }

  function getContentWidth() {
    var scroller = document.getElementById('scroller');
    var measured = scroller ? scroller.clientWidth : window.innerWidth;
    var width = measured > 0 ? measured - 16 : 360;
    return Math.max(200, width);
  }

  function computeSlotDimensions(entry) {
    var baseWidth = state.viewerWidth;
    var cssWidth = Math.round(baseWidth * (state.zoom ? 2 : 1));
    var aspect = entry.aspect || state.baseAspect;
    var cssHeight = Math.round(cssWidth * aspect);
    return { cssWidth: cssWidth, cssHeight: cssHeight };
  }

  function applySlotSize(entry) {
    var dims = computeSlotDimensions(entry);
    entry.slot.style.width = dims.cssWidth + 'px';
    entry.slot.style.height = dims.cssHeight + 'px';
    if (entry.canvas) {
      entry.canvas.style.width = dims.cssWidth + 'px';
      entry.canvas.style.height = dims.cssHeight + 'px';
    }
  }

  function clearPageCanvas(entry) {
    if (entry.canvas) {
      entry.canvas.width = 0;
      entry.canvas.height = 0;
      entry.canvas.remove();
      entry.canvas = null;
    }
    entry.renderedZoom = null;
    entry.renderedWidth = 0;
    entry.placeholder.style.display = 'flex';
  }

  function pruneFarPages(centerPage) {
    if (state.numPages <= 6) return;
    for (var i = 0; i < state.pages.length; i++) {
      var entry = state.pages[i];
      if (Math.abs(entry.pageNumber - centerPage) > 5 && entry.canvas && entry.pageNumber !== 1) {
        clearPageCanvas(entry);
      }
    }
  }

  function enqueuePage(pageNumber, highPriority) {
    if (state.disposed || !state.pdf) return;
    var entry = state.pages[pageNumber - 1];
    if (!entry) return;
    var targetZoom = !!state.zoom;
    if (entry.canvas && entry.renderedZoom === targetZoom && Math.abs(entry.renderedWidth - state.viewerWidth) < 2) {
      return;
    }
    var idx = state.renderQueue.indexOf(pageNumber);
    if (idx !== -1) {
      if (highPriority && idx > 0) {
        state.renderQueue.splice(idx, 1);
        state.renderQueue.unshift(pageNumber);
      }
      return;
    }
    if (highPriority) state.renderQueue.unshift(pageNumber);
    else state.renderQueue.push(pageNumber);
    pumpQueue();
  }

  function pumpQueue() {
    if (state.disposed || state.rendering || !state.pdf || state.renderQueue.length === 0) return;
    var pageNumber = state.renderQueue.shift();
    var entry = state.pages[pageNumber - 1];
    if (!entry) {
      pumpQueue();
      return;
    }
    var targetZoom = !!state.zoom;
    var targetWidth = state.viewerWidth;
    if (entry.canvas && entry.renderedZoom === targetZoom && Math.abs(entry.renderedWidth - targetWidth) < 2) {
      pumpQueue();
      return;
    }
    state.rendering = true;
    state.pdf.getPage(pageNumber).then(function (page) {
      if (state.disposed) return null;
      var original = page.getViewport({ scale: 1 });
      if (original.width > 0 && original.height > 0) {
        var aspect = original.height / original.width;
        if (Math.abs((entry.aspect || 0) - aspect) > 0.005) {
          entry.aspect = aspect;
          if (pageNumber === 1) state.baseAspect = aspect;
          applySlotSize(entry);
        }
      }
      var pixelRatio = Math.max(2, Math.min(3, state.density || 1, window.devicePixelRatio || 1));
      var desiredPxWidth = Math.max(1200, targetWidth * pixelRatio * (targetZoom ? 1.85 : 1.1));
      var scale = Math.min(
        desiredPxWidth / original.width,
        2400 / original.width,
        3400 / original.height,
        Math.sqrt(7000000 / Math.max(1, original.width * original.height))
      );
      var viewport = page.getViewport({ scale: scale });
      var canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.setAttribute('aria-label', 'PDF page ' + pageNumber);
      var dims = computeSlotDimensions(entry);
      canvas.style.width = dims.cssWidth + 'px';
      canvas.style.height = dims.cssHeight + 'px';
      canvas.style.display = 'block';
      var ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Canvas context unavailable.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      var task = page.render({ canvasContext: ctx, canvas: canvas, viewport: viewport });
      state.activeTask = task;
      return task.promise.then(function () {
        state.activeTask = null;
        if (state.disposed) {
          canvas.width = 0;
          canvas.height = 0;
          return;
        }
        if (entry.canvas) {
          entry.canvas.width = 0;
          entry.canvas.height = 0;
          entry.canvas.remove();
        }
        entry.canvas = canvas;
        entry.renderedZoom = targetZoom;
        entry.renderedWidth = targetWidth;
        entry.placeholder.style.display = 'none';
        entry.slot.appendChild(canvas);
        if (!state.readyPosted && pageNumber === 1) {
          state.readyPosted = true;
          post({ type: 'ready', numPages: state.numPages });
        }
      });
    }).catch(function (err) {
      state.activeTask = null;
      if (state.disposed) return;
      if (err && err.name === 'RenderingCancelledException') return;
      if (!state.readyPosted) reportError(err);
    }).finally(function () {
      state.rendering = false;
      if (!state.disposed) pumpQueue();
    });
  }

  function setupObservers() {
    if (state.observer) state.observer.disconnect();
    if (state.pageObserver) state.pageObserver.disconnect();
    var scroller = document.getElementById('scroller');
    if (typeof IntersectionObserver !== 'undefined' && scroller) {
      state.observer = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          var item = entries[i];
          if (item.isIntersecting) {
            var num = Number(item.target.getAttribute('data-page'));
            if (num >= 1) enqueuePage(num, false);
          }
        }
      }, { root: scroller, rootMargin: '500px 0px', threshold: 0.01 });

      state.pageObserver = new IntersectionObserver(function (entries) {
        var bestPage = state.currentPage;
        var bestRatio = 0;
        for (var i = 0; i < entries.length; i++) {
          var item = entries[i];
          if (item.isIntersecting && item.intersectionRatio >= bestRatio) {
            bestRatio = item.intersectionRatio;
            bestPage = Number(item.target.getAttribute('data-page')) || bestPage;
          }
        }
        if (bestPage !== state.currentPage && bestRatio > 0) {
          state.currentPage = bestPage;
          updateToolbar();
          pruneFarPages(bestPage);
        }
      }, { root: scroller, threshold: [0.15, 0.4, 0.65] });

      for (var i = 0; i < state.pages.length; i++) {
        state.observer.observe(state.pages[i].slot);
        state.pageObserver.observe(state.pages[i].slot);
      }
    }
  }

  function buildPages(pdf) {
    var container = document.getElementById('pages');
    if (!container) throw new Error('PDF container missing.');
    container.innerHTML = '';
    state.pages = [];
    state.renderQueue = [];
    state.numPages = pdf.numPages;
    state.currentPage = 1;
    state.viewerWidth = getContentWidth();

    for (var p = 1; p <= pdf.numPages; p++) {
      var slot = document.createElement('div');
      slot.className = 'page-slot';
      slot.setAttribute('data-page', String(p));
      var placeholder = document.createElement('div');
      placeholder.className = 'page-placeholder';
      placeholder.textContent = 'Page ' + p;
      slot.appendChild(placeholder);
      container.appendChild(slot);
      var entry = {
        pageNumber: p,
        slot: slot,
        placeholder: placeholder,
        canvas: null,
        aspect: state.baseAspect,
        renderedZoom: null,
        renderedWidth: 0
      };
      applySlotSize(entry);
      state.pages.push(entry);
    }
    updateToolbar();
    setupObservers();
    enqueuePage(1, true);
    if (pdf.numPages > 1) enqueuePage(2, false);
  }

  function openPdf(bytes) {
    var api = globalThis.__elivoPdfjs;
    if (!api || typeof api.getDocument !== 'function') {
      reportError(new Error('PDF renderer failed to initialize.'));
      return;
    }
    post({ type: 'progress', phase: 'parse' });
    var loadingTask = api.getDocument({
      data: bytes,
      useWasm: false,
      useSystemFonts: true,
      useWorkerFetch: false
    });
    state.loadingTask = loadingTask;
    loadingTask.promise.then(function (pdf) {
      if (state.disposed) {
        try { pdf.destroy(); } catch (_e) {}
        return;
      }
      state.pdf = pdf;
      post({ type: 'progress', phase: 'page' });
      return pdf.getPage(1).then(function (firstPage) {
        var viewport = firstPage.getViewport({ scale: 1 });
        if (viewport.width > 0 && viewport.height > 0) {
          state.baseAspect = viewport.height / viewport.width;
        }
        buildPages(pdf);
      });
    }).catch(function (err) {
      reportError(err);
    });
  }

  function rerenderVisible() {
    if (!state.pdf) return;
    state.viewerWidth = getContentWidth();
    for (var i = 0; i < state.pages.length; i++) {
      applySlotSize(state.pages[i]);
    }
    if (state.activeTask) {
      try { state.activeTask.cancel(); } catch (_e) {}
    }
    state.renderQueue = [];
    var current = state.currentPage;
    enqueuePage(current, true);
    if (current + 1 <= state.numPages) enqueuePage(current + 1, false);
    if (current - 1 >= 1) enqueuePage(current - 1, false);
  }

  function goToPage(pageNumber) {
    if (!state.pdf) return;
    var target = Math.max(1, Math.min(state.numPages, Number(pageNumber) || 1));
    state.currentPage = target;
    updateToolbar();
    var entry = state.pages[target - 1];
    if (entry) {
      entry.slot.scrollIntoView({ behavior: 'smooth', block: 'start' });
      enqueuePage(target, true);
    }
  }

  window.__elivoPdf = {
    init: function (config) {
      if (state.disposed) return;
      applyTheme(config.theme);
      state.zoom = !!config.zoom;
      state.density = Number(config.density) || 2;
      state.expectedSize = Number(config.size) || 0;
      state.encodedLength = Number(config.encodedLength) || 0;
      state.nextOffset = 0;
      state.position = 0;
      if (state.expectedSize <= 0 || state.encodedLength <= 0) {
        reportError(new Error('Invalid PDF data.'));
        return;
      }
      state.buffer = new Uint8Array(state.expectedSize);
      post({ type: 'needChunk', offset: 0 });
    },
    receiveChunk: function (offset, b64) {
      if (state.disposed || !state.buffer) return;
      if (offset !== state.nextOffset) {
        reportError(new Error('Out-of-order PDF transfer.'));
        return;
      }
      if (!b64) {
        reportError(new Error('Incomplete PDF transfer.'));
        return;
      }
      try {
        var decoded = atob(b64);
        var buf = state.buffer;
        var pos = state.position;
        if (pos + decoded.length > buf.length) {
          throw new Error('PDF transfer exceeded expected size.');
        }
        for (var i = 0; i < decoded.length; i++) {
          buf[pos++] = decoded.charCodeAt(i);
        }
        state.position = pos;
        state.nextOffset = offset + b64.length;
        post({ type: 'progress', phase: 'transfer', bytes: pos, total: state.expectedSize });
        if (state.nextOffset < state.encodedLength) {
          post({ type: 'needChunk', offset: state.nextOffset });
        } else if (pos !== state.expectedSize) {
          reportError(new Error('Incomplete PDF transfer.'));
        } else {
          var finalBytes = state.buffer;
          state.buffer = null;
          openPdf(finalBytes);
        }
      } catch (err) {
        state.buffer = null;
        reportError(err);
      }
    },
    setZoom: function (zoom) {
      var next = !!zoom;
      if (state.zoom === next) return;
      var scroller = document.getElementById('scroller');
      var ratioY = scroller && scroller.scrollHeight > 0 ? scroller.scrollTop / scroller.scrollHeight : 0;
      state.zoom = next;
      rerenderVisible();
      if (scroller) {
        requestAnimationFrame(function () {
          if (state.zoom) {
            scroller.scrollLeft = Math.max(0, (scroller.scrollWidth - scroller.clientWidth) / 2);
          } else {
            scroller.scrollLeft = 0;
          }
          scroller.scrollTop = Math.round(ratioY * scroller.scrollHeight);
        });
      }
    },
    setTheme: function (theme) {
      applyTheme(theme);
    },
    goToPage: goToPage,
    dispose: function () {
      state.disposed = true;
      state.buffer = null;
      state.renderQueue = [];
      if (state.activeTask) {
        try { state.activeTask.cancel(); } catch (_e) {}
        state.activeTask = null;
      }
      if (state.observer) { state.observer.disconnect(); state.observer = null; }
      if (state.pageObserver) { state.pageObserver.disconnect(); state.pageObserver = null; }
      if (state.loadingTask) {
        try { state.loadingTask.destroy(); } catch (_e) {}
        state.loadingTask = null;
      }
      if (state.pdf) {
        try { state.pdf.destroy(); } catch (_e) {}
        state.pdf = null;
      }
    }
  };

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    if (!state.pdf) return;
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      var nextWidth = getContentWidth();
      if (Math.abs(nextWidth - state.viewerWidth) >= 8) {
        rerenderVisible();
      }
    }, 150);
  });

  function signalViewerReady() {
    if (state.disposed || state.readySignaled || !state.booted) return;
    if (document.readyState === 'loading') return;
    state.readySignaled = true;
    post({ type: 'viewerReady' });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var prev = document.getElementById('prevBtn');
    var next = document.getElementById('nextBtn');
    if (prev) prev.addEventListener('click', function () { goToPage(state.currentPage - 1); });
    if (next) next.addEventListener('click', function () { goToPage(state.currentPage + 1); });
    signalViewerReady();
  });

  globalThis.__elivoBootPdfViewer = function () {
    state.booted = true;
    signalViewerReady();
  };
})();
`;

// Validate syntax of our viewer script before emitting the HTML asset.
new Function(viewerScript);

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; worker-src 'none'; font-src data: blob:; connect-src 'none';" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes" />
<title>PDF Preview</title>
<style>
  :root { --bg: #ffffff; --fg: #111111; --accent: #0d9488; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: var(--bg); color: var(--fg);
    font-family: system-ui, -apple-system, sans-serif;
    overflow: hidden;
  }
  #root {
    display: flex; flex-direction: column; width: 100%; height: 100%; overflow: hidden;
  }
  #scroller {
    flex: 1; min-height: 0; overflow: auto; -webkit-overflow-scrolling: touch;
    padding: 8px;
  }
  #pages {
    display: flex; flex-direction: column; align-items: center; gap: 12px;
    min-width: 100%; width: fit-content; margin: 0 auto;
  }
  .page-slot {
    position: relative; background: #ffffff;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.14);
    border-radius: 2px; overflow: hidden; flex-shrink: 0;
  }
  .page-placeholder {
    position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
    font-size: 13px; color: #666666; background: #f8f9fa;
  }
  #toolbar {
    display: flex; justify-content: space-between; align-items: center;
    padding: 6px 10px; gap: 8px; background: var(--bg); color: var(--fg);
    border-top: 1px solid rgba(128, 128, 128, 0.25); flex-shrink: 0;
  }
  #toolbar[hidden] { display: none; }
  #toolbar button {
    min-height: 40px; min-width: 78px; padding: 0 12px;
    border-radius: 8px; border: 1px solid rgba(128, 128, 128, 0.45);
    background: var(--bg); color: var(--fg); font-size: 14px; font-weight: 600;
  }
  #toolbar button:disabled { opacity: 0.4; }
  #pageLabel { font-size: 13px; font-weight: 600; }
</style>
<script>${viewerScript}</script>
</head>
<body>
<div id="root">
  <div id="scroller"><div id="pages"></div></div>
  <div id="toolbar" hidden>
    <button id="prevBtn" type="button">Previous</button>
    <span id="pageLabel" aria-live="polite">1 / 1</span>
    <button id="nextBtn" type="button">Next</button>
  </div>
</div>
<script type="module">
${workerCode}
</script>
<script type="module">
${pdfCode}
globalThis.__elivoPdfjs = { getDocument };
if (typeof globalThis.__elivoBootPdfViewer === 'function') globalThis.__elivoBootPdfViewer();
</script>
</body>
</html>
`;

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, html, 'utf8');
console.log(`Generated ${path.relative(root, outPath)} (${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB)`);
