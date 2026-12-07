"use client";

import { LOOKUP_BATCH_SIZE } from "@/lib/types";
import { AMAZON_FILE_ROWS, exportableCount, regalSearchLink } from "@/lib/spreadsheet";
import { useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  LoaderCircle,
  RotateCw,
  SearchX,
} from "lucide-react";
import type { LookupProgress, ProductResult } from "@/lib/types";

interface ResultsPanelProps {
  results: ProductResult[];
  hasRun: boolean;
  isRunning: boolean;
  isRetryingErrors: boolean;
  retryableErrorCount: number;
  progress: LookupProgress;
  onCancel: () => void;
  onRetryErrors: () => void;
  onDownloadCsv: () => void;
  onDownloadXlsx: () => void;
  onDownloadPart?: (part: number) => void;
  onDownloadMissing?: () => void;
}

function statusText(status: ProductResult["status"]): string {
  switch (status) {
    case "matched":
      return "Found";
    case "not-found":
      return "No match";
    case "invalid":
      return "Invalid EAN";
    case "error":
      return "Lookup error";
    default:
      return "Waiting";
  }
}

export function ResultsPanel({
  results,
  hasRun,
  isRunning,
  isRetryingErrors,
  retryableErrorCount,
  progress,
  onCancel,
  onRetryErrors,
  onDownloadCsv,
  onDownloadXlsx,
  onDownloadPart,
  onDownloadMissing,
}: ResultsPanelProps) {
  const [view, setView] = useState<"all" | "missing">("all");
  const matched = results.filter((item) => item.status === "matched").length;
  const notFound = results.filter((item) => item.status === "not-found").length;
  const needsReview = results.filter((item) => ["invalid", "error", "pending"].includes(item.status)).length;
  const missingRows = results.filter((item) => item.status === "not-found" || item.status === "error");
  const showMissing = view === "missing" && missingRows.length > 0;
  const visibleResults = showMissing ? missingRows.slice(0, 1000) : results.slice(0, 60);

  const checkedCount = results.filter((r) => r.status !== "pending").length;
  const exportCount = exportableCount(results);
  const partial = checkedCount < results.length;
  return (
    <section className="results-section" aria-labelledby="results-heading" aria-live="polite">
      <div className="results-heading-row">
        <div>
          <p className="section-kicker">02 / Product matches</p>
          <h2 id="results-heading">Your results</h2>
        </div>
        {hasRun && exportCount > 0 ? (
          <div className={`export-actions${retryableErrorCount > 0 ? " export-actions-with-retry" : ""}`}>
            {partial ? <span className="export-partial">{checkedCount.toLocaleString()} of {results.length.toLocaleString()} checked so far</span> : null}
            {retryableErrorCount > 0 && !isRunning ? (
              <button
                type="button"
                className="secondary-button"
                onClick={onRetryErrors}
                aria-label={`Retry ${retryableErrorCount} lookup ${retryableErrorCount === 1 ? "error" : "errors"}`}
                title="Retry failed lookups"
              >
                <RotateCw size={15} aria-hidden="true" />
                Retry ({retryableErrorCount})
              </button>
            ) : null}
            <button type="button" className="secondary-button" onClick={onDownloadCsv}>
              <Download size={16} /> CSV ({exportCount.toLocaleString()})
            </button>
            <button type="button" className="primary-button export-button" onClick={onDownloadXlsx}>
              <Download size={16} /> Excel workbook ({exportCount.toLocaleString()})
            </button>
          </div>
        ) : null}
      </div>
      {hasRun && onDownloadPart && exportCount > AMAZON_FILE_ROWS ? (
        <div className="export-actions export-parts">
          <span className="export-partial">For the Amazon page (up to {AMAZON_FILE_ROWS.toLocaleString()} products per file):</span>
          {Array.from({ length: Math.ceil(exportCount / AMAZON_FILE_ROWS) }, (_, i) => (
            <button key={i} type="button" className="secondary-button" onClick={() => onDownloadPart(i + 1)}>
              <Download size={15} /> Part {i + 1} · rows {(i * AMAZON_FILE_ROWS + 1).toLocaleString()}–{Math.min(exportCount, (i + 1) * AMAZON_FILE_ROWS).toLocaleString()} (CSV)
            </button>
          ))}
        </div>
      ) : null}

      {isRunning ? (
        <div className="progress-card" role="status">
          <div className="progress-topline">
            <div className="progress-title-wrap">
              <span className="progress-spinner" aria-hidden="true"><LoaderCircle size={17} /></span>
              <div>
                <strong>{isRetryingErrors ? "Retrying lookup errors" : "Checking Regal Sales"}</strong>
                <span>
                  Batch {Math.min(Math.floor(progress.completed / LOOKUP_BATCH_SIZE) + 1, Math.max(1, Math.ceil(progress.total / LOOKUP_BATCH_SIZE)))} of {Math.max(1, Math.ceil(progress.total / LOOKUP_BATCH_SIZE))}
                  {" · "}{progress.completed.toLocaleString()} of {progress.total.toLocaleString()} EANs checked
                  {progress.total - progress.completed > 1 ? ` · about ${Math.ceil(((progress.total - progress.completed) * 10) / 60)} min left` : ""}
                  {progress.currentEan ? ` · ${progress.currentEan}` : ""}
                </span>
              </div>
            </div>
            <button type="button" className="text-button" onClick={onCancel}>Stop lookup</button>
          </div>
          <div
            className="progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.completed}
            aria-label="EAN lookup progress"
          >
            <span style={{ width: `${progress.total ? (progress.completed / progress.total) * 100 : 0}%` }} />
          </div>
          <p className="progress-footnote">
            {progress.cooldownSeconds > 0
              ? `Respecting Regal Sales’ crawl delay · next search in ${progress.cooldownSeconds}s`
              : "Searching the public product catalogue…"}
          </p>
        </div>
      ) : null}

      {!hasRun ? (
        <div className="results-empty">
          <span className="empty-icon" aria-hidden="true"><ImageIcon size={21} /></span>
          <div>
            <strong>Product details will appear here</strong>
            <p>Upload a list, choose the EAN column, then start matching.</p>
          </div>
        </div>
      ) : results.length === 0 ? (
        <div className="results-empty">
          <span className="empty-icon" aria-hidden="true"><SearchX size={21} /></span>
          <div>
            <strong>No rows to show</strong>
            <p>Check the selected EAN column and try again.</p>
          </div>
        </div>
      ) : (
        <>
          <div className="result-stats" aria-label="Lookup summary">
            <div className="result-stat stat-found">
              <span className="stat-icon"><CheckCircle2 size={15} /></span>
              <span><strong>{matched}</strong><small>Found</small></span>
            </div>
            <div className="result-stat stat-missing">
              <span className="stat-icon"><SearchX size={15} /></span>
              <span><strong>{notFound}</strong><small>Not on Regal (left out of downloads)</small></span>
            </div>
            <div className="result-stat stat-review">
              <span className="stat-icon"><AlertCircle size={15} /></span>
              <span><strong>{needsReview}</strong><small>Needs review</small></span>
            </div>
            <p className="result-count">{results.length} {results.length === 1 ? "row" : "rows"} in this file</p>
          </div>

          {missingRows.length ? (
            <div className="export-actions export-parts">
              <button type="button" className="secondary-button" aria-pressed={!showMissing} onClick={() => setView("all")}>All rows</button>
              <button type="button" className="secondary-button" aria-pressed={showMissing} onClick={() => setView("missing")} title="Products in your list that Regal's site did not return: each has a link to check by hand">
                <SearchX size={15} /> Not on Regal — check by hand ({missingRows.length})
              </button>
              {onDownloadMissing ? (
                <button type="button" className="secondary-button" onClick={onDownloadMissing}><Download size={15} /> Not-on-Regal list with links (CSV)</button>
              ) : null}
            </div>
          ) : null}

          <div className="table-scroll">
            <table className="results-table">
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col">EAN</th>
                  <th scope="col">Pack</th>
                  <th scope="col">Size</th>
                  <th scope="col">Image URL</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {visibleResults.map((result, index) => (
                  <tr key={`${result.rowNumber}-${index}`}>
                    <td className="product-cell">
                      <span className="product-thumb">
                        {result.imageUrl ? (
                          // Regal Sales hosts the returned catalogue images; the adjacent title carries the product name.
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={result.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
                        ) : (
                          <ImageIcon size={17} aria-hidden="true" />
                        )}
                      </span>
                      <span className="product-name-wrap">
                        {result.productUrl && result.title ? (
                          <a className="product-name" href={result.productUrl} target="_blank" rel="noreferrer">
                            {result.title}<ArrowUpRight size={13} aria-hidden="true" />
                          </a>
                        ) : result.status === "error" || result.status === "not-found" ? (
                          <>
                            <span className="product-name">{result.title || "No title in your file"}</span>
                            <a className="row-note" href={regalSearchLink(result.ean)} target="_blank" rel="noreferrer" title="Check this EAN on regalsales.co.uk by hand">
                              Check on regalsales.co.uk<ArrowUpRight size={12} aria-hidden="true" />
                            </a>
                          </>
                        ) : (
                          <span className="product-name">{result.title || "—"}</span>
                        )}
                        {result.note ? <small className="row-note">{result.note}</small> : null}
                      </span>
                    </td>
                    <td><code className="ean-value">{result.ean || "—"}</code></td>
                    <td>{result.pack || "—"}</td>
                    <td>{result.size || "—"}</td>
                    <td>
                      {result.imageUrl ? (
                        <a className="image-url" href={result.imageUrl} target="_blank" rel="noreferrer" title={result.imageUrl}>
                          {result.imageUrl}
                        </a>
                      ) : "—"}
                    </td>
                    <td><span className={`status-pill status-${result.status}`}>{statusText(result.status)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(showMissing ? missingRows.length : results.length) > visibleResults.length ? (
            <p className="table-limit-note">{showMissing ? `Showing the first ${visibleResults.length} of ${missingRows.length} not-on-Regal rows. The CSV list has them all.` : `Showing the first ${visibleResults.length} rows. All rows are included in your export.`}</p>
          ) : null}
          <p className="results-disclaimer">
            Product images are from Regal Sales; descriptions, pack and size are from your uploaded file. Verify product details before using them commercially.
          </p>
        </>
      )}
    </section>
  );
}
