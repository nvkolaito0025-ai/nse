/* Unified Bridge for iOS Native WKWebView (Swift) & iOS Safari PWA */
(function (global) {
  'use strict';

  const hasSwiftHandler = Boolean(
    global.webkit &&
    global.webkit.messageHandlers &&
    global.webkit.messageHandlers.iosBridge
  );

  // When running inside the native Swift WKWebView, window.__iosInitialState is injected at document start
  if (hasSwiftHandler && !global.AndroidBridge) {
    global.AndroidBridge = {
      loadState: function () {
        return typeof global.__iosInitialState === 'string' ? global.__iosInitialState : '';
      },
      saveState: function (json) {
        try {
          global.__iosInitialState = json;
          global.webkit.messageHandlers.iosBridge.postMessage({ action: 'saveState', json: json });
          return true;
        } catch (e) { return false; }
      },
      setThemeBars: function (hexColor, isDark) {
        try {
          global.webkit.messageHandlers.iosBridge.postMessage({ action: 'setThemeBars', hex: hexColor, isDark: Boolean(isDark) });
        } catch (e) {}
      },
      showToast: function (message) {
        try {
          global.webkit.messageHandlers.iosBridge.postMessage({ action: 'toast', message: String(message || '') });
        } catch (e) {}
      },
      vibrate: function () {
        try {
          global.webkit.messageHandlers.iosBridge.postMessage({ action: 'vibrate' });
        } catch (e) {}
      },
      exportFile: function (fileName, content, mimeType) {
        try {
          global.webkit.messageHandlers.iosBridge.postMessage({
            action: 'exportFile',
            fileName: String(fileName || 'export.txt'),
            content: String(content || ''),
            mimeType: String(mimeType || 'text/plain')
          });
          return true;
        } catch (e) { return false; }
      },
      shareText: function (text, prefer) {
        try {
          global.webkit.messageHandlers.iosBridge.postMessage({
            action: 'shareText',
            text: String(text || ''),
            prefer: String(prefer || '')
          });
        } catch (e) {}
      },
      printHtml: function (htmlContent, jobTitle) {
        try {
          global.webkit.messageHandlers.iosBridge.postMessage({
            action: 'printHtml',
            html: String(htmlContent || ''),
            title: String(jobTitle || 'Comprobante')
          });
        } catch (e) {}
      }
    };
  } else if (!hasSwiftHandler && !global.AndroidBridge) {
    // Running as iOS Safari PWA (standalone or browser)
    global.AndroidBridge = {
      loadState: function () { return ''; },
      saveState: function () { return true; },
      setThemeBars: function (hexColor) {
        try {
          const meta = document.querySelector('meta[name="theme-color"]');
          if (meta) meta.setAttribute('content', hexColor);
        } catch (e) {}
      },
      vibrate: function () {
        try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) {}
      },
      shareText: function (text, prefer) {
        const msg = String(text || '');
        if (prefer === 'whatsapp') {
          const waUrl = 'https://wa.me/?text=' + encodeURIComponent(msg);
          const opened = global.open(waUrl, '_blank');
          if (opened) return;
        }
        if (navigator.share) {
          navigator.share({ text: msg }).catch(() => {});
        } else if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(msg).catch(() => {});
        }
      },
      exportFile: function (fileName, content, mimeType) {
        const bom = String(fileName).toLowerCase().endsWith('.csv') ? '\uFEFF' : '';
        const blob = new Blob([bom + content], { type: (mimeType || 'text/plain') + ';charset=utf-8' });
        const file = (typeof File !== 'undefined') ? new File([blob], fileName, { type: blob.type }) : null;
        if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: fileName }).catch(() => {});
          return true;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 300);
        return true;
      },
      printHtml: function (htmlContent) {
        const w = global.open('', '_blank');
        if (w) {
          w.document.write(htmlContent);
          w.document.close();
          setTimeout(() => { try { w.focus(); w.print(); } catch (e) {} }, 250);
        }
      }
    };
  }

  // Register Service Worker only on HTTP/HTTPS (PWA mode)
  if (!hasSwiftHandler && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    global.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    });
  }
})(window);
