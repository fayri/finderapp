// Product Finder service worker: opens (or reuses) an amazon.co.uk tab, injects the search runner into it,
// polls its progress every few seconds and forwards new results to the FinderApp tab that started the run.
//
// Never stuck (owner, 11 Dec 2026: "No update from the Chrome extension for 756 s", 800+ products not searched):
// - every call into the Amazon tab has a time limit (a frozen or busy tab used to hold the polling for ever);
// - an alarm every 30 s and every message from the page restart the polling if Chrome stopped this worker;
// - a search that makes no progress for 3 minutes (Chrome froze or reloaded the Amazon tab, the runner died) is
//   restarted by itself: the Amazon tab is reloaded and the products not finished yet are searched again;
// - what happens is written to a log (chrome.storage.local "finderLog") the FinderApp page can read and save.
importScripts("runner.js", "brands.js");

const POSTCODE = "EC1A 1BB";
const STALL_MS = 180000; // no progress for this long = stuck
const MAX_RECOVERIES = 8;
let run = null; // {pageTab, amazonTab, products, doneRows, sent, taken, total, startedAt, state, lastProgressAt, sig, recoveries}
let polling = false, lastPollAt = 0;

async function save() { await chrome.storage.session.set({ run }); }
async function load() { if (!run) run = (await chrome.storage.session.get("run")).run || null; return run; }

// --- log -------------------------------------------------------------------------------------------------------
let logQueue = Promise.resolve();
function log(text) {
  const line = { t: Date.now(), m: String(text).slice(0, 400) };
  logQueue = logQueue.then(async () => {
    const { finderLog = [] } = await chrome.storage.local.get("finderLog");
    finderLog.push(line);
    await chrome.storage.local.set({ finderLog: finderLog.slice(-400) });
  }).catch(() => {});
  return logQueue;
}

const timeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what}: no answer in ${ms / 1000} s`)), ms))]);
const exec = (tabId, func, args = [], ms = 10000) =>
  timeout(chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func, args }), ms, "Amazon tab");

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

// The Amazon tab, answering (owner, 14 Dec 2026: "start failed: Amazon tab: no answer in 15 s" - Chrome had frozen the
// pinned tab, which looks loaded but runs nothing). A tab that does not answer in 4 s is reloaded and tried again.
async function liveAmazonTab() {
  let tab = await amazonTab();
  try { await exec(tab, () => 1, [], 4000); return tab; } catch (e) { log(`Amazon tab not answering (${String(e && e.message || e)}): reloading it`); }
  await chrome.tabs.reload(tab).catch(() => {});
  if (!(await waitComplete(tab, 30000))) tab = await amazonTab();
  try { await exec(tab, () => 1, [], 8000); return tab; } catch {
    throw new Error("the pinned Amazon tab does not answer even after a reload. Close that tab (the extension opens a new one), then press Start again");
  }
}

// A run saved as "running" whose Amazon tab no longer has a live search (tab closed, Chrome restarted) is over.

const send = (tabId, msg) => chrome.tabs.sendMessage(tabId, msg).catch(() => {});
const progressMsg = (extra) => ({ type: "FINDER_PROGRESS", done: run.sent, total: run.total, ...extra });

function keepPolling() {
  chrome.alarms.create("finder-keep", { periodInMinutes: 0.5 });
  if (!polling) setTimeout(poll, 2000);
}
// The polling stopped (worker restarted, a poll lost): start it again
function kick() {
  if (run && run.state === "running" && !polling && Date.now() - lastPollAt > 6000) { log("polling restarted"); poll(); }
}

async function poll() {
  if (polling) return;
  polling = true;
  lastPollAt = Date.now();
  try {
    await load();
    if (!run || run.state !== "running") return;
    let snap = null, problem = "";
    try {
      const [res] = await exec(run.amazonTab, (from) => {
        const F = window.__finder;
        if (!F) return null;
        return { state: F.state, done: F.done, requests: F.requests, error: F.error, deliver: F.deliver, beat: F.beat || 0,
          current: F.current || "", currentRow: F.currentRow || 0, activity: F.activity || "", waitUntil: F.waitUntil || 0,
          results: F.results.slice(from) };
      }, [run.taken || 0]);
      snap = res && res.result;
      if (!snap) problem = "the Amazon tab was reloaded (the search in it is gone)";
    } catch (e) {
      problem = String(e && e.message || e);
    }
    const now = Date.now();
    if (snap) {
      if (snap.results.length) {
        run.taken = (run.taken || 0) + snap.results.length;
        run.sent += snap.results.length;
        for (const r of snap.results) run.doneRows.push(r.row);
        await send(run.pageTab, { type: "FINDER_RESULTS", results: snap.results });
      }
      if (snap.currentRow) run.currentRow = snap.currentRow;
      const sig = `${snap.requests}|${snap.done}|${snap.activity}|${snap.waitUntil}`;
      if (sig !== run.sig || (snap.waitUntil && snap.waitUntil > now)) { run.sig = sig; run.lastProgressAt = now; }
      if (snap.state === "error") {
        log(`search error: ${snap.error}`);
        await save();
        return recover(`the search stopped with an error (${snap.error})`);
      }
      await send(run.pageTab, progressMsg({ state: snap.state, requests: snap.requests, error: snap.error, deliver: snap.deliver, current: snap.current,
        currentRow: snap.currentRow, activity: snap.activity, waitUntil: snap.waitUntil }));
      if (snap.state !== "running") {
        run.state = snap.state;
        log(`search ${snap.state}: ${run.sent} of ${run.total}${snap.error ? " · " + snap.error : ""}`);
        chrome.alarms.clear("finder-keep");
      }
    } else {
      if (!run.problemSince) { run.problemSince = now; log(`can't read the Amazon tab: ${problem}`); }
      await send(run.pageTab, progressMsg({ state: "running", current: "", activity: `Waiting for the Amazon tab (${problem})`, waitUntil: 0 }));
    }
    if (snap) run.problemSince = 0;
    await save();
    if (run.state === "running" && now - (run.lastProgressAt || run.startedAt) > STALL_MS) {
      return recover(snap ? `no progress for ${Math.round((now - run.lastProgressAt) / 1000)} s` : problem);
    }
  } catch (e) {
    log(`poll failed: ${String(e && e.message || e)}`);
  } finally {
    polling = false;
    if (run && run.state === "running") setTimeout(poll, 2000); // 2 s: the page shows the current step
  }
}

// Reload the Amazon tab and search the products not finished yet
async function recover(why) {
  run.recoveries = (run.recoveries || 0) + 1;
  log(`stuck: ${why} · restart ${run.recoveries} of ${MAX_RECOVERIES}`);
  if (run.recoveries > MAX_RECOVERIES) {
    run.state = "error";
    await save();
    chrome.alarms.clear("finder-keep");
    await send(run.pageTab, progressMsg({ state: "error", error: `The search got stuck ${MAX_RECOVERIES} times (${why}). Check the internet and that amazon.co.uk opens in Chrome, then press Resume.` }));
    return;
  }
  // Stuck twice on the same product: skip it (shown as not searched, searched again next time), so one product
  // can never hold up the whole file
  if (run.currentRow && run.currentRow === run.lastStuckRow && !run.doneRows.includes(run.currentRow)) {
    const p = run.products.find((x) => x.row === run.currentRow);
    run.doneRows.push(run.currentRow);
    run.sent += 1;
    log(`skipped row ${run.currentRow} (${p ? p.title : ""}): stuck twice on it`);
    await send(run.pageTab, { type: "FINDER_RESULTS", results: [{ row: run.currentRow, status: "error", candidates: [],
      message: `Not searched: the search got stuck twice on this product (${why}). Use Search again.` }] });
  }
  run.lastStuckRow = run.currentRow || 0;
  const done = new Set(run.doneRows);
  const rest = run.products.filter((p) => !done.has(p.row));
  if (!rest.length) { run.state = "done"; await save(); await send(run.pageTab, progressMsg({ state: "done" })); return; }
  await send(run.pageTab, progressMsg({ state: "running", current: "", activity: `The search got stuck (${why}): restarting it in the Amazon tab…`, waitUntil: 0 }));
  try {
    try { await exec(run.amazonTab, () => { if (window.__finder) window.__finder.stop = true; }, [], 3000); } catch { /* frozen: reloaded below */ }
    let tabId = run.amazonTab;
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (tab) { await chrome.tabs.reload(tabId).catch(() => {}); if (!(await waitComplete(tabId, 30000))) tabId = await amazonTab(); }
    else tabId = await amazonTab();
    const [res] = await exec(tabId, finderRun, [rest, FINDER_BRANDS, { postcode: POSTCODE, gapMs: 3000, maxPages: 20 }], 15000);
    Object.assign(run, { amazonTab: tabId, taken: 0, sig: "", lastProgressAt: Date.now(), problemSince: 0 });
    log(`restarted: ${rest.length} products left (${res && res.result})`);
  } catch (e) {
    run.lastProgressAt = Date.now() - STALL_MS + 30000; // try again in 30 s
    log(`restart failed: ${String(e && e.message || e)}`);
  }
  await save();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Stop a search still running inside the Amazon tab (owner, 23 Dec 2026: a 500-product search started before the page
// was reloaded kept running in the tab after a new Start of 101 products; its products were counted as the new ones,
// "147 of 101"). Waits up to 10 s for it to finish its current page, then reloads the tab.
async function stopTabSearch(tabId) {
  let was = false;
  try {
    const [r] = await exec(tabId, () => { const F = window.__finder; if (F && F.state === "running") { F.stop = true; return "stopping"; } return ""; }, [], 8000);
    was = !!r && r.result === "stopping";
  } catch { was = true; } // not answering: may be busy with a search, reload below
  if (!was) return;
  log("an older search was still running in the Amazon tab: stopping it before the new one");
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    try { const [r] = await exec(tabId, () => (window.__finder && window.__finder.state) || "", [], 3000); if (!r || r.result !== "running") return; } catch { /* busy */ }
  }
  await chrome.tabs.reload(tabId).catch(() => {});
  await waitComplete(tabId, 30000);
}

async function start(msg, sender) {
  await load();
  const products = Array.isArray(msg.products) ? msg.products.slice(0, 2000) : [];
  if (!products.length) return { type: "FINDER_ERROR", error: "No products to search." };
  // A new Start from the page always wins: the run before it is over (its results are no longer sent to the page)
  if (run && run.state === "running") { log(`previous search replaced by a new Start (${run.sent} of ${run.total} done)`); run.state = "stopped"; await save(); }
  const amazon = await liveAmazonTab();
  await stopTabSearch(amazon);
  const args = [products, FINDER_BRANDS, { postcode: POSTCODE, gapMs: 3000, maxPages: 20 }];
  let [res] = await exec(amazon, finderRun, args, 15000);
  if (res && res.result === "already running") { // still there: reload the tab once and start again
    await chrome.tabs.reload(amazon).catch(() => {});
    await waitComplete(amazon, 30000);
    [res] = await exec(amazon, finderRun, args, 15000);
    if (res && res.result === "already running") return { type: "FINDER_ERROR", error: "An older search is still running in the Amazon tab. Close the pinned Amazon tab, then press Start again." };
  }
  run = { pageTab: sender.tab.id, amazonTab: amazon, products, doneRows: [], sent: 0, taken: 0, total: products.length, startedAt: Date.now(),
    state: "running", lastProgressAt: Date.now(), sig: "", recoveries: 0 };
  await save();
  log(`search started: ${products.length} products (${res && res.result})`);
  keepPolling();
  return { type: "FINDER_PROGRESS", state: "running", done: 0, total: products.length, note: res && res.result };
}

async function stop() {
  await load();
  // Nothing running here: say so, so the page never waits on "Stopping" (owner, 10 Dec 2026)
  if (!run || run.state !== "running") return { type: "FINDER_PROGRESS", state: run ? run.state : "idle", done: run ? run.sent : 0, total: run ? run.total : 0 };
  log("stop pressed");
  try { await exec(run.amazonTab, () => { if (window.__finder) window.__finder.stop = true; }, [], 5000); }
  catch { // a frozen tab can't be told: end the run here
    run.state = "stopped"; await save(); chrome.alarms.clear("finder-keep");
    return { type: "FINDER_PROGRESS", state: "stopped", done: run.sent, total: run.total };
  }
  kick();
  return { type: "FINDER_PROGRESS", state: "stopping", done: run.sent, total: run.total };
}

async function details(msg) {
  const asins = (Array.isArray(msg.asins) ? msg.asins : []).filter((a) => /^[A-Z0-9]{10}$/.test(a)).slice(0, 20);
  const tab = await liveAmazonTab();
  const [res] = await exec(tab, finderDetails, [asins], 240000);
  return { type: "FINDER_DETAILS", requestId: msg.requestId, details: (res && res.result) || {} };
}

async function status() {
  await load();
  kick();
  return { type: "FINDER_PROGRESS", state: run ? run.state : "idle", done: run ? run.sent : 0, total: run ? run.total : 0, statusOnly: true };
}

async function readLog(msg) {
  const { finderLog = [] } = await chrome.storage.local.get("finderLog");
  const since = Number(msg.since) || 0;
  return { type: "FINDER_LOG", requestId: msg.requestId, lines: finderLog.filter((l) => l.t > since), version: chrome.runtime.getManifest().version };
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
      (e) => { log(`start failed: ${String(e && e.message || e)}`); if (tabId != null) send(tabId, { type: "FINDER_ERROR", error: String(e && e.message || e) }); },
    );
    reply(null);
    return false;
  }
  const job = msg.type === "FINDER_STOP" ? stop()
    : msg.type === "FINDER_DETAILS" ? details(msg)
    : msg.type === "FINDER_LOG" ? readLog(msg)
    : status();
  keepAwake(job).then(reply, (e) => reply({ type: "FINDER_ERROR", error: String(e && e.message || e) }));
  return true;
});

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name !== "finder-keep") return;
  load().then(() => { if (run && run.state === "running") kick(); else chrome.alarms.clear("finder-keep"); });
});

// Resume polling if Chrome restarted the service worker during a run.
load().then(() => { if (run && run.state === "running") { log("worker restarted during a search: polling again"); keepPolling(); } });
