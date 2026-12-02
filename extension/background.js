// Product Finder service worker: opens (or reuses) an amazon.co.uk tab, injects the search runner into it,
// polls its progress every few seconds and forwards new results to the FinderApp tab that started the run.
importScripts("runner.js", "brands.js");

const POSTCODE = "EC1A 1BB";
let run = null; // {pageTab, amazonTab, sent, total, startedAt, state}

async function save() { await chrome.storage.session.set({ run }); }
async function load() { if (!run) run = (await chrome.storage.session.get("run")).run || null; return run; }

function waitComplete(tabId) {
  return new Promise((resolve) => {
    const check = (id, info) => { if (id === tabId && info.status === "complete") { chrome.tabs.onUpdated.removeListener(check); resolve(); } };
    chrome.tabs.onUpdated.addListener(check);
    chrome.tabs.get(tabId).then((t) => { if (t.status === "complete") { chrome.tabs.onUpdated.removeListener(check); resolve(); } }).catch(() => {});
  });
}

async function amazonTab() {
  const tabs = await chrome.tabs.query({ url: "https://www.amazon.co.uk/*" });
  // Reuse the extension's own pinned search tab (or one opened at its start URL), never the user's shopping tabs.
  let tab = tabs.find((t) => t.pinned || /[?&]k=finder(&|$)/.test(t.url || "")) || null;
  if (!tab) tab = await chrome.tabs.create({ url: "https://www.amazon.co.uk/s?k=finder", active: false, pinned: true });
  await chrome.tabs.update(tab.id, { autoDiscardable: false });
  await waitComplete(tab.id);
  return tab.id;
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
          current: F.current || "", results: F.results.slice(from) };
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
    requests: snap.requests, error: snap.error, deliver: snap.deliver, current: snap.current });
  if (snap.state !== "running") { run.state = snap.state; }
  await save();
  if (run.state === "running") setTimeout(poll, 4000);
}

async function start(msg, sender) {
  await load();
  if (run && run.state === "running") return { type: "FINDER_PROGRESS", state: "running", done: run.sent, total: run.total, error: "A search is already running in this Chrome." };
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

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.source !== "finder-page") return false;
  const job = msg.type === "FINDER_START" ? start(msg, sender) : msg.type === "FINDER_STOP" ? stop()
    : msg.type === "FINDER_DETAILS" ? details(msg)
    : load().then(() => ({ type: "FINDER_PROGRESS", state: run ? run.state : "idle", done: run ? run.sent : 0, total: run ? run.total : 0 }));
  job.then(reply, (e) => reply({ type: "FINDER_ERROR", error: String(e && e.message || e) }));
  return true;
});

// Resume polling if Chrome restarted the service worker during a run.
load().then(() => { if (run && run.state === "running") setTimeout(poll, 2000); });
