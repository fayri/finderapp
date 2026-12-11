// Bridge between the FinderApp page and the extension. Only messages from this page's own window, with
// our own tag, are passed on; the extension answers with progress and results.
(() => {
  const VERSION = chrome.runtime.getManifest().version;
  const announce = () => {
    document.documentElement.dataset.finderExtension = VERSION;
    window.postMessage({ source: "finder-ext", type: "FINDER_READY", version: VERSION }, location.origin);
  };
  announce();
  document.addEventListener("DOMContentLoaded", announce);
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const m = event.data;
    if (!m || m.source !== "finder-page") return;
    if (m.type === "FINDER_PING") return announce();
    if (m.type === "FINDER_START" || m.type === "FINDER_STOP" || m.type === "FINDER_STATUS" || m.type === "FINDER_DETAILS" || m.type === "FINDER_LOG") {
      const fail = (err) => {
        const text = String((err && err.message) || err);
        // After the extension is reloaded or updated, this page's old bridge is cut off from it.
        const error = /context invalidated|Receiving end does not exist/i.test(text)
          ? "The Product Finder extension was reloaded or updated: reload this page, then press Start again." : text;
        window.postMessage({ source: "finder-ext", type: "FINDER_ERROR", error }, location.origin);
      };
      try {
        chrome.runtime.sendMessage(m).then((reply) => {
          if (reply) window.postMessage({ source: "finder-ext", ...reply }, location.origin);
        }).catch(fail);
      } catch (err) { fail(err); }
    }
  });
  chrome.runtime.onMessage.addListener((m) => {
    if (m && (m.type === "FINDER_PROGRESS" || m.type === "FINDER_RESULTS")) window.postMessage({ source: "finder-ext", ...m }, location.origin);
  });
})();
