// Product Finder service worker: opens (or reuses) an amazon.co.uk tab, injects the search runner into it,
// polls its progress every few seconds and forwards new results to the FinderApp tab that started the run.
importScripts("runner.js", "brands.js");

const POSTCODE = "EC1A 1BB";
let run = null; // {pageTab, amazonTab, sent, total, startedAt, state}

async function save() { await chrome.storage.session.set({ run }); }
async function load() { if (!run) run = (await chrome.storage.session.get("run")).run || null; return run; }

// Resolves true when the tab has finished loading, false after `ms` (never waits forever: a service worker that waits
// too long is shut down by Chrome and the page gets "message channel closed" - the 3 Dec 2026 bug).
function waitComplete(tabId, ms = 20000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => { if (done) return; done = true; chrome.tabs.onUpdated.removeListener(check); clearTimeout(timer); resolve(ok); };
    const check = (id, info) => { if (id === tabId && info.status === "complete") finish(true); };
    const timer = setTimeout(() => finish(false), ms);
    chrome.tabs.onUpdated.addListener(check);
    chrome.tabs.get(tabId).then((t) => { if (t.status === "complete" && !t.discarded) finish(true); }).catch(() => finish(false));
  });
}

async function amazonTab() {
  const START = "https://www.amazon.co.uk/s?k=finder";
  const tabs = await chrome.tabs.query({ url: "https://www.amazon.co.uk/*" });
  // Reuse the extension's own pinned search tab (or one opened at its start URL), never the user's shopping tabs.
  let tab = tabs.find((t) => t.pinned || /[?&]k=finder(&|$)/.test(t.url || "")) || null;
  if (!tab) tab = await chrome.tabs.create({ url: START, active: false, pinned: true });
  await chrome.tabs.update(tab.id, { autoDiscardable: false });
  // A tab Chrome put to sleep (Memory Saver, after a restart) never finishes loading by itself: wake it up.
  if (tab.discarded || tab.status === "unloaded") await chrome.tabs.reload(tab.id).catch(() => {});
  if (await waitComplete(tab.id, 20000)) return tab.id;
  await chrome.tabs.update(tab.id, { url: START }).catch(() => {});
  if (await waitComplete(tab.id, 25000)) return tab.id;
  throw new Error("amazon.co.uk did not load in the pinned Amazon tab within 45 seconds. Check that Amazon opens in Chrome (internet, no sign-in or check page), then press Start again");
}

// A run saved as "running" whose Amazon tab no longer has a live search (tab closed, Chrome restarted) is over.
async function runIsLive() {
  if (!run || run.state !== "running") return false;
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: run.amazonTab }, world: "MAIN", func: () => (window.__finder && window.__finder.state) || "" });
    return !!res && res.result === "running";
  } catch { return false; }
}

const send = (tabId, msg) => chrome.tabs.sendMessage(tabId, msg).catch(() => {});

async function poll() {
  await load();
  if (!run || run.state !== "running") return;
  let snap = null;
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: run.amazonTab }, world: "MAIN",
      func: (from) => {
        const F = window.__finder;
        if (!F) return null;
        return { state: F.state, done: F.done, total: F.total, requests: F.requests, error: F.error, deliver: F.deliver,
          current: F.current || "", currentRow: F.currentRow || 0, activity: F.activity || "", waitUntil: F.waitUntil || 0,
          results: F.results.slice(from) };
      },
      args: [run.sent],
    });
    snap = res && res.result;
  } catch (e) {
    snap = { state: "error", error: "The Amazon tab was closed or reloaded: " + (e.message || e), results: [] };
  }
  if (!snap) snap = { state: "error", error: "The search stopped: the Amazon tab was reloaded.", results: [] };
  if (snap.results.length) {
    run.sent += snap.results.length;
    await send(run.pageTab, { type: "FINDER_RESULTS", results: snap.results });
  }
  await send(run.pageTab, { type: "FINDER_PROGRESS", state: snap.state, done: snap.done ?? run.sent, total: run.total,
    requests: snap.requests, error: snap.error, deliver: snap.deliver, current: snap.current,
    currentRow: snap.currentRow, activity: snap.activity, waitUntil: snap.waitUntil });
  if (snap.state !== "running") { run.state = snap.state; }
  await save();
  if (run.state === "running") setTimeout(poll, 2000); // 2 s: the page shows the current step
}

async function start(msg, sender) {
  await load();
  if (await runIsLive()) return { type: "FINDER_PROGRESS", state: "running", done: run.sent, total: run.total, error: "A search is already running in this Chrome." };
  const products = Array.isArray(msg.products) ? msg.products.slice(0, 2000) : [];
  if (!products.length) return { type: "FINDER_ERROR", error: "No products to search." };
  const amazon = await amazonTab();
  const [res] = await chrome.scripting.executeScript({
    target: { tabId: amazon }, world: "MAIN", func: finderRun,
    args: [products, FINDER_BRANDS, { postcode: POSTCODE, gapMs: 3000, maxPages: 20 }],
  });
  run = { pageTab: sender.tab.id, amazonTab: amazon, sent: 0, total: products.length, startedAt: Date.now(), state: "running" };
  await save();
  setTimeout(poll, 3000);
  return { type: "FINDER_PROGRESS", state: "running", done: 0, total: products.length, note: res && res.result };
}

async function stop() {
  await load();
  if (!run) return { type: "FINDER_PROGRESS", state: "idle" };
  try {
    await chrome.scripting.executeScript({ target: { tabId: run.amazonTab }, world: "MAIN", func: () => { if (window.__finder) window.__finder.stop = true; } });
  } catch {}
  return { type: "FINDER_PROGRESS", state: "stopping", done: run.sent, total: run.total };
}

async function details(msg) {
  const asins = (Array.isArray(msg.asins) ? msg.asins : []).filter((a) => /^[A-Z0-9]{10}$/.test(a)).slice(0, 20);
  const tab = await amazonTab();
  const [res] = await chrome.scripting.executeScript({ target: { tabId: tab }, world: "MAIN", func: finderDetails, args: [asins] });
  return { type: "FINDER_DETAILS", requestId: msg.requestId, details: (res && res.result) || {} };
}

// Chrome stops an idle service worker after about 30 s, even while it waits for the Amazon tab to load; a stopped
// worker drops the page's message ("message channel closed before a response was received", 7 Dec 2026 after a fresh
// install). A cheap extension call every 20 s keeps it awake while a start is in progress.
async function keepAwake(work) {
  const t = setInterval(() => { chrome.runtime.getPlatformInfo().catch(() => {}); }, 20000);
  try { return await work; } finally { clearInterval(t); }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.source !== "finder-page") return false;
  // Start: answer the page at once and report the outcome as a message to its tab, so a slow Amazon tab can never
  // leave the page waiting on a closed channel.
  if (msg.type === "FINDER_START") {
    const tabId = sender.tab && sender.tab.id;
    keepAwake(start(msg, sender)).then(
      (r) => { if (tabId != null && r) send(tabId, r); },
      (e) => { if (tabId != null) send(tabId, { type: "FINDER_ERROR", error: String(e && e.message || e) }); },
    );
    reply(null);
    return false;
  }
  const job = msg.type === "FINDER_STOP" ? stop()
    : msg.type === "FINDER_DETAILS" ? details(msg)
    : load().then(() => ({ type: "FINDER_PROGRESS", state: run ? run.state : "idle", done: run ? run.sent : 0, total: run ? run.total : 0 }));
  keepAwake(job).then(reply, (e) => reply({ type: "FINDER_ERROR", error: String(e && e.message || e) }));
  return true;
});

// Resume polling if Chrome restarted the service worker during a run.
load().then(() => { if (run && run.state === "running") setTimeout(poll, 2000); });
