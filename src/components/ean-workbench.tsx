"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock3, ShieldCheck, Sparkles } from "lucide-react";
import { ResultsPanel } from "@/components/results-panel";
import { ToolNavigation } from "@/components/tool-navigation";
import { UploadPanel } from "@/components/upload-panel";
import { SavedFiles } from "@/components/saved-files";
import { loadFile, reportProgress, saveFile, type SavedFile } from "@/lib/saved-files";
import { downloadCsv, downloadNotFoundCsv, downloadXlsx, normalizeEan, parseSpreadsheet } from "@/lib/spreadsheet";
import type { LookupProgress, LookupResult, ParsedSource, ProductResult } from "@/lib/types";
import { loadRegalSheet, resultFromSheet, sheetRowFor, type RegalSheetIndex } from "@/lib/regal-sheet";

const SHEET_PARALLEL = 4; // price-sheet EANs: only their photo is loaded, a few at a time

// EANs looked up before (kept in Neon on the server): one request for the whole file, no Regal search.
async function savedLookups(eans: string[]): Promise<LookupResult[]> {
  const out: LookupResult[] = [];
  for (let i = 0; i < eans.length; i += 2000) {
    try {
      const r = await fetch("/api/lookup/cached", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "get", eans: eans.slice(i, i + 2000) }) });
      const d = (await r.json()) as { ok?: boolean; results?: LookupResult[] };
      if (d.ok && d.results) out.push(...d.results);
    } catch { /* not available: those EANs are looked up as before */ }
  }
  return out;
}

function keepLookups(results: LookupResult[]): void {
  if (!results.length) return;
  void fetch("/api/lookup/cached", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "put", results }) }).catch(() => {});
}

const emptyProgress: LookupProgress = {
  completed: 0,
  total: 0,
  currentEan: "",
  cooldownSeconds: 0,
};

function waitFor(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Lookup stopped", "AbortError"));
      return;
    }
    const timeout = window.setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    const abort = () => {
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      reject(new DOMException("Lookup stopped", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
  });
}

async function lookupEan(
  ean: string,
  signal: AbortSignal,
  onCooldown: (seconds: number) => void,
): Promise<LookupResult> {
  while (!signal.aborted) {
    const response = await fetch("/api/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ean }),
      signal,
    });
    const payload = (await response.json().catch(() => null)) as
      | { result?: LookupResult; error?: string; retryAfterSeconds?: number }
      | null;

    if (response.status === 429) {
      const retryAfter = Math.max(
        1,
        Number(response.headers.get("Retry-After")) || Number(payload?.retryAfterSeconds) || 10,
      );
      for (let remaining = retryAfter; remaining > 0; remaining -= 1) {
        onCooldown(remaining);
        await waitFor(1_000, signal);
      }
      onCooldown(0);
      continue;
    }

    if (!response.ok || !payload?.result) {
      throw new Error(payload?.error || "The product lookup could not be completed.");
    }
    return payload.result;
  }

  throw new DOMException("Lookup stopped", "AbortError");
}

function makeRows(
  source: ParsedSource,
  resultsByEan: Map<string, LookupResult>,
  keepPending: boolean,
): ProductResult[] {
  const titleColumnIndex = source.headers.findIndex((header) =>
    /^(description|product(?: name)?|item(?: name)?|name)$/i.test(header.trim()),
  );
  const packColumnIndex = source.headers.findIndex((header) => header.trim().toLowerCase() === "pack");
  const sizeColumnIndex = source.headers.findIndex((header) => header.trim().toLowerCase() === "size");

  return source.rows.map((row, index) => {
    const rawEan = row[source.eanColumnIndex]?.trim() ?? "";
    const normalizedEan = normalizeEan(rawEan);
    const title = titleColumnIndex >= 0 ? row[titleColumnIndex]?.trim() ?? "" : "";
    const pack = packColumnIndex >= 0 ? row[packColumnIndex]?.trim() ?? "" : "";
    const size = sizeColumnIndex >= 0 ? row[sizeColumnIndex]?.trim() ?? "" : "";

    if (!normalizedEan) {
      return {
        rowNumber: index + 1,
        ean: rawEan,
        imageUrl: "",
        title,
        pack,
        size,
        productUrl: "",
        status: "invalid",
        note: rawEan ? "Use 8–14 digits" : "EAN cell is empty",
      };
    }

    const match = resultsByEan.get(normalizedEan);
    if (match) return { ...match, rowNumber: index + 1, title, pack, size };

    return {
      rowNumber: index + 1,
      ean: normalizedEan,
      imageUrl: "",
      title,
      pack,
      size,
      productUrl: "",
      status: keepPending ? "pending" : "not-found",
      note: keepPending ? undefined : "",
    };
  });
}

function formatDuration(seconds: number): string {
  if (seconds < 90) return `${seconds} seconds`;
  const h = Math.floor(seconds / 3600), m = Math.round((seconds % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

export function EanWorkbench({ buildVersion }: { buildVersion: string }) {
  const [source, setSource] = useState<ParsedSource | null>(null);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isRetryingErrors, setIsRetryingErrors] = useState(false);
  const [hasRun, setHasRun] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [results, setResults] = useState<ProductResult[]>([]);
  // Saved uploads (owner, 9 Dec 2026): kept so a list is opened again instead of uploaded again
  const [fileId, setFileId] = useState("");
  const [filesTick, setFilesTick] = useState(0);
  useEffect(() => {
    if (!fileId || !results.length) return;
    const searched = results.filter((r) => r.status !== "pending").length;
    const t = window.setTimeout(() => reportProgress(fileId, searched, results.length), 4000);
    return () => window.clearTimeout(t);
  }, [fileId, results]);
  const [progress, setProgress] = useState<LookupProgress>(emptyProgress);
  const controllerRef = useRef<AbortController | null>(null);
  const [sheet, setSheet] = useState<RegalSheetIndex>(new Map());
  const [prepNote, setPrepNote] = useState("");
  useEffect(() => { void loadRegalSheet().then(setSheet); }, []);

  async function handleFile(file: File) {
    setErrorMessage("");
    setPrepNote("");
    setResults([]);
    setHasRun(false);
    setSource(null);
    setUploadedFile(null);
    setProgress(emptyProgress);
    setIsParsing(true);
    try {
      const parsed = await parseSpreadsheet(file);
      setSource(parsed);
      setUploadedFile(file);
      void saveFile("regal", parsed).then((id) => { setFileId(id); setFilesTick((t) => t + 1); });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "This file could not be read.");
    } finally {
      setIsParsing(false);
    }
  }

  async function openSavedFile(f: SavedFile) {
    setErrorMessage("");
    setPrepNote("");
    setResults([]);
    setHasRun(false);
    setProgress(emptyProgress);
    setIsParsing(true);
    try {
      const parsed = await loadFile(f.id);
      if (!parsed) { setErrorMessage("That file could not be opened."); return; }
      setSource(parsed);
      setUploadedFile(null);
      setFileId(f.id);
    } finally { setIsParsing(false); }
  }

  function clearFile() {
    controllerRef.current?.abort();
    setIsRunning(false);
    setSource(null);
    setUploadedFile(null);
    setFileId("");
    setResults([]);
    setHasRun(false);
    setErrorMessage("");
    setProgress(emptyProgress);
  }

  function changeColumn(index: number) {
    if (!source) return;
    setSource({ ...source, eanColumnIndex: index });
    setResults([]);
    setHasRun(false);
    setErrorMessage("");
  }

  async function runLookupBatch(
    currentSource: ParsedSource,
    eans: string[],
    resultsByEan: Map<string, LookupResult>,
    retryingErrors = false,
  ) {
    const controller = new AbortController();
    controllerRef.current = controller;
    setHasRun(true);
    setIsRunning(true);
    setIsRetryingErrors(retryingErrors);
    setProgress({ completed: 0, total: eans.length, currentEan: "", cooldownSeconds: 0 });
    setResults(makeRows(currentSource, resultsByEan, true));

    try {
      // 1) EANs in the Regal price sheet: built from the sheet, only the photo is loaded (no catalogue search)
      const fromSheet = eans.filter((e) => sheetRowFor(sheet, e));
      const toSearch = eans.filter((e) => !sheetRowFor(sheet, e));
      let done = 0, pendingSave: LookupResult[] = [];
      const queue = [...fromSheet];
      const worker = async () => {
        while (queue.length && !controller.signal.aborted) {
          const ean = queue.shift() as string;
          const result = await resultFromSheet(ean, sheetRowFor(sheet, ean)!, controller.signal);
          if (controller.signal.aborted) return;
          resultsByEan.set(ean, result);
          pendingSave.push(result);
          done += 1;
          if (pendingSave.length >= 100) { keepLookups(pendingSave); pendingSave = []; }
          if (done % 10 === 0 || done === fromSheet.length) {
            setResults(makeRows(currentSource, resultsByEan, true));
            setProgress({ completed: done, total: eans.length, currentEan: "", cooldownSeconds: 0 });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(SHEET_PARALLEL, fromSheet.length) }, worker));
      keepLookups(pendingSave);
      // 2) EANs not in the sheet: searched on regalsales.co.uk at its 10-second pace
      for (let i = 0; i < toSearch.length; i += 1) {
        if (controller.signal.aborted) break;
        const ean = toSearch[i];
        const index = done + i;
        setProgress({ completed: index, total: eans.length, currentEan: ean, cooldownSeconds: 0 });

        try {
          const onCooldown = (cooldownSeconds: number) => {
            setProgress({ completed: index, total: eans.length, currentEan: ean, cooldownSeconds });
          };
          // Long runs (thousands of EANs) meet the odd slow page: one more try after 15 s before marking an error.
          let result: LookupResult;
          try {
            result = await lookupEan(ean, controller.signal, onCooldown);
          } catch (firstError) {
            if (firstError instanceof DOMException && firstError.name === "AbortError") throw firstError;
            await waitFor(15_000, controller.signal);
            result = await lookupEan(ean, controller.signal, onCooldown);
          }
          resultsByEan.set(ean, result);
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") break;
          resultsByEan.set(ean, {
            ean,
            imageUrl: "",
            title: "",
            pack: "",
            size: "",
            productUrl: "",
            status: "error",
            note: error instanceof Error ? error.message : "Lookup failed",
          });
          const detail = error instanceof Error ? error.message : "Lookup failed.";
          setErrorMessage(`Could not check ${ean}: ${detail}`);
        }

        setResults(makeRows(currentSource, resultsByEan, true));
        setProgress({ completed: index + 1, total: eans.length, currentEan: "", cooldownSeconds: 0 });
      }
    } finally {
      setIsRunning(false);
      setIsRetryingErrors(false);
      controllerRef.current = null;
      setResults(makeRows(currentSource, resultsByEan, controller.signal.aborted));
      setProgress((current) => ({ ...current, currentEan: "", cooldownSeconds: 0 }));
    }
  }

  async function startLookup() {
    if (!source || isRunning) return;
    setErrorMessage("");

    const validEans = Array.from(
      new Set(source.rows.map((row) => normalizeEan(row[source.eanColumnIndex] ?? "")).filter(Boolean)),
    ) as string[];
    if (!validEans.length) {
      setErrorMessage("No valid EANs were found in that column. Choose another column or check the file.");
      return;
    }

    // EANs looked up before are shown straight away and never searched again (owner, 7 Dec 2026)
    setPrepNote("Checking which EANs were looked up before…");
    const resultsByEan = new Map<string, LookupResult>();
    for (const r of await savedLookups(validEans)) resultsByEan.set(r.ean, r);
    const todo = validEans.filter((e) => !resultsByEan.has(e));
    const inSheet = todo.filter((e) => sheetRowFor(sheet, e)).length;
    setPrepNote(`${resultsByEan.size.toLocaleString()} EAN(s) looked up before (not checked again) · ${inSheet.toLocaleString()} found in the Regal price sheet (photo only, no search) · ${(todo.length - inSheet).toLocaleString()} to search on regalsales.co.uk.`);
    if (!todo.length) {
      setHasRun(true);
      setResults(makeRows(source, resultsByEan, false));
      return;
    }
    await runLookupBatch(source, todo, resultsByEan);
  }

  async function retryLookupErrors() {
    if (!source || isRunning) return;
    setErrorMessage("");

    const failedEans = Array.from(
      new Set(
        results
          .filter((result) => result.status === "error")
          .map((result) => normalizeEan(result.ean))
          .filter((ean): ean is string => ean !== null),
      ),
    );
    if (!failedEans.length) return;

    const resultsByEan = new Map<string, LookupResult>();
    for (const result of results) {
      if (result.status !== "matched" && result.status !== "not-found" && result.status !== "error") continue;
      resultsByEan.set(result.ean, {
        ean: result.ean,
        imageUrl: result.imageUrl,
        title: result.title,
        pack: result.pack,
        size: result.size,
        productUrl: result.productUrl,
        status: result.status,
        note: result.note,
      });
    }
    failedEans.forEach((ean) => resultsByEan.delete(ean));

    await runLookupBatch(source, failedEans, resultsByEan, true);
  }

  const uniqueEanCount = source
    ? new Set(source.rows.map((row) => normalizeEan(row[source.eanColumnIndex] ?? "")).filter(Boolean)).size
    : 0;
  const sheetEanCount = source
    ? new Set(source.rows.map((row) => normalizeEan(row[source.eanColumnIndex] ?? "")).filter((e): e is string => !!e && !!sheetRowFor(sheet, e))).size
    : 0;
  const retryableErrorCount = new Set(
    results
      .filter((result) => result.status === "error")
      .map((result) => normalizeEan(result.ean))
      .filter((ean): ean is string => ean !== null),
  ).size;

  async function handleDownloadXlsx() {
    try {
      await downloadXlsx(results, uploadedFile, source?.fileKind ?? null);
    } catch {
      setErrorMessage("The Excel workbook could not be created. Try downloading the CSV instead.");
    }
  }

  return (
    <main className="page-shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="FinderApp home">
          <span className="brand-mark" aria-hidden="true"><Sparkles size={18} strokeWidth={2.3} /></span>
          <span className="brand-name">finder<span>app</span></span>
        </Link>
        <ToolNavigation active="regal" buildVersion={buildVersion} />
      </header>

      <section className="hero" aria-labelledby="page-title">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-line" /> SIMPLE PRODUCT MATCH</p>
          <h1 id="page-title">Product details,<br /><span>matched by barcode.</span></h1>
          <p className="hero-description">
            Match EANs against Regal Sales for product images. Product descriptions, pack and size come from your uploaded spreadsheet.
          </p>
        </div>
        <div className="hero-note" aria-label="Privacy note">
          <span className="hero-note-icon"><ShieldCheck size={18} /></span>
          <span><strong>Private by design</strong><small>Your spreadsheet stays in your browser.</small></span>
        </div>
      </section>

      <section className="workbench-card" aria-label="EAN product matching workspace">
        <div className="workbench-topline">
          <div>
            <p className="section-kicker">A simple product match</p>
            <h2>Start with your spreadsheet</h2>
          </div>
          <div className="step-list" aria-label="Three-step process">
            <span className="step-item step-active"><b>1</b> Upload</span>
            <span className="step-connector" />
            <span className={`step-item${hasRun ? " step-active" : ""}`}><b>2</b> Match</span>
            <span className="step-connector" />
            <span className={`step-item${results.length && !isRunning ? " step-active" : ""}`}><b>3</b> Export</span>
          </div>
        </div>

        <SavedFiles page="regal" refreshKey={filesTick} activeId={fileId} onOpen={(f) => void openSavedFile(f)} disabled={isRunning || isParsing} />
        <UploadPanel
          source={source}
          isParsing={isParsing}
          disabled={isRunning}
          onFile={handleFile}
          onColumnChange={changeColumn}
          onClear={clearFile}
        />

        {errorMessage ? <p className="inline-error" role="alert">{errorMessage}</p> : null}

        <div className="match-options">
          <div className="crawl-note">
            <Clock3 size={17} aria-hidden="true" />
            <span>
              EANs looked up before are never searched again (they are kept in the database). EANs in the Regal price sheet need no search: their page and photo come from the sheet&apos;s product number. Only the rest are searched on regalsales.co.uk, one every 10 seconds as its robots.txt asks. If the page closes, start again with the same file: nothing already found is searched again. Rows whose EAN Regal does not have are left out of the downloads.
            </span>
          </div>
          <button
            type="button"
            className="primary-button start-button"
            onClick={startLookup}
            disabled={!source || isParsing || isRunning || uniqueEanCount === 0}
          >
            {isRunning ? "Matching…" : "Start matching"}
            {!isRunning ? <ArrowRight size={17} /> : null}
          </button>
        </div>
        {source && uniqueEanCount > 0 ? (
          <p className="run-estimate">
            {uniqueEanCount.toLocaleString()} unique {uniqueEanCount === 1 ? "EAN" : "EANs"} · {sheetEanCount.toLocaleString()} in the Regal price sheet (no search) · {(uniqueEanCount - sheetEanCount).toLocaleString()} to search, about {formatDuration(Math.max(0, uniqueEanCount - sheetEanCount) * 10)} at most (less for EANs looked up before).
          </p>
        ) : null}
        {prepNote ? <p className="run-estimate" role="status">{prepNote}</p> : null}

        <div className="section-divider" />
        <ResultsPanel
          results={results}
          hasRun={hasRun}
          isRunning={isRunning}
          isRetryingErrors={isRetryingErrors}
          retryableErrorCount={retryableErrorCount}
          progress={progress}
          onCancel={() => controllerRef.current?.abort()}
          onRetryErrors={retryLookupErrors}
          onDownloadCsv={() => downloadCsv(results, uploadedFile?.name ?? source?.fileName)}
          onDownloadXlsx={handleDownloadXlsx}
          onDownloadPart={(part) => downloadCsv(results, uploadedFile?.name ?? source?.fileName, part)}
          onDownloadMissing={() => downloadNotFoundCsv(results, uploadedFile?.name ?? source?.fileName)}
        />
      </section>

      <footer className="page-footer">
        <span>finderapp <span className="footer-separator">/</span> Product data, without the copy-paste</span>
        <span>Product images are sourced from <a href="https://regalsales.co.uk" target="_blank" rel="noreferrer">regalsales.co.uk</a>; descriptions, pack and size come from your file.</span>
      </footer>
    </main>
  );
}
