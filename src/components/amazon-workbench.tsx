"use client";
// The React compiler rules came on for this file by themselves on 30 Dec 2026 (it could not be analysed before): old code, works as it is
/* eslint-disable react-hooks/refs, react-hooks/purity, react-hooks/preserve-manual-memoization, react-hooks/immutability, react-hooks/globals */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ToolNavigation } from "@/components/tool-navigation";
import {
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowRight,
  Check,
  Clock3,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import Papa from "papaparse";
import { brandFromTitle } from "@/lib/brand";
import { calculateProfit, ceil4, DEFAULT_PROFIT_SETTINGS, parcelCosts, parcelWeight, parseCost, parsePounds, feeByKeepa, presetFor, PRESETS, type FeePreset, type ParcelWeight, type ProfitSettings, type KeepaFee } from "@/lib/profit";

import { AmazonSingleItemTest, type SingleItem } from "@/components/amazon-single-item-test";
import type {
  AmazonMatchResponse,
  AmazonMatchRow,
  AmazonMatchStatus,
  AmazonProductInput,
  AmazonSearchCandidate,
  AmazonOfferDetailsResponse,
  OtherSizeListing,
} from "@/lib/amazon-types";
import type { LookupResult, ParsedSource } from "@/lib/types";
import { fallbackCategory } from "@/lib/amazon-categories";
import { getApiErrorMessage } from "@/lib/amazon-api-errors";
import { verifyAmazonCandidates, updateAmazonTitleMatch } from "@/lib/amazon-visual-matching";
import { columnLetter, normalizeEan, parseSpreadsheet } from "@/lib/spreadsheet";
import { lookupSummary, checkedKey, lookupChecked, markChecked } from "@/lib/checked";
import { cachedResults, dropResults, keepResults } from "@/lib/result-cache";
import { lookupAdded, removeAdded, saveAdded, type AddedMatch } from "@/lib/added-matches";
import { SavedFiles } from "@/components/saved-files";
import { release, takeNext, teamState, tellDone, type Teammate } from "@/lib/team-search";
import { browserId, loadFileInfo, reportProgress, reportReviewed, saveFileInfo, type SavedFile } from "@/lib/saved-files";
import { brandInTitle, buildVariantIndex, dictionaryReady, highlightParts, importantWords, loadDictionary, matchTitle, type TitleMatch, type VariantIndex } from "@/lib/title-match";
import { dimensionCheck, measures, sizeInText, sizeUnderstood, supplierUnit, titleHasSize, unitCheck, unitsFromSize, wholeUnits } from "@/lib/unit-size";
import { loadWeights, saveWeight, weightKey, type SavedWeight } from "@/lib/product-weight";
import { REGAL_SEARCH, codeColumn, realEan, searchLink, searchTemplate, siteHost } from "@/lib/supplier-site";
import { readTitles, aiEnabled, type AiRead, type AiStatus } from "@/lib/ai-read";
import { multipackOf, readTitle } from "@/lib/title-reader";
import { expectedKinds } from "@/lib/specs";
import { OFFER_FIELDS, TYPED, costBasis, isRegalLayout, offerMissing, prepareOffer, readOfferFile, storeOfferPhotos, typeColumn, type OfferField } from "@/lib/offer-file";
import { MAX_INFO, NOT_CHOSEN, NOT_IN_FILE, fromChoice, infoName, infoValues, loadChoice, saveChoice, type InfoColumn } from "@/lib/column-choice";
import { lengthCount, lengthPair, missedByOldReader, nTimesWord, packCountOf, packsOfSupplierCount, plainLetters, timesToX } from "@/lib/pack-count";
import { KeepaButton, KeepaPanel } from "@/components/keepa-box";
import { SalesChip, SalesStatus } from "@/components/sales-chip";
import { SellCase, type CaseListing, type CaseView } from "@/components/sell-case";
import { otherSplits, pickWays, priceFor, realOffers, waysOf } from "@/lib/sell-case";
import { hasAmazonNumber, keepaFeeAsked, keepaFeeOf, keepaPathOf, knownSales, learnFees, loadSavedFees, feesLoaded, pathKeyOf, savedFeesOf, saleNumber, salesGuess, saleTextOf, seenOnAmazon, useFeeVersion, useSalesOf, useSalesVersion } from "@/lib/sales-store";
import { AMAZON_BRAND, brandReason, isAmazonSeller, privateLabelReason, sellerName, setBrandVerdicts, setKnownBrands, soldByAmazon } from "@/lib/private-label";
import { buildAmazonProductSearchQuery, buildAmazonSearchUrl } from "@/lib/amazon-search-url";
import Image from "next/image";
import { CircleHelp, ImageOff, LoaderCircle, RotateCw, ChevronDown, ChevronUp, BadgeCheck, ShieldAlert, SearchX } from "lucide-react";

const visualLabels = {
  strong: "Strong visual match",
  possible: "Possible visual match",
  different: "Visual conflict",
  uncertain: "Visual review inconclusive",
  unavailable: "Visual review unavailable",
} as const;

const statusLabels = {
  high: "High match",
  medium: "Medium · review",
  low: "Low · review",
  "not-found": "Not found",
  blocked: "Amazon blocked",
  error: "Lookup error",
  pending: "Queued",
} as const;

function amazonSearchUrl(result: AmazonMatchRow): string {
  return buildAmazonSearchUrl(
    buildAmazonProductSearchQuery({
      brand: result.brand,
      title: result.title,
      variant: result.variant,
      imageTerms: result.imageTerms,
      size: result.size,
    }),
  );
}

function titleWithSize(title: string, size: string): string {
  const cleanTitle = title.trim();
  const cleanSize = size.trim();
  const compactTitle = cleanTitle.toLowerCase().replace(/[^a-z0-9]/g, "");
  const compactSize = cleanSize.toLowerCase().replace(/[^a-z0-9]/g, "");
  return cleanSize && !compactTitle.includes(compactSize) ? `${cleanTitle} ${cleanSize}`.trim() : cleanTitle;
}

function imageSource(src: string): string {
  try {
    const url = new URL(src);
    if (
      url.protocol === "https:" &&
      ["regalsales.co.uk", "www.regalsales.co.uk"].includes(url.hostname) &&
      url.pathname.startsWith("/product/image/")
    ) {
      return `/api/amazon/source-image?url=${encodeURIComponent(url.toString())}`;
    }
  } catch {
    return src;
  }
  return src;
}

// No size limit (owner, 17 Dec 2026: "get the complete file even with more than 10k products ... make batches
// yourself"): the extension gets the products in batches of EXTENSION_BATCH, one after another; only the file
// reader's own cap applies
const MAX_PRODUCTS_PER_RUN = 50_000;
// The extension gets at most this many products at a time (owner, 7 Dec 2026): each batch is saved before the next
// starts, so a shut-down PC or a dropped connection loses little, and Start again carries on with the rest.
const EXTENSION_BATCH = 500;
const MAX_CONCURRENT_PRODUCTS = 2;

interface ColumnMapping {
  ean: number;
  title: number | null;
  brand: number | null;
  variant: number | null;
  size: number | null;
  pack: number | null;
  image: number | null;
  cost: number | null;
  weight?: number | null;
  costIs?: "unit" | "pack"; // what the price column holds (Supplier offers: chosen by the owner)
  info?: InfoColumn[]; // extra columns shown in product info (never used for matching)
}

interface MappedProduct extends AmazonProductInput {
  rowNumber: number;
  key: string;
  category?: string;
}

interface AmazonProgress {
  completed: number;
  total: number;
  activeProducts: Array<{ key: string; title: string; stage: "label" | "brand" | "search" | "visual" }>;
}

const initialProgress: AmazonProgress = { completed: 0, total: 0, activeProducts: [] };

function detectedColumn(headers: string[], pattern: RegExp): number | null {
  const index = headers.findIndex((header) => pattern.test(header.trim()));
  return index >= 0 ? index : null;
}

function initialMapping(source: ParsedSource): ColumnMapping {
  return {
    ean: source.eanColumnIndex,
    title: detectedColumn(source.headers, /description|product\s*name|item\s*name|title|^name$/i),
    brand: detectedColumn(source.headers, /^brand$|manufacturer/i),
    variant: detectedColumn(source.headers, /variant|flavou?r|scent|colour|color/i),
    size: detectedColumn(source.headers, /^size$|volume|weight|net\s*content/i),
    pack: detectedColumn(source.headers, /^pack$|pack\s*size|case\s*qty/i),
    image: detectedColumn(source.headers, /image|picture|photo|img/i),
    weight: detectedColumn(source.headers, /^weight/i),
    cost: detectedColumn(source.headers, /sterling\s*price|case\s*price|pack\s*price/i) ?? detectedColumn(source.headers, /^cost|unit\s*cost|cost\s*price|sterling\s*unit|piece\s*price|^price$|unit\s*price/i),
  };
}


// Supplier offers: the columns still to be chosen by the owner (nothing is searched or loaded before that)
function toChoose(map: ColumnMapping): string[] {
  return [map.title === null ? "Product title" : "", map.cost === null ? "Cost price" : "", map.cost !== null && !map.costIs ? "The cost is" : "",
    map.size === null ? "Size" : "", map.pack === null ? "Pack" : "", map.ean === NOT_CHOSEN ? "EAN" : ""].filter(Boolean);
}

function cell(row: string[], index: number | null): string {
  return index === null ? "" : (row[index] ?? "").trim();
}

function cleanSupplierText(value: string): string {
  return value.replace(/\^+/g, "").replace(/\s+/g, " ").trim();
}

// The file's weight of the whole supplier pack, in kg ("Weight (g)" or "850 g" is turned into kg)
function kgOf(value: string, header = ""): string {
  const n = parseFloat(value.replace(/,/g, ""));
  if (!(n > 0)) return "";
  return String(/\d\s*g\b|gram/i.test(value) || (/\(\s*g\s*\)|\bgrams?\b/i.test(header) && !/kg/i.test(value)) ? n / 1000 : n).slice(0, 20);
}

function mappedProducts(source: ParsedSource, mapping: ColumnMapping): MappedProduct[] {
  const products = source.rows.map((row, index) => {
    const rawEan = cell(row, mapping.ean);
    const input: AmazonProductInput = {
      ean: normalizeEan(rawEan) ?? "",
      title: cleanSupplierText(cell(row, mapping.title)).slice(0, 240),
      brand: cleanSupplierText(cell(row, mapping.brand)).slice(0, 120),
      variant: cleanSupplierText(cell(row, mapping.variant)).slice(0, 120),
      size: cleanSupplierText(cell(row, mapping.size)).slice(0, 80),
      pack: cleanSupplierText(cell(row, mapping.pack)).slice(0, 40),
      regalImageUrl: cell(row, mapping.image).slice(0, 2048),
      cost: cell(row, mapping.cost ?? null).slice(0, 20),
      weightKg: kgOf(cell(row, mapping.weight ?? null), source.headers[mapping.weight ?? -1]),
      costIsUnit: mapping.cost !== null && (mapping.costIs ? mapping.costIs === "unit" : /unit|piece/i.test(source.headers[mapping.cost] ?? "")),
    };
    const key = JSON.stringify([
      input.ean,
      input.title.toLowerCase(),
      input.brand.toLowerCase(),
      input.variant.toLowerCase(),
      input.size.toLowerCase(),
      input.pack.toLowerCase(),
      input.regalImageUrl,
    ]);
    return { ...input, rowNumber: index + 1, key };
  });
  // The same EAN twice, as a case and as a single, with the SAME weight (Regal: 27605 pack 8 and 27129 pack 1, both 4.26 kg): it is
  // the case's weight, so the single gets its share (owner, 28 Dec 2026: every number from the sheet)
  const packNo = (p: MappedProduct) => parseInt(String(p.pack || "").replace(/\D/g, ""), 10) || 1, biggest = new Map<string, number>();
  const twin = (p: MappedProduct) => `${p.ean}|${p.size.toLowerCase()}|${parseCost(p.weightKg)}`;
  for (const p of products) if (realEan(p.ean) && parseCost(p.weightKg) > 0) biggest.set(twin(p), Math.max(biggest.get(twin(p)) ?? 0, packNo(p)));
  return products.map((p) => {
    const most = biggest.get(twin(p)) ?? 0;
    return realEan(p.ean) && most > packNo(p) ? { ...p, weightKg: String(Math.round((parseCost(p.weightKg) * packNo(p) / most) * 1e4) / 1e4) } : p;
  });
}

function uniqueProducts(products: MappedProduct[]): MappedProduct[] {
  const unique = new Map<string, MappedProduct>();
  for (const product of products) {
    if (!product.ean && !product.title) continue;
    if (!unique.has(product.key)) unique.set(product.key, product);
  }
  return Array.from(unique.values());
}

// The file's products, one card each (owner, 25 Dec 2026): a Google Sheet export has one row per SAVED LISTING, so a product
// with 2 saved listings came twice (Gillette Mach 3, "14 of 57" and "15 of 57" with the same results). Rows with the same
// EAN, title, size, pack, brand AND cost are one product; another pack or another cost stays a product of its own.
const cardKey = (p: MappedProduct) => { const cost = parseCost(p.cost); return `${checkedKey(p)}|${Number.isFinite(cost) ? cost : ""}`; };
function productsOfFile(products: MappedProduct[]): MappedProduct[] {
  const byKey = new Map<string, MappedProduct>();
  for (const p of products) {
    if (!p.title && !p.ean) continue;
    const k = cardKey(p);
    const first = byKey.get(k);
    if (!first) byKey.set(k, p);
    else if ((!first.regalImageUrl && p.regalImageUrl) || (!first.weightKg && p.weightKg)) // a photo or weight only a later row has
      byKey.set(k, { ...first, regalImageUrl: first.regalImageUrl || p.regalImageUrl, weightKg: first.weightKg || p.weightKg });
  }
  return [...byKey.values()];
}

type ProductInfo = ReturnType<typeof infoValues>;
// The extra columns of every card, by its row number: a product joined from several rows shows each different value
function productInfo(source: ParsedSource | null, info: InfoColumn[] | undefined, products: MappedProduct[]): Map<number, ProductInfo> {
  const out = new Map<number, ProductInfo>();
  if (!source || !info?.length) return out;
  const rowsOf = new Map<string, number[]>();
  for (const p of products) {
    if (!p.title && !p.ean) continue;
    const k = cardKey(p), rows = rowsOf.get(k);
    if (rows) rows.push(p.rowNumber); else rowsOf.set(k, [p.rowNumber]);
  }
  for (const rows of rowsOf.values()) out.set(rows[0], infoValues(source, info, rows));
  return out;
}

async function readImageLabelText(
  product: AmazonProductInput,
  signal: AbortSignal,
): Promise<{ imageTerms: string; warning: string }> {
  if (!product.regalImageUrl) return { imageTerms: "", warning: "" };

  try {
    const response = await fetch("/api/amazon/image-query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: product.title,
        size: product.size,
        pack: product.pack,
        imageUrl: product.regalImageUrl,
      }),
      signal,
    });
    const payload = (await response.json().catch(() => null)) as { labelText?: unknown } | null;
    if (!response.ok || !payload || typeof payload.labelText !== "string") {
      return {
        imageTerms: "",
        warning: "Image label reading was unavailable; matching continued with the supplied product details.",
      };
    }

    const imageTerms = payload.labelText.replace(/\s+/g, " ").trim().slice(0, 180);
    return {
      imageTerms,
      warning: imageTerms
        ? ""
        : "No readable product-label text was found; matching continued with the supplied product details.",
    };
  } catch (error) {
    if (signal.aborted) throw error;
    return {
      imageTerms: "",
      warning: "Image label reading was unavailable; matching continued with the supplied product details.",
    };
  }
}

// A listing added to the matches by hand ("Add as a match", owner 8 Dec 2026): it gets the normal profit working
// (units of the supplier's product in the listing + price) and is selected, ready for the sheet. If the row's own
// search has the listing too (Other sizes, Other variants), its fresh title, photo and price are used.
function withAdded(result: AmazonMatchRow, o: OtherSizeListing, units: number, price: number): AmazonMatchRow {
  const fresh = (result.otherSizes ?? []).find((x) => x.asin === o.asin);
  const freshC = result.candidates.find((c) => c.asin === o.asin && !c.addedByYou);
  const title = fresh?.title || freshC?.amazonTitle || freshC?.title || o.title;
  const candidate: AmazonSearchCandidate = {
    asin: o.asin, title, amazonTitle: title, imageUrl: fresh?.image || freshC?.imageUrl || o.image,
    productUrl: fresh?.url || freshC?.productUrl || o.url || `https://www.amazon.co.uk/dp/${o.asin}`, price: fresh?.price || freshC?.price || o.price,
    tier: "high", reason: "Added by you", titleScore: o.titleHit, eanMatch: false, brandMatch: true, sizeMatch: true,
    amazonPackCount: units, packCount: units, titleHit: o.titleHit, searchedBy: "added by you", bought: fresh?.bought || freshC?.bought || o.bought, addedByYou: true,
    // the brand read on its Amazon page, when known (owner, 21 Dec 2026: an added listing showed no brand)
    ...((fresh?.sellerChecked || o.sellerChecked || freshC?.sellerChecked)
      ? { sellerChecked: true, brandOnPage: fresh?.brandOnPage ?? o.brandOnPage ?? freshC?.brandOnPage, soldBy: fresh?.soldBy ?? o.soldBy ?? freshC?.soldBy, offers: fresh?.offers ?? o.offers ?? freshC?.offers } : {}),
  };
  const key = candidateKeyOf(candidate);
  return {
    ...result,
    candidates: [...result.candidates.filter((c) => c.asin !== o.asin), candidate],
    otherSizes: (result.otherSizes ?? []).filter((x) => x.asin !== o.asin),
    overrides: { ...(result.overrides ?? {}), [key]: { ...(result.overrides?.[key] ?? {}), units, price: price > 0 ? price : undefined } },
    selectedCandidateKeys: [...new Set([...(result.selectedCandidateKeys ?? []), key])],
  };
}
// A listing added with 1 unit when its title says more ("3 x Zipper Bags", before 14 Dec 2026 the guess was 1): the
// title's count is used
// Brought back from an earlier day: not ticked (owner, 26 Dec 2026: "I don't know which were selected before"); only the
// moment you add it ticks it.
const applyAdded = (result: AmazonMatchRow, added: AddedMatch[] | undefined): AmazonMatchRow => (added?.length
  ? { ...added.reduce((r, m) => withAdded(r, m.listing, m.units === 1 ? Math.max(1, guessUnits(m.listing.title, result.size || "")) : m.units, m.price), result),
    selectedCandidateKeys: result.selectedCandidateKeys } : result);

// A product with a search result (found or not); "Not searched…" rows are waiting for a search
const wasSearched = (r: AmazonMatchRow) => !!r.savedLoading || (r.status !== "pending" && !/^not searched/i.test(r.message || ""));
// Position of the product searched most recently (saved results carry their search time; new ones have none = newest)
function lastSearchedOf(rows: AmazonMatchRow[], posOf: (r: AmazonMatchRow, i: number) => number): number {
  let best = 0, bestAt = -1;
  rows.forEach((r, i) => {
    if (!wasSearched(r)) return;
    const at = r.savedAt ?? Number.MAX_SAFE_INTEGER, pos = posOf(r, i);
    if (at > bestAt || (at === bestAt && pos > best)) { bestAt = at; best = pos; }
  });
  return best;
}

function emptyRow(product: MappedProduct, status: AmazonMatchStatus, message: string): AmazonMatchRow {
  return {
    ...product,
    status,
    message,
    regalImageUrl: "",
    bestCandidate: null,
    candidates: [],
    decision: null,
    selectedCandidateKey: undefined,
  };
}

function formulaSafe(value: string): string {
  const cleaned = value.replace(/[\u0000-\u0008]/g, "");
  return /^[\s]*[=+@\-]/.test(cleaned) ? `'${cleaned}` : cleaned;
}

function sameAmazonListing(left: AmazonSearchCandidate, right: AmazonSearchCandidate): boolean {
  if (left.asin && right.asin) return left.asin === right.asin;
  if (left.productUrl && right.productUrl) return left.productUrl === right.productUrl;
  return left.title === right.title;
}

function downloadResults(results: AmazonMatchRow[], fileName: string): void {
  const headers = [
    "Row",
    "EAN",
    "Brand",
    "Product",
    "Image label text",
    "Variant",
    "Source size",
    "Pack",
    "Match tier",
    "Review decision",
    "Selected candidate key",
    "Amazon title",
    "Amazon ASIN",
    "Amazon seller",
    "Amazon selling price",
    "AI visual review",
    "AI image match estimate",
    "Title match %",
    "Amazon URL",
    "Match notes",
  ];
  const rows = results.map((result) =>
    [
      String(result.rowNumber),
      result.ean,
      result.brand,
      result.title,
      result.imageTerms ?? "",
      result.variant,
      result.size,
      result.pack,
      result.status,
      result.decision ?? "",
      result.selectedCandidateKey ?? "",
      result.bestCandidate?.amazonTitle || result.bestCandidate?.title || "",
      result.bestCandidate?.asin ?? "",
      result.bestCandidate?.seller ?? "",
      result.bestCandidate?.price ?? "",
      result.bestCandidate?.visualVerdict ?? "",
      typeof result.bestCandidate?.imageMatchScore === "number"
        ? `${Math.round(result.bestCandidate.imageMatchScore)}%`
        : "",
      typeof result.bestCandidate?.titleWordCoverage === "number"
        ? `${Math.round(result.bestCandidate.titleWordCoverage * 100)}%`
        : "",
      result.bestCandidate?.productUrl ?? "",
      result.bestCandidate?.reason ?? result.message,
    ].map(formulaSafe),
  );
  const csv = Papa.unparse([headers, ...rows], { quotes: true });
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${fileName.replace(/\.[^.]+$/, "") || "amazon-matches"}-amazon-matches.csv`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ImageFrame({ src, alt, label, width = 120, height = 120 }: { src: string; alt: string; label: string; width?: number; height?: number }) {
  const [hasImageError, setHasImageError] = useState(false);

  return (
    <div className="amazon-image-frame" style={{ width, height }}>
      {src && !hasImageError ? (
        <Image
          src={imageSource(src)}
          alt={alt}
          width={width}
          height={height}
          sizes={`${width}px`}
          unoptimized
          onError={() => setHasImageError(true)}
          style={{ objectFit: "contain", backgroundColor: "#f8f9fa" }}
        />
      ) : (
        <div className="amazon-image-empty" role="img" aria-label={src ? "Product image failed to load" : "No image available"} style={{ width, height, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#f8f9fa", border: "1px solid #e2e8f0", borderRadius: "8px" }}>
          <ImageOff size={20} aria-hidden="true" />
        </div>
      )}
      <span className="amazon-image-label" style={{ fontSize: "10px", color: "#000", marginTop: "4px", display: "block", textAlign: "center" }}>{hasImageError ? "Image unavailable" : label}</span>
    </div>
  );
}

type AgentCandidate = { asin: string; title: string; url: string; image: string; price: string; priceSource?: string;
  titleHit?: number; packCount?: number; searchedBy: string; fromMoreResults?: boolean; sponsored?: boolean;
  category?: string; categorySource?: string; breadcrumb?: string; path?: string; imageLarge?: string; buyBox?: string; bought?: string;
  brandOnPage?: string; soldBy?: string; offers?: number; sellerChecked?: boolean; sizeFrom?: string; countFrom?: string };
type AgentResult = { row: number; title: string; size: string; pack: string; ean: string; image: string; brand: string;
  status: string; message: string; sizeChecked?: boolean; candidates: AgentCandidate[]; otherSizes?: OtherSizeListing[];
  searches: Array<{ stage: string; query: string; pages: number; amazonNoResults: boolean; listings: number; brandAndSizeMatches: number }> };

// Results of agent/amazon_search_runner (run by Claude in the user's own browser) -> the same table.
function agentResultsToRows(data: unknown): AmazonMatchRow[] {
  const list = (Array.isArray(data) ? data : (data as { results?: unknown[] })?.results) as AgentResult[] | undefined;
  if (!Array.isArray(list)) throw new Error("expected a list of products");
  return list.map((r0, index) => {
    const r = { ...r0, candidates: (r0.candidates ?? []).map((c) => ({ ...c, title: plainLetters(c.title || "") })), otherSizes: Array.isArray(r0.otherSizes) ? r0.otherSizes.map((o) => (o?.title ? { ...o, title: plainLetters(o.title) } : o)) : r0.otherSizes };
    // Saved results read "6 × 185 ml" as 1 item (extension before 1.8.1): counted again here when the supplier size is a
    // weight or volume (for a count size the extension's own rule stays)
    const fixPack = (n: number | undefined, title: string, countFrom?: string) => {
      if (countFrom || (n && n > 1)) return n; // read on the product page, or already a count
      const packs = packsOfSupplierCount(title, supplierCount(r.size || "")); // "3 x 3 Vac Sacs" for 3pk (before 1.8.6)
      if (packs > 1) return packs;
      if (nTimesWord(title) > 1) return nTimesWord(title);
      const len = lengthCount(title); // "30 x 20cm" (before 1.8.3 read as 1)
      if (len > 1) return supplierCount(r.size || "") === len ? 1 : len;
      return missedByOldReader(title) && measures(r.size || "").length ? packCountOf(title) : n;
    };
    // "6 x 3 Vac Sacs" for a 3pk sat in Other sizes before extension 1.8.7: it is a match of 6 units (owner, 14 Dec 2026)
    const packsOf = (title: string) => packsOfSupplierCount(title, supplierCount(r.size || ""));
    // Other sizes that are really the product (owner, 15 Dec 2026: "the most irritating thing is ... add it, then move it
    // back"): same brand, a close title (two-thirds of the words) and a count that converts exactly into the supplier's
    // units ("12 Rolls" for a 4pk = 3, "6 x 3 Vac Sacs" for a 3pk = 6), or the supplier's own size in the title. They move
    // to the matches by themselves and go to Profitable / Not profitable (or Other variants) by the usual rules.
    const brand = r.brand || brandFromTitle(r.title || "");
    const autoMove = (o: { title: string; titleHit?: number }): { units: number; why: string } | null => {
      const packs = packsOf(o.title);
      if (packs > 0) return { units: packs, why: "N x supplier count (Other sizes)" };
      if ((o.titleHit ?? 0) < CLOSE_HIT || !brandInTitle(brand, o.title) || !r.size) return null;
      const t = readTitle(o.title, r.size);
      if (!t.sure) return null;
      if (supplierCount(r.size) > 1 ? t.counted : sizeInText(r.size, o.title)) return { units: t.units, why: `close match moved from Other sizes: ${t.why}`.slice(0, 120) };
      return null;
    };
    const promoted: AgentCandidate[] = (Array.isArray(r.otherSizes) ? r.otherSizes : []).filter((o) => o && /^[A-Z0-9]{10}$/.test(o.asin) && !!autoMove(o)
      && !(r.candidates ?? []).some((c) => c.asin === o.asin))
      .map((o) => ({ asin: o.asin, title: o.title, url: o.url, image: o.image, price: o.price, titleHit: o.titleHit, packCount: autoMove(o)!.units,
        searchedBy: autoMove(o)!.why, bought: o.bought }));
    const candidates: AmazonSearchCandidate[] = [...(r.candidates ?? []), ...promoted].map((c) => ({
      asin: c.asin, title: c.title, amazonTitle: c.title, imageUrl: c.image, productUrl: c.url, price: c.price,
      tier: (c.titleHit ?? 0) >= 0.66 ? "high" : "low", reason: "", titleScore: c.titleHit ?? 0, eanMatch: false,
      brandMatch: true, sizeMatch: true, amazonPackCount: fixPack(c.packCount, c.title, c.countFrom), searchedBy: `agent:${c.searchedBy}`,
      fromMoreResults: c.fromMoreResults, titleHit: c.titleHit, priceSource: c.priceSource, packCount: fixPack(c.packCount, c.title, c.countFrom), countFrom: c.countFrom,
      category: c.category, categorySource: c.categorySource, path: c.path || (c.breadcrumb?.includes(">") ? c.breadcrumb : undefined), imageLarge: c.imageLarge, buyBox: c.buyBox, bought: c.bought || undefined,
      brandOnPage: c.brandOnPage, soldBy: c.soldBy, offers: c.offers, sellerChecked: c.sellerChecked, sizeFrom: c.sizeFrom,
    }));
    const used = (r.searches ?? []).filter((s) => s.brandAndSizeMatches > 0).map((s) => `agent:${s.stage}`);
    return {
      ean: r.ean ?? "", title: r.title ?? "", brand: r.brand ?? "", variant: "", size: r.size ?? "", pack: String(r.pack ?? ""),
      regalImageUrl: r.image ?? "", rowNumber: r.row ?? index + 2, key: `agent-${r.row ?? index}`, cost: (r as { cost?: string }).cost ?? "",
      status: candidates.length ? (candidates.some((c) => c.tier === "high") ? "high" : "low") : r.status === "blocked" ? "blocked" : "not-found",
      message: r.message ?? "", bestCandidate: candidates[0] ?? null, candidates, decision: null,
      scannedCandidateCount: (r.searches ?? []).reduce((sum, s) => sum + (s.listings ?? 0), 0),
      option: used.join(" + "), searchedQueries: r.searches, sizeChecked: r.sizeChecked,
      otherSizes: Array.isArray(r.otherSizes) ? r.otherSizes.filter((o) => o && /^[A-Z0-9]{10}$/.test(o.asin) && !autoMove(o)) : [],
    };
  });
}

const candidateKeyOf = (candidate: AmazonSearchCandidate) => candidate.asin || candidate.productUrl || candidate.title;

// Only listings whose title has the supplier brand AND size (owner, 1 Dec 2026). Pack differences stay.
// Title words and other variants (owner, 8 Dec 2026), see lib/title-match. The supplier list's products by brand are
// set by the page (variantIndex) once the dictionary and price sheet are loaded.
let variantIndex: VariantIndex | undefined;
const titleCache = new Map<string, TitleMatch>();
function setVariantIndex(v: VariantIndex) { variantIndex = v; titleCache.clear(); }
const importantCache = new Map<string, string[]>();
// per result object (a result is replaced, never changed, when its data changes), so a redraw costs nothing
const importantByRow = new WeakMap<AmazonMatchRow, string[]>();
function importantOf(result: AmazonMatchRow): string[] {
  const known = importantByRow.get(result);
  if (known) return known;
  const w = importantOfUncached(result);
  if (dictionaryReady()) importantByRow.set(result, w);
  return w;
}
function importantOfUncached(result: AmazonMatchRow): string[] {
  const titles = [...result.candidates.map((c) => c.amazonTitle || c.title), ...(result.otherSizes ?? []).map((o) => o.title)];
  const key = `${result.title}|${result.brand}|${titles.length}|${titles[0] ?? ""}`;
  let w = importantCache.get(key);
  if (!w) { w = dictionaryReady() ? importantWords(result.title, result.brand || "", titles) : []; importantCache.set(key, w); }
  return w;
}
// The kinds (refill, sachet, roll ...) this product comes in: from its title, else from the results with your size in words
const kindsByRow = new WeakMap<AmazonMatchRow, string[]>();
function kindsFor(result: AmazonMatchRow): string[] {
  let k = kindsByRow.get(result);
  if (!k) { k = expectedKinds(result.title, result.size || "", result.candidates.map((c) => c.amazonTitle || c.title)); kindsByRow.set(result, k); }
  return k;
}
function titleMatchOf(result: AmazonMatchRow, c: AmazonSearchCandidate): TitleMatch {
  const kinds = kindsFor(result);
  const important = importantOf(result);
  const key = `${result.title}|${result.brand}|${c.asin}|${c.amazonTitle || c.title}|${important.join(",")}|${kinds.join(",")}`;
  let m = titleCache.get(key);
  if (!m) { m = matchTitle(result.title, result.brand || "", c.amazonTitle || c.title, variantIndex, important, kinds); titleCache.set(key, m); }
  return m;
}
const brandOf = (result: AmazonMatchRow) => result.brand || brandFromTitle(result.title);
// Unit size in the supplier title ("(80g)" with size 3pk): listings showing another weight are other sizes.
const unitOf = (result: AmazonMatchRow) => supplierUnit(result.title, result.size || "");
// Moved to Other sizes by you, another unit size, or another width / length ("450mm x 300m" for 300mm x 300m, owner 24 Dec 2026)
const unitStatus = (result: AmazonMatchRow, c: AmazonSearchCandidate) => {
  if (movedOf(result, c.asin) === "size") return "other";
  const title = c.amazonTitle || c.title;
  const u = unitCheck(unitOf(result), result.size || "", title);
  return u !== "other" && dimOf(`${result.title} ${result.size || ""}`, title) === "other" ? "other" : u;
};
const dimCache = new Map<string, ReturnType<typeof dimensionCheck>>();
function dimOf(supplierText: string, title: string) {
  const k = `${supplierText}\u0000${title}`;
  let v = dimCache.get(k);
  if (!v) { v = dimensionCheck(supplierText, title); if (dimCache.size > 50000) dimCache.clear(); dimCache.set(k, v); }
  return v;
}
// Brand on page read and not private label, or the listing added / confirmed by the owner (owner, 9 Dec 2026: a
// listing is not counted as profitable, nor ticked for the sheet, until its brand is confirmed).
const brandConfirmed = (c: AmazonSearchCandidate) => !!(c.sellerChecked || c.addedByYou);
const LABEL_ORDER: Record<string, number> = { all: 0, mixed: 1, missing: 2, variant: 3 };

function allBrandAndSize(result: AmazonMatchRow): AmazonSearchCandidate[] {
  const options = result.candidates.length ? result.candidates : result.bestCandidate ? [result.bestCandidate] : [];
  // Private-label listings are removed completely (owner, 8 Dec 2026).
  return options.filter((option) => option.brandMatch === true && option.sizeMatch === true && brandInTitle(brandOf(result), option.amazonTitle || option.title)
    && (option.addedByYou || unitStatus(result, option) !== "other") && !privateLabelReason(option, brandOf(result)));
}
// Listings with the right brand but another unit size ("3 x 200g" for 80g soap): shown under Other sizes.
function unitSizeOthers(result: AmazonMatchRow): OtherSizeListing[] {
  return result.candidates.filter((c) => !c.addedByYou && c.brandMatch && brandInTitle(brandOf(result), c.amazonTitle || c.title)
    && unitStatus(result, c) === "other" && !privateLabelReason(c, brandOf(result)))
    .map(asOther);
}
// A match candidate as an Other sizes / Other variants row, with the brand read on its Amazon page
const asOther = (c: AmazonSearchCandidate): OtherSizeListing => ({ asin: c.asin, title: c.amazonTitle || c.title, url: c.productUrl, image: c.imageUrl, price: c.price, titleHit: c.titleHit ?? 0, bought: c.bought,
  ...(c.sellerChecked ? { sellerChecked: true, brandOnPage: c.brandOnPage, soldBy: c.soldBy, offers: c.offers } : {}) });
// Private label among the Other sizes too (owner, 26 Dec 2026: brand check before "Add as a match")
const otherAsCandidate = (o: OtherSizeListing): AmazonSearchCandidate => ({ asin: o.asin, title: o.title, amazonTitle: o.title, imageUrl: o.image, productUrl: o.url, price: o.price,
  tier: "low", reason: "", titleScore: o.titleHit, eanMatch: false, brandMatch: true, sizeMatch: false, searchedBy: "other size", titleHit: o.titleHit, bought: o.bought,
  sellerChecked: o.sellerChecked, brandOnPage: o.brandOnPage, soldBy: o.soldBy, offers: o.offers });
const otherPrivateReason = (result: AmazonMatchRow, o: OtherSizeListing) => (o.sellerChecked ? privateLabelReason(otherAsCandidate(o), brandOf(result)) : "");
// Matches: right brand and size, not another variant of the brand (those are under "Other variants"), best words first.
// The AI title reader's view on the product (high confidence only) overrules the title-word check (owner, 15 Dec 2026)
// ... but never when the title names another product of the supplier's list and lacks yours (owner's screen, 31 Dec 2026: "Super Fresh" and
// "Fresh Pink" were BEST and GOOD for GEL ORIGINAL AIR FRESHENER; both are products of their own in his file)
const aiSameProduct = (r: AmazonMatchRow, c: AmazonSearchCandidate) => {
  if (!c.ai || c.ai.confidence !== "high" || c.ai.sameProduct === undefined) return undefined;
  // ... nor when the listing is a mix of scents ("Assorted 2 x 350g" was BEST for CARPET FRESH PINK) or lacks a number of your name (ORAL B 123)
  if (c.ai.sameProduct && dictionaryReady()) { const m = titleMatchOf(r, c); if (m.numberMissing.length || (m.missing.length && (m.assorted || (m.label === "variant" && m.otherVariant.length)))) return undefined; }
  return c.ai.sameProduct;
};
// Listings on the Google Sheet (owner, 25 Dec 2026: saved Brasso listings were later put under Other variants by a rule)
let onSheet = new Set<string>();
const isOnSheet = (result: AmazonMatchRow, c: AmazonSearchCandidate) => !!c.asin && onSheet.has(`${String(result.ean || "").replace(/\D/g, "").replace(/^0+/, "")}|${c.asin}`);
const isVariant = (result: AmazonMatchRow, c: AmazonSearchCandidate) => {
  if (c.addedByYou) return false;
  if (isOnSheet(result, c) && !movedOf(result, c.asin)) return false; // you saved it to the sheet: a rule never moves it out
  const mv = movedOf(result, c.asin); // moved by you: Other variants, or not this product (shown there with an undo)
  if (mv === "variant" || mv === "not") return true;
  const ai = aiSameProduct(result, c);
  if (ai !== undefined) return !ai;
  return dictionaryReady() && titleMatchOf(result, c).label === "variant";
};
// Cached per result object while the shared lookups stay the same (matchGlobals: set by the page, 24 Dec 2026: speed)
let matchGlobals: unknown = null;
const matchCache = new WeakMap<AmazonMatchRow, { g: unknown; list: AmazonSearchCandidate[] }>();
function brandAndSizeMatches(result: AmazonMatchRow): AmazonSearchCandidate[] {
  const hit = matchCache.get(result);
  if (hit && hit.g === matchGlobals && matchGlobals !== null) return hit.list;
  const list = brandAndSizeMatchesUncached(result);
  matchCache.set(result, { g: matchGlobals, list });
  return list;
}
function brandAndSizeMatchesUncached(result: AmazonMatchRow): AmazonSearchCandidate[] {
  const list = allBrandAndSize(result).filter((c) => !isVariant(result, c));
  if (!dictionaryReady()) return list;
  return list.map((c, i) => [c, i] as const)
    .sort(([a, i], [b, j]) => (LABEL_ORDER[titleMatchOf(result, a).label] - LABEL_ORDER[titleMatchOf(result, b).label]) || i - j)
    .map(([c]) => c);
}
function otherVariants(result: AmazonMatchRow): AmazonSearchCandidate[] {
  if (!dictionaryReady()) return [];
  return allBrandAndSize(result).filter((c) => isVariant(result, c));
}
// Private label tab (owner, 9 Dec 2026): right brand in the title and right size, but left out by the brand check.
function privateListings(result: AmazonMatchRow): Array<{ c: AmazonSearchCandidate; reason: string; otherSize?: boolean }> {
  const listed = result.candidates.filter((o) => o.brandMatch && o.sizeMatch && brandInTitle(brandOf(result), o.amazonTitle || o.title))
    .map((c) => ({ c, reason: privateLabelReason(c, brandOf(result)), otherSize: !c.addedByYou && unitStatus(result, c) === "other" }))
    .filter((x) => x.reason && (!x.otherSize || x.c.sellerChecked));
  const have = new Set(listed.map((x) => x.c.asin));
  // another size, its brand checked: private label is out of Other sizes and shown here
  return [...listed, ...(result.otherSizes ?? []).filter((o) => o.sellerChecked && !have.has(o.asin) && brandInTitle(brandOf(result), o.title))
    .map((o) => ({ c: otherAsCandidate(o), reason: otherPrivateReason(result, o), otherSize: true })).filter((x) => x.reason)];
}

function selectedListings(result: AmazonMatchRow): AmazonSearchCandidate[] {
  if (!result.selectedCandidateKeys?.length) return []; // nothing ticked: no matching needed (speed)
  const keys = new Set(result.selectedCandidateKeys ?? []);
  return brandAndSizeMatches(result).filter((candidate) => keys.has(candidateKeyOf(candidate)) && brandConfirmed(candidate));
}

const optionLabels: Record<string, string> = {
  "option-1 brand+size+title": "Brand + Title + Size",
  "option-2 brand+size": "Brand + Size",
  "option-3 brand+size+pack+title": "Brand + Size + Pack + Title",
  "agent:brand+title+size": "Brand + Title + Size",
  "agent:brand+size": "Brand + Size",
  "agent:brand+variant+size": "Brand + Variant + Size",
  "agent:brand+size+pack+title": "Brand + Size + Pack + Title",
};


// The photo to show at once, before the background has looked for it (owner, 28 Dec 2026: "the loaded page should show the
// supplier's images"): the row's own photo, else the one found on an earlier day, else Regal's, which is named after the
// product code. The browser loads it with the card; one that does not exist shows "No photo" and is looked for as before.
type ReadyPhoto = { image: string; from: string; page?: string };
let readyPhotos = new Map<string, ReadyPhoto>(); // product row key -> photo
function setReadyPhotos(m: typeof readyPhotos) { readyPhotos = m; }
const photoOf = (r: AmazonMatchRow) => r.regalImageUrl || readyPhotos.get(r.key)?.image || "";

// Missing or broken supplier photo (owner, 2 Dec 2026 14:08-14:10): first try the supplier again (Regal photo URL built
// from the Regal product code found by EAN), then the internet by EAN (Open Food / Beauty / Products / Pet Food Facts).
function imageLoads(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new window.Image();
    const timer = window.setTimeout(() => resolve(false), 15000);
    img.onload = () => { window.clearTimeout(timer); resolve(img.naturalWidth > 20); };
    img.onerror = () => { window.clearTimeout(timer); resolve(false); };
    img.src = src; // straight from its website: through our server, every photo of a file cost Render bandwidth on each load
  });
}

const OPEN_FACTS = ["world.openbeautyfacts.org", "world.openfoodfacts.org", "world.openproductsfacts.org", "world.openpetfoodfacts.org"];

async function findSupplierImage(result: AmazonMatchRow, regal: RegalCosts): Promise<{ url: string; from: string; page?: string } | null> {
  if (result.regalImageUrl && (await imageLoads(result.regalImageUrl))) return null; // the file's own photo works
  const digits = realEan(result.ean); // a barcode of zeros finds somebody else's product
  if (!digits) return null;
  const code = regal[digits.replace(/^0+/, "")]?.[1];
  if (code) {
    for (const n of [0, 1]) {
      const url = `https://regalsales.co.uk/product/image/mediumsmall/${code}_${n}.jpeg`;
      if (await imageLoads(url)) return { url, from: `supplier (Regal photo for code ${code})`, page: searchLink(REGAL_SEARCH, code) };
    }
  }
  {
    const eans = [...new Set([digits.replace(/^0+/, "").padStart(13, "0"), digits])];
    for (const host of OPEN_FACTS) {
      for (const ean of eans) {
        try {
          const r = await fetch(`https://${host}/api/v2/product/${ean}.json?fields=image_front_url,image_url`);
          if (!r.ok) continue;
          const d = (await r.json()) as { status?: number; product?: { image_front_url?: string; image_url?: string } };
          const url = d.product?.image_front_url || d.product?.image_url || "";
          if (d.status === 1 && /^https:\/\//.test(url) && (await imageLoads(url))) return { url, from: `internet by EAN (${host.split(".")[1]})` };
        } catch { /* try the next source */ }
      }
    }
  }
  return null;
}


// Supplier website gate (owner, 2 Dec 2026 15:01/15:29): a row without a photo in the file is checked on
// regalsales.co.uk by EAN first. Found: its photo is used and the row is searched. Not on the site (EAN changed,
// replaced, discontinued): the row is NOT searched on Amazon and says so with the search link.
const NOT_LISTED = "Not on regalsales.co.uk (0 products found for this EAN): skipped.";
const regalSearchUrl = (ean: string) => `https://regalsales.co.uk/search?q=${encodeURIComponent(ean)}`;

async function checkSupplierSite(ean: string, stopped: () => boolean, fresh = false, low = false): Promise<{ status: "found" | "missing" | "failed"; imageUrl: string; note: string; sure?: boolean }> {
  let failures = 0;
  while (!stopped()) {
    try {
      const r = await fetch("/api/lookup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ean, ...(fresh ? { fresh } : {}), ...(low ? { low } : {}) }) });
      const d = (await r.json().catch(() => ({}))) as { result?: { status?: string; imageUrl?: string; title?: string; note?: string }; error?: string; retryAfterSeconds?: number };
      if (r.status === 429) { await new Promise((res) => setTimeout(res, Math.max(1, d.retryAfterSeconds ?? 10) * 1000)); continue; }
      if (r.ok && d.result?.status === "matched") return { status: "found", imageUrl: d.result.imageUrl ?? "", note: d.result.title ?? "" };
      if (r.ok && d.result?.status === "not-found") return { status: "missing", imageUrl: "", note: "", sure: !!d.result.note };
      throw new Error(d.error || `HTTP ${r.status}`);
    } catch (error) {
      if (++failures >= 3) return { status: "failed", imageUrl: "", note: error instanceof Error ? error.message : String(error) };
      await new Promise((res) => setTimeout(res, 12000));
    }
  }
  return { status: "failed", imageUrl: "", note: "stopped" };
}

// Regal list: EAN -> [unit cost, code, case size, case (sterling) price].
type RegalCosts = Record<string, [number, string, number?, number?, number?]>;

// Supplier cost for one product (owner, 2 Dec 2026): the pack (sterling/case) price and its pack size.
// Unit cost = pack price / pack size, used only when the Amazon listing has a different pack.
interface SupplierCost { packPrice: number; pack: number; unit: number; source: string; unitKg?: number; kgFrom?: string }
// Weights typed by the owner or read on the supplier's website, by EAN (set by the page, like the price marks)
let savedWeights = new Map<string, SavedWeight>();
function setSavedWeights(m: Map<string, SavedWeight>) { savedWeights = m; }

function supplierCostFor(result: AmazonMatchRow, regal: RegalCosts, s: ProfitSettings): SupplierCost {
  const filePack = parseInt(String(result.pack || "").replace(/\D/g, ""), 10) || 0;
  const own = parseCost(result.cost);
  // Weight of ONE piece: the file's Weight column holds the weight of the supplier pack (Regal: 9 x 0.17 kg = 1.53 kg),
  // so it is divided by the pack; else the Regal list's weight per piece.
  const fileKg = parseCost(result.weightKg);
  // Yours (typed) > the file > the Regal list; else it is estimated from the size
  const kept = savedWeights.get(weightKey(result));
  const listKg = regal[String(result.ean || "").replace(/\D/g, "").replace(/^0+/, "")]?.[4] || 0;
  const [regalKg, kgFrom] = kept?.source === "you" ? [kept.kg, "typed by you"] : Number.isFinite(fileKg) && fileKg > 0 ? [fileKg / (filePack || 1), "your file"]
    : listKg > 0 ? [listKg, "Regal list"] : [undefined, undefined]; // never the website (owner, 28 Dec 2026): estimated from the size, or typed
  if (Number.isFinite(own) && own > 0) {
    const pack = filePack || 1;
    return (result.costIsUnit ?? s.costIs === "unit")
      ? { packPrice: own * pack, pack, unit: own, source: "your file (unit cost)", unitKg: regalKg, kgFrom }
      : { packPrice: own, pack, unit: own / pack, source: "your file (pack price)", unitKg: regalKg, kgFrom };
  }
  const hit = regal[String(result.ean || "").replace(/\D/g, "").replace(/^0+/, "")];
  if (hit) {
    const regalPack = hit[2] || 1;
    const casePrice = hit[3] || hit[0] * regalPack;
    const pack = filePack || regalPack;
    const unit = casePrice / regalPack;
    return { packPrice: pack === regalPack ? casePrice : unit * pack, pack, unit, source: `Regal ${hit[1]}`, unitKg: regalKg, kgFrom };
  }
  return { packPrice: NaN, pack: filePack || 1, unit: NaN, source: "no cost found", unitKg: regalKg, kgFrom };
}

type ProfitCalc = ReturnType<typeof calculateProfit>;
interface ListingProfit {
  ok: boolean; calc: ProfitCalc | null; amazonPack: number; mode: "same" | "unit"; modeText: string; noteText: string; packUsed: number;
  per: number; // pieces in one supplier unit when the supplier's size is a count ("100pk" = 100), else 1: packs are SHOWN in pieces
  preset: FeePreset; presetFrom: string; listingPrice: number; weight: ParcelWeight;
  feePct?: number; // own referral fee % typed for this listing
  feeFrom: "you" | "keepa" | "same" | "search" | "estimate"; // checked in Keepa for this listing / saved from its sub-category / of another result of this product
  feeOfAsins?: string[]; // search: whose fee it is
  keepaFee?: boolean; // Keepa gave the fee of this listing
  keepaCat?: string; // and its category there
  tooGood?: boolean; // suspicious profit (Settings, default £3+) not marked OK: under Profitable, "to check"
}

// Profit of £3 or more (owner, 11 Dec 2026): often one seller's inflated price, so Not profitable until the owner marks
// the price OK (kept in Neon, /api/price-checks, per EAN + ASIN). Listings the owner added by hand are exempt.
// The limit is a setting since 27 Dec 2026 (default £3, 0 = never).
const checkFromOf = (s: ProfitSettings) => { const v = s.checkFrom ?? 3; return v > 0 ? v : Infinity; };
let priceOk = new Set<string>();
function setPriceOk(keys: string[]) { priceOk = new Set(keys); }
const eanDigits = (ean: string | undefined) => String(ean || "").replace(/\D/g, "").replace(/^0+/, "");
const priceOkKey = (result: AmazonMatchRow, c: AmazonSearchCandidate) => `${eanDigits(result.ean)}|${c.asin}`;
// Pack count / price typed by the owner for a listing (owner, 23 Dec 2026), kept in Neon per EAN + ASIN (/api/listing-overrides)
type Moved = "size" | "variant" | "not";
type SavedOverride = { units?: number; price?: number; moved?: Moved; sizeText?: string; preset?: string; feePct?: number };
type OwnFee = { preset?: string; feePct?: number }; // fee category or % chosen for one listing
let savedOverrides = new Map<string, SavedOverride>();
function setSavedOverrides(m: Map<string, SavedOverride>) { savedOverrides = m; }
const savedOverrideOf = (result: AmazonMatchRow, c: AmazonSearchCandidate) => (c.asin ? savedOverrides.get(priceOkKey(result, c)) : undefined);
const movedOf = (result: AmazonMatchRow, asin: string): Moved | undefined => (asin ? savedOverrides.get(`${eanDigits(result.ean)}|${asin}`)?.moved : undefined);
const MOVED_TEXT: Record<Moved, string> = { size: "Moved to Other sizes by you", variant: "Moved to Other variants by you", not: "Not this product (moved by you)" };
// This session's edits win over the saved ones
const overrideOf = (result: AmazonMatchRow, c: AmazonSearchCandidate) => ({ ...(savedOverrideOf(result, c) ?? {}), ...(result.overrides?.[candidateKeyOf(c)] ?? {}) });
const isPriceOk = (result: AmazonMatchRow, c: AmazonSearchCandidate) => priceOk.has(priceOkKey(result, c));

function listingProfit(result: AmazonMatchRow, candidate: AmazonSearchCandidate, sup: SupplierCost, s: ProfitSettings, atPrice?: number): ListingProfit { // atPrice: "what if it sells at" (Keepa's average)
  const o = overrideOf(result, candidate);
  // Units: yours (typed) > the AI title reader (high/medium confidence) > the rules / product page
  const amazonPack = o.units && o.units > 0 ? o.units : unitsOf(result, candidate);
  // The fee: typed or chosen by you > Keepa's own for this listing (30 Dec 2026) > saved from its sub-category (31 Dec 2026) > its Amazon category
  const byCategory = candidate.category ? presetFor(candidate.category) : s.preset, mine = !!o.preset || (o.feePct ?? 0) > 0, seen = mine ? null : keepaFeeOf(candidate.asin);
  const listingPrice = atPrice ?? (o.price && o.price > 0 ? o.price : parsePounds(candidate.price)), packUsed = Math.min(amazonPack, sup.pack), sold = listingPrice * (packUsed / amazonPack);
  // Keepa has no fee for some listings (product 139, 1 Jan 2027: the same scourers 5% here and "13% checked" below). Then: the saved fee of its
  // sub-category, by the path read on Amazon or the one Keepa has; then what another result of this same product pays (owner: "label it
  // estimated from search results"); several that differ: the higher
  // Its own fee may be given at another price (Kleenex 3-in-1, product 8: 15% at £26.35, sold at £9.00): then together with the others
  const own = seen ? [seen] : [], others = mine ? [] : brandAndSizeMatches(result).filter((c) => c.asin !== candidate.asin && keepaFeeOf(c.asin)), keepaPath = keepaPathOf(candidate.asin);
  const plus = (fees: KeepaFee[]) => (fees.length ? [...own, ...fees] : []);
  const ways: Array<["keepa" | "same" | "search", KeepaFee[], string, string[]]> = mine ? [] : [["keepa", own, "", []], ["same", plus(savedFeesOf(candidate.path)), candidate.path ?? "", []],
    ["same", plus(savedFeesOf(keepaPath)), keepaPath, []], ["search", plus(others.map((c) => keepaFeeOf(c.asin)!)), "", others.map((c) => c.asin)]];
  const tried = mine || !(sold > 0) ? [] : ways.flatMap(([from, fees, path, asins]) => { const fee = feeByKeepa(fees, byCategory, sold, from !== "keepa"); return fee ? [{ from, fee, path, asins }] : []; });
  const way = tried.find((x) => x.fee.sure) ?? tried.find((x) => x.from === "search") ?? tried[0], byKeepa = way?.fee ?? null;
  const feeFrom = mine ? "you" : !way || (!way.fee.sure && way.from !== "search") ? "estimate" : way.from;
  const preset = (o.preset as FeePreset | undefined) ?? byKeepa?.preset ?? byCategory;
  const feePct = o.feePct && o.feePct > 0 ? o.feePct : undefined; // your own % for this listing (owner, 27 Dec 2026)
  const presetFrom = feePct ? "your own fee for this listing" : o.preset ? "chosen by you" : byKeepa ? seen && way?.from === "keepa" ? `${byKeepa.sure ? "✓ Amazon fee checked in Keepa" : "Estimate: Keepa gave the fee at another price"}: ${seen.cat || "no category name"} · ${seen.pct}% at ${gbp(seen.at)}` : way?.from === "search" ? `Estimated from search results: Keepa ${seen ? `gave its fee at another price (${seen.pct}% at ${gbp(seen.at)})` : keepaFeeAsked(candidate.asin) ? "has no fee for this listing" : "has not been asked about this listing yet"}, and ${way.asins.slice(0, 3).join(", ")} of this same product pay${way.asins.length === 1 ? "s" : ""} it${byKeepa.sure ? "" : " (not proven at this price: the higher rate is used)"}` : `${byKeepa.sure ? "Saved fee of the same sub-category" : "Estimate: listings of this sub-category pay different fees, the higher one is used"} (Keepa): ${way?.path ?? ""}` : candidate.category ? `Estimate until Keepa answers, from ${candidate.categorySource === "closest match" ? "the category of another listing of this product (this one was not read)" : "the Amazon category"}: ${candidate.category}` : "Estimate: no category read yet";
  // The SMALLER pack is costed (owner, 26 Dec 2026: "supplier will give me the packing they have and I'll sell what I want to
  // sell; the calculation goes with the smaller one using unit cost"). Amazon 3, supplier 12: a pack of 3 at the full Amazon
  // price. Amazon 12, supplier 6: a pack of 6 at half the Amazon price. It is one sale and one parcel: fees and VAT on
  // that price, shipping and packaging once, by the weight of that pack. (Before: one single unit with full shipping.)
  const same = amazonPack === sup.pack;
  const mode = same ? "same" : "unit";
  // Owner, 28 Dec 2026: the supplier's Size and Pack are shown exactly as in his sheet (size 100pk, pack 8). On Amazon "100 Pack"
  // is the PACK, never a size. To compare them, Amazon's 100 pieces are one of the supplier's 100pk: 8 x 100pk against 100.
  const per = piecesPerUnit(result, candidate.amazonTitle || candidate.title, amazonPack, !!o.sizeText), n = (units: number) => piecesText(units, per);
  const modeText = same ? `Pack of ${n(packUsed)}: Amazon and supplier the same` : `Pack of ${n(packUsed)}: the smaller of Amazon ${n(amazonPack)} and supplier ${supPackText(sup.pack, result.size, per)}`;
  // the wording the sheet script looks for when it updates the Finder's own note: do not change without a new script version
  const noteText = same ? `Same pack (${amazonPack}): supplier pack price` : `Per unit: Amazon pack ${amazonPack}, supplier pack ${sup.pack}`;
  // Shipping and packaging at the full slab rate for the weight of the pack that is costed (0.47 kg x 3 = 1.41 kg)
  const weight = parcelWeight(candidate.amazonTitle || candidate.title, result.title + " " + (result.size || ""), packUsed, sup.unitKg, amazonPack);
  const st: ProfitSettings = { ...s, ...parcelCosts(weight.slot, s) };
  const base = { amazonPack, packUsed, per, mode, modeText, noteText, preset, presetFrom, feePct, feeFrom, feeOfAsins: way?.from === "search" ? way.asins : undefined, keepaFee: !!byKeepa && !!seen, keepaCat: byKeepa && seen ? seen.cat : undefined, listingPrice, weight } as const;
  if (!Number.isFinite(listingPrice) || !Number.isFinite(sup.packPrice)) return { ok: false, calc: null, ...base };
  const calc = same
    ? calculateProfit(listingPrice, sup.packPrice, st, preset, feePct ?? byKeepa?.pct)
    : calculateProfit(listingPrice * (packUsed / amazonPack), partCost(sup, packUsed), st, preset, feePct ?? byKeepa?.pct);
  const tooGood = !!calc && calc.net >= checkFromOf(s) - 1e-9 && !candidate.addedByYou && !isPriceOk(result, candidate);
  return { ok: true, calc, tooGood, ...base };
}

const gbp = (x: number | undefined) => (typeof x === "number" && Number.isFinite(x) ? `${x < 0 ? "-" : ""}£${Math.abs(x).toFixed(2)}` : "—");
const gbp4 = (x: number | undefined) => (typeof x === "number" && Number.isFinite(x) ? `${x < 0 ? "-" : ""}£${Math.abs(x).toFixed(4)}` : "—"); // the working
const gbpUnit = (x: number) => (Number.isFinite(x) ? gbp4(ceil4(x)).replace(/0{1,2}$/, "") : "—"); // £0.362, £2.76
const pc = (x: number | undefined) => (typeof x === "number" && Number.isFinite(x) ? `${x.toFixed(1)}%` : "—");
// Size and Pack of a listing are always both shown (owner, 28 Dec 2026: "these are the prime filters"):
//  "Multipack of 6 x 3 Vac Sacs" for a 3pk: Size 3, Pack 6. "100 Pack" for a 100pk names ONE number and calls it a pack: Pack 100
//  (his rule: "if Amazon has written pack, consider it as pack"), Size not in the title. Then this is 100: pieces shown per unit of yours.
const piecesPerUnit = (r: AmazonMatchRow, title: string, units: number, sizeTyped: boolean) => {
  const n = supplierCount(r.size || ""), t = timesToX(title || "");
  if (n < 2 || sizeTyped || units % 1 !== 0) return 1;
  const total = n * units;
  const pack = new RegExp(`\\b(?:multi-?pack|packs?|case|box|set|bundle)\\s*(?:of|-|:|\\()?\\s*${total}\\b(?!\\s*x\\s*\\d)|(?:^|[^\\dx.,]\\s*)\\b${total}\\s*-?\\s*(?:packs?|pk|multi-?pack)\\b(?!\\s*of\\s*\\d)`, "i");
  return pack.test(t) ? n : 1;
};
const supPackText = (pack: number, size: string | undefined, per: number) => (per > 1 ? `${pack} × ${(size || "").trim()}` : String(pack));
// Cost of some of the supplier's items: the unit cost to 4 decimals (£3.62 ÷ 10 = £0.3620), times how many;
// never more than the whole pack
const partCost = (sup: SupplierCost, n: number) => Math.min(ceil4(sup.unit) * n, n <= sup.pack ? sup.packPrice : Infinity);
const piecesText = (units: number, per: number) => String(Math.round(units * per * 100) / 100);
// The pack typed for a listing -> supplier units; undefined when it is not whole units of yours ("150" for your 100pk)
const unitsOfPieces = (pieces: number, per: number) => (pieces >= 1 && pieces % per === 0 ? pieces / per : pieces >= 1 && pieces < per ? pieces : undefined); // "8" at a 100 pack: 8 of your packs
const feeName = (k: ListingProfit) => (k.feePct ? `Own fee ${k.feePct}%` : k.feeFrom === "keepa" ? `Keepa ${k.calc?.refPct ?? ""}%` : k.feeFrom === "same" ? `Same sub-category ${k.calc?.refPct ?? ""}%` : k.feeFrom === "search" ? `Estimated from search results ${k.calc?.refPct ?? ""}%` : PRESETS[k.preset].name);
// Amazon price of one of your units (owner, 27 Dec 2026: for information only)
const amazonUnit = (k: ListingProfit) => (Number.isFinite(k.listingPrice) && k.amazonPack > 0 ? k.listingPrice / k.amazonPack : NaN);
const feeShort = (p: FeePreset) => PRESETS[p].name.replace(/ \d.*$/, "").replace(/ 1\d%$/, "");
// Amazon image URLs carry their size (…_AC_UL320_.jpg); the same photo at 1000 px is …_AC_SL1000_.jpg.
const largeAmazonImage = (c: AmazonSearchCandidate) => c.imageLarge || (c.imageUrl || "").replace(/\._[^/]*?_\.(jpg|jpeg|png|webp)$/i, "._AC_SL1000_.$1");

function downloadSelected(results: AmazonMatchRow[], fileName: string, s: ProfitSettings, regal: RegalCosts): void {
  const headers = [
    "Row", "EAN", "Brand", "Supplier title", "Size", "Supplier pack", "Supplier pack price", "Supplier unit cost", "Cost source", "Supplier image", "Supplier image from",
    "Amazon ASIN", "Amazon URL", "Amazon title", "Amazon price", "Amazon pack", "Costed as", "Selling price used", "Product cost used",
    "Fee category", "Category from", "Referral %", "Amazon fee", "VAT", "Shipping", "Packaging", "Parcel weight", "Gross profit", "Margin %", "ROI %", "Break-even",
    "Amazon image", "Found by", "From more results", "Sold by", "New offers", "Sales a month", "Rule",
  ];
  const rows = results.flatMap((result) => {
    const sup = supplierCostFor(result, regal, s);
    return selectedListings(result).map((candidate) => {
      const k = listingProfit(result, candidate, sup, s);
      const c = k.calc;
      const f = (x: number | undefined) => (c && typeof x === "number" && Number.isFinite(x) ? x.toFixed(2) : "");
      return [
        String(result.rowNumber), result.ean, result.brand, result.title, result.size, String(sup.pack), f(sup.packPrice) || (Number.isFinite(sup.packPrice) ? sup.packPrice.toFixed(2) : ""),
        Number.isFinite(sup.unit) ? sup.unit.toFixed(2) : "", sup.source, result.regalImageUrl, result.supplierImageFrom || (result.regalImageUrl ? "your file" : ""),
        candidate.asin, candidate.asin ? `https://www.amazon.co.uk/dp/${candidate.asin}` : candidate.productUrl, candidate.amazonTitle || candidate.title,
        Number.isFinite(k.listingPrice) ? k.listingPrice.toFixed(2) : candidate.price, piecesText(k.amazonPack, k.per), k.modeText, f(c?.price), f(c?.cog),
        feeName(k), k.presetFrom, c ? String(c.refPct) : "", f(c?.fees), f(c?.vat), f(c?.ship), f(c?.misc), k.weight.kg != null ? `${k.weight.kg} kg (${k.weight.slot})` : "assumed small", f(c?.net), c ? c.margin.toFixed(1) : "", c ? c.roi.toFixed(1) : "", f(c?.breakEven),
        largeAmazonImage(candidate), optionLabels[candidate.searchedBy] ?? candidate.searchedBy, candidate.fromMoreResults ? "yes" : "", sellerName(candidate.soldBy), String(realOffers(candidate.offers) ?? ""), saleTextOf(candidate.asin, candidate.bought), ((x) => `${RULE_TEXT[x.is]}: ${x.why}`)(ruleOf(result, candidate, k, s)),
      ].map((value) => formulaSafe(String(value ?? "")));
    });
  });
  const csv = Papa.unparse([headers, ...rows], { quotes: true });
  const blob = new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${fileName.replace(/\.[^.]+$/, "") || "amazon-matches"}-selected.csv`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}


// The supplier rows with any photo found for a missing one, to update the supplier file (owner, 2 Dec 14:10: optional).
function downloadSupplierPhotos(results: AmazonMatchRow[], fileName: string): void {
  const headers = ["Row", "EAN", "Title", "Pack", "Size", "Image URL", "Image from"];
  const seen = new Set<number>();
  const rows = results.filter((r) => !seen.has(r.rowNumber) && seen.add(r.rowNumber)).map((r) =>
    [String(r.rowNumber), r.ean, r.title, r.pack, r.size, r.regalImageUrl, r.supplierImageFrom || (r.regalImageUrl ? "your file" : "not found")].map((v) => formulaSafe(String(v ?? ""))));
  const csv = Papa.unparse([headers, ...rows], { quotes: true });
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName.replace(/\.[^.]+$/, "") || "supplier"}-with-photos.csv`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}


// ---------- Google Sheet (team sheet, tab Sheet3, Regal layout; owner 2 Dec 2026 15:29) ----------
type RegalSheet = { date: string; fields: string[]; rows: Record<string, Array<string | number>> };
// A product of the Regal list by its description ("SQUEAKY CLEAN - MICROFIBRE CLOTHS CO:PK"), for a product typed
// without its EAN. Same words (ignoring case, spaces, punctuation and the CO:XX origin) and, when given, the same size;
// nothing when two products fit.
const descKey = (t: string) => String(t || "").toUpperCase().replace(/\bCO:\s*[A-Z]{2}\b/g, " ").replace(/[^A-Z0-9]+/g, " ").trim();
const sizeKey = (t: string) => String(t || "").toLowerCase().replace(/[^a-z0-9.]/g, "");
function regalByTitle(sheet: RegalSheet | null, title: string, size: string): { ean: string; row: Array<string | number> } | null {
  if (!sheet || !title.trim()) return null;
  const di = sheet.fields.indexOf("Description"), si = sheet.fields.indexOf("Size");
  const want = descKey(title), wantSize = sizeKey(size);
  const hits = Object.entries(sheet.rows).filter(([, r]) => descKey(String(r[di] ?? "")) === want && (!wantSize || sizeKey(String(r[si] ?? "")) === wantSize));
  return hits.length === 1 ? { ean: hits[0][0], row: hits[0][1] } : null;
}
const SUPPLIER_FIELDS = ["New", "Category", "No", "Description", "Size", "Pack", "Layer", "Pallet", "Sterling Price", "Sterling Unit", "Free Stock",
  "PO", "Due Date", "EAN", "Case Barcode", "Origin", "Weight (kg)", "Width (m)", "Length (m)", "Height (m)", "Languages", "First Addresses"];
type SheetRow = Record<string, string | number>;

function sheetRowsFor(results: AmazonMatchRow[], source: ParsedSource | null, s: ProfitSettings, regal: RegalCosts, regalSheet: RegalSheet | null, offerName = ""): SheetRow[] {
  const today = new Date().toLocaleDateString("en-GB");
  const seen = new Set<string>();
  return results.flatMap((result) => {
    if (!result.selectedCandidateKeys?.length) return []; // nothing ticked on this product (speed: drawn on every change)
    const sup = supplierCostFor(result, regal, s);
    const fileRow = source?.rows[result.rowNumber - 1];
    const fromFile = (field: string) => {
      const i = source ? source.headers.findIndex((h) => h.trim().toLowerCase() === field.toLowerCase()) : -1;
      return i >= 0 && fileRow ? String(fileRow[i] ?? "").trim() : "";
    };
    const builtIn = regalSheet?.rows[String(result.ean || "").replace(/\D/g, "").replace(/^0+/, "")];
    let usedBuiltIn = false;
    const supplier: SheetRow = {};
    SUPPLIER_FIELDS.forEach((field, i) => {
      const own = fromFile(field);
      if (own) { supplier[field] = own; return; }
      if (builtIn && builtIn[i] !== "" && builtIn[i] !== undefined) { supplier[field] = builtIn[i]; usedBuiltIn = true; }
    });
    supplier["Description"] ||= result.title; supplier["Size"] ||= result.size; supplier["Pack"] ||= String(sup.pack);
    supplier["EAN"] ||= result.ean;
    if (offerName) { // the offer's own price, never the Regal list's (owner, 15 Dec 2026)
      if (Number.isFinite(sup.packPrice)) supplier["Sterling Price"] = Math.round(sup.packPrice * 10000) / 10000;
      if (Number.isFinite(sup.unit)) supplier["Sterling Unit"] = Math.round(sup.unit * 10000) / 10000;
    }
    if (Number.isFinite(sup.packPrice)) supplier["Sterling Price"] ||= sup.packPrice;
    if (Number.isFinite(sup.unit)) supplier["Sterling Unit"] ||= sup.unit;
    return selectedListings(result).flatMap((candidate) => {
      const dupKey = `${result.ean}|${candidate.asin}`;
      if (seen.has(dupKey)) return []; // the same product on two rows of the file: saved once
      seen.add(dupKey);
      const k = listingProfit(result, candidate, sup, s);
      const c = k.calc;
      const notes = [
        `Finder ${today}`, offerName ? `Offer: ${offerName}` : "", k.noteText, `fee ${feeName(k)}${candidate.category ? ` (${candidate.category})` : ""}, sold as a pack of ${k.packUsed}`,
        c ? `margin ${c.margin.toFixed(1)}%, ROI ${c.roi.toFixed(1)}%` : "no £ price",
        usedBuiltIn ? `supplier columns from the Regal sheet of ${regalSheet?.date}` : "",
      ].filter(Boolean).join("; ");
      return [{
        ...supplier,
        "Net Profit": c ? Math.round(c.net * 100) / 100 : "",
        "Selling Price (per unit)": c ? Math.round(c.price * 100) / 100 : Number.isFinite(k.listingPrice) ? k.listingPrice : "",
        "Amazon link": candidate.asin ? `https://www.amazon.co.uk/dp/${candidate.asin}` : candidate.productUrl,
        "Ref. ASIN": candidate.asin,
        Notes: notes,
      }];
    });
  });
}

// A ticked listing for the Shortlisted page (owner, 28-29 Dec 2026): the supplier's whole row, the Amazon listing and the working,
// as they are now. The key is the sheet's (EAN + ASIN); without a real EAN the title and size stand in for it.
type ShortlistMark = { id: number; seen: boolean; status: string; by: string; mine: boolean; decided: string; reason: string; at: number };
type ShortlistEntry = { key: string; title: string; sheetRow: SheetRow; data: Record<string, unknown> };
const shortlistKey = (r: AmazonMatchRow, asin: string) => `${eanDigits(realEan(r.ean)) || `${r.title}|${r.size || ""}`.toUpperCase().replace(/\s+/g, " ").trim()}|${asin}`;
function shortlistEntries(results: AmazonMatchRow[], source: ParsedSource | null, s: ProfitSettings, regal: RegalCosts, regalSheet: RegalSheet | null, fileName: string, offers: boolean, host: string, supplierName: string, codeOf: (row: number) => string, noOf: (row: number) => number): ShortlistEntry[] {
  const serialAt = (source?.headers ?? []).findIndex((h) => /^(?:#|index|(?:s|sr|sl|serial)\.?\s*(?:no|num|number|#)?\.?)$/i.test(h.trim())); // the sheet's own serial number column
  const seen = new Set<string>();
  return results.flatMap((r) => {
    if (!r.selectedCandidateKeys?.length) return [];
    const rows = sheetRowsFor([r], source, s, regal, regalSheet, offers ? fileName : ""), sup = supplierCostFor(r, regal, s), fileRow = source?.rows[r.rowNumber - 1];
    return selectedListings(r).flatMap((c) => {
      const key = shortlistKey(r, c.asin), sheetRow = rows.find((x) => x["Ref. ASIN"] === c.asin);
      if (!c.asin || !sheetRow || seen.has(key)) return [];
      seen.add(key);
      const k = listingProfit(r, c, sup, s), title = c.amazonTitle || c.title, early = readyPhotos.get(r.key), o = overrideOf(r, c), x = k.calc;
      return [{ key, title: r.title, sheetRow, data: {
        supplier: { name: supplierName || host || fileName, site: host, file: fileName, code: codeOf(r.rowNumber), no: noOf(r.rowNumber), serial: serialAt >= 0 ? String(fileRow?.[serialAt] ?? "").trim() : "", ean: r.ean, title: r.title, size: r.size, pack: sup.pack, packPrice: sup.packPrice, unit: sup.unit, kg: sup.unitKg ?? null, brand: brandOf(r),
          photo: photoOf(r), photoPage: r.supplierPage || early?.page || "" },
        amazon: { asin: c.asin, title, url: `https://www.amazon.co.uk/dp/${c.asin}`, image: largeAmazonImage(c) || c.imageUrl, brand: c.brandOnPage || "", soldBy: sellerName(c.soldBy), offers: realOffers(c.offers), category: c.category || "", price: k.listingPrice,
          buyBox: c.buyBox || "", bought: saleTextOf(c.asin, c.bought), size: o.sizeText || c.sizeFrom || (k.per > 1 ? measureText(title) || "single" : k.amazonPack > 1 && packsOfSupplierCount(title, supplierCount(r.size || "")) > 0 ? r.size : amazonSizeText(title) !== "—" ? amazonSizeText(title) : multipackOf(r.size || "") ? `${k.amazonPack} × your ${r.size}` : isSingleSize(r.size) ? "single item" : "not in title"), pack: piecesText(k.amazonPack, k.per) },
        calc: x ? { pack: piecesText(k.packUsed, k.per), price: x.price, cost: x.cog, fee: x.referral, feePct: x.refPct, feeName: feeName(k), vat: x.vat, vatPct: s.vatPct, shipping: x.ship, packaging: x.misc, total: x.totalCost, net: x.net, margin: x.margin, roi: x.roi, breakEven: x.breakEven } : {},
        row: (source?.headers ?? []).map((h, i) => [h.trim() || `Column ${i + 1}`, String(fileRow?.[i] ?? "").trim()] as const).filter(([, v]) => v), // pairs: a jsonb object would lose the sheet's order
        lines: breakdownOf(r, k, sup, s),
      } }];
    });
  });
}

// Fixed panel (owner, 3 Dec 2026): always visible at the left (bottom bar on narrower screens). Tick listings, press the
// button: they are added to Sheet3. A listing saved once (same EAN + ASIN) is never sent again from this browser.
const sheetKey = (row: SheetRow) => `${String(row["EAN"] ?? "").replace(/\D/g, "").replace(/^0+/, "")}|${String(row["Ref. ASIN"] ?? "")}`;

// The sheet link is built in and the PIN sits on the server (/api/sheet); a PIN typed in Settings is only needed when
// the server has none (owner, 3 Dec 2026 15:48).
type SheetCfg = { url: string; pin: string; pinOnServer?: boolean };
const sheetReady = (cfg: SheetCfg) => Boolean(cfg.pinOnServer) || cfg.pin.trim().length > 0;

// Shortlist (owner, 28-29 Dec 2026): the ticked listings go to the Shortlisted page, and to the Google Sheet as a backup.
// Update and Remove work on ticked listings that are on the sheet (owner, 25 Dec 2026).
function SheetSaver({ needSupplier, entries, marks, savedKeys, onSaved, onShortlisted, onRemoved, cfg, onOpenSettings, scriptOld, updateReady, anyTicked, onClearTicks, onDone }: {
  onDone: (keys: string[]) => void; // shortlisted, updated or removed: their ticks are used up (owner, 26 Dec 2026)
  anyTicked: boolean; onClearTicks: () => () => void; // unticks everything; gives back the undo
  needSupplier: boolean; entries: () => ShortlistEntry[]; marks: Map<string, ShortlistMark>; savedKeys: Set<string>; onSaved: (keys: string[]) => void; onShortlisted: () => void; onRemoved: (keys: string[]) => void; cfg: SheetCfg; onOpenSettings: () => void;
  scriptOld: boolean;
  updateReady: boolean; // the sheet's script has the safe Update (version 2, 25 Dec 2026): the first one overwrote notes and formulas
}) {
  const [state, setState] = useState<{ step: "idle" | "confirmRemove" | "saving" | "done" | "error"; text: string; warn?: string; undo?: () => void }>({ step: "idle", text: "" });
  const ready = sheetReady(cfg), pin = cfg.pinOnServer ? "" : cfg.pin.trim();
  const all = entries(), open = (e: ShortlistEntry) => ["shortlisted", "accepted"].includes(marks.get(e.key)?.status ?? "");
  const pending = all.filter((e) => !open(e)), listed = all.filter(open);
  const onSheet = all.filter((e) => savedKeys.has(sheetKey(e.sheetRow))), sheetOnly = onSheet.filter((e) => !open(e)); // removing a shortlisted one is done on its page
  const keysOf = (list: ShortlistEntry[]) => list.map((e) => sheetKey(e.sheetRow));
  async function call(action: "update" | "remove", list: ShortlistEntry[]) {
    const r = await fetch("/api/sheet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin, action, rows: list.map((e) => e.sheetRow) }) });
    const d = await r.json();
    if (!d.ok) throw new Error(/unknown action/i.test(String(d.error)) ? "The sheet's script is the old one: paste the new script once (see the note below), then try again." : d.error || "The sheet did not accept the rows.");
    return d as { updated?: number[]; missing?: string[]; removed?: number; formulas?: number };
  }
  const failed = (e: unknown) => setState({ step: "error", text: e instanceof Error ? e.message : String(e) });
  async function shortlist() {
    if (needSupplier) { setState({ step: "error", text: "Type the supplier's name first (top of this panel), so everyone knows who sells it." }); document.getElementById("supplier-name")?.focus(); return; }
    setState({ step: "saving", text: `Shortlisting ${pending.length}…` });
    try {
      let added: string[] = [], already: Array<{ key: string; status: string; by: string }> = [], sheet = "";
      for (let i = 0; i < pending.length; i += 50) {
        const d = await fetch("/api/shortlist", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "add", pin, items: pending.slice(i, i + 50).map((e) => ({ key: e.key, sheetRow: e.sheetRow, data: e.data })) }) }).then((r) => r.json());
        if (!d?.ok) throw new Error(d?.error || "Could not shortlist. Try again.");
        added = [...added, ...d.added]; already = [...already, ...d.already]; sheet ||= d.sheet;
      }
      const done = new Set(added), mine = pending.filter((e) => done.has(e.key)), gone = new Set([...added, ...already.map((x) => x.key)]);
      if (!sheet) onSaved(keysOf(mine));
      onShortlisted();
      onDone(keysOf(pending.filter((e) => gone.has(e.key)))); // else the tick would move on to Update and Remove
      const names = already.map((x) => `${pending.find((e) => e.key === x.key)?.title ?? "A product"}: already ${x.status} (shortlisted by ${x.by}).`);
      setState({ step: "done", text: `${added.length} shortlisted${added.length ? `${sheet ? "" : " and saved in the Google Sheet"}` : ""}. ${names.join(" ")}`.trim(),
        warn: sheet && added.length ? `They are safe on the Shortlisted page, but not in the Google Sheet: ${sheet} Use "Send again" there.` : undefined });
    } catch (e) { failed(e); }
  }
  async function update() {
    setState({ step: "saving", text: `Updating ${onSheet.length} row(s) on the sheet…` });
    try {
      const d = await call("update", onSheet);
      const miss = d.missing?.length ?? 0;
      onDone(keysOf(onSheet));
      if (miss) onRemoved(d.missing ?? []); // not on the sheet any more (deleted there by hand)
      setState({ step: "done", text: `Updated ${d.updated?.length ?? 0} row(s) on the sheet: selling price, profit, supplier cost and pack.${d.formulas ? ` ${d.formulas} cell(s) with a formula left as they are.` : ""}${miss ? ` ${miss} not on the sheet any more.` : ""}` });
    } catch (e) { failed(e); }
  }
  async function remove() {
    setState({ step: "saving", text: `Removing ${sheetOnly.length} listing(s) from the sheet…` });
    try {
      const d = await call("remove", sheetOnly);
      onRemoved(keysOf(sheetOnly));
      onDone(keysOf(sheetOnly));
      setState({ step: "done", text: `Removed ${d.removed ?? 0} row(s) from the sheet.` });
    } catch (e) { failed(e); }
  }
  const busy = state.step === "saving";
  return (
    <div className="side-sheet" aria-label="Shortlist">
      <div className="sheet-ticked">
        <span>Ticked: {pending.length} to shortlist · {listed.length} shortlisted already</span>
        <button type="button" className="pc-small-btn" disabled={busy || !anyTicked} title="Unticks every listing of this file, on all pages. The Shortlisted page and the Google Sheet do not change."
          onClick={() => { const n = all.length, undo = onClearTicks(); setState({ step: "done", text: `${n ? `${n} listing${n === 1 ? "" : "s"} unticked` : "All ticks cleared"}. Nothing else was changed.`, undo }); }}>Clear ticks</button>
      </div>
      <button type="button" className="primary-button" disabled={busy || !pending.length} onClick={() => void shortlist()} style={{ width: "100%", justifyContent: "center" }}
        title="Puts the ticked listings on the Shortlisted page, with everything as it is now, and in the Google Sheet as a backup">
        {busy ? "Working…" : `Shortlist ${pending.length || ""}`}
      </button>
      <a href="/shortlist" target="_blank" rel="noreferrer" className="pc-link">Open the Shortlisted page (new tab)</a>
      <div className="sheet-btns">
        <button type="button" className="secondary-button" disabled={!ready || busy || !onSheet.length || !updateReady} onClick={() => void update()}
          title={!updateReady ? "Needs the new sheet script (note below)" : "On the Google Sheet, for the ticked listings: selling price, profit, supplier cost, pack and the Finder's own note. Your notes, formulas and other columns are not touched"}>Update sheet {onSheet.length || ""}</button>
        <button type="button" className="secondary-button sheet-remove" disabled={!ready || busy || !sheetOnly.length || scriptOld} onClick={() => setState({ step: "confirmRemove", text: "" })}
          title={scriptOld ? "Needs the new sheet script (note below)" : "Deletes the ticked listings' rows from the Google Sheet (asks first). A shortlisted product is removed on the Shortlisted page"}>Remove {sheetOnly.length || ""}</button>
      </div>
      {state.step === "confirmRemove" ? (
        <div role="alertdialog" className="sheet-confirm sheet-confirm-red">
          <p>Delete {sheetOnly.length} row(s) from the Google Sheet? This can&apos;t be undone from here.</p>
          <ul>{sheetOnly.slice(0, 30).map((e) => <li key={e.key}>{e.title} ({String(e.sheetRow["Ref. ASIN"] ?? "")})</li>)}</ul>
          <button type="button" className="primary-button sheet-remove-go" onClick={() => void remove()}>Delete {sheetOnly.length} from sheet</button>{" "}
          <button type="button" className="text-button" onClick={() => setState({ step: "idle", text: "" })}>Cancel</button>
        </div>
      ) : state.text ? <p role="status" style={{ margin: 0, fontSize: "12px", color: state.step === "error" ? "#b42318" : state.step === "done" ? "#0f7a3d" : "#475569" }}>{state.text}{state.undo ? <> <button type="button" className="pc-link sheet-undo" onClick={() => { state.undo?.(); setState({ step: "idle", text: "" }); }}>Undo</button></> : null}</p> : null}
      {state.warn ? <p role="alert" className="warn-text" style={{ margin: 0, fontSize: "12px" }}>{state.warn}</p> : null}
      {(scriptOld || !updateReady) && ready && onSheet.length ? <p className="side-muted warn-text" style={{ margin: 0, fontSize: "12px" }}>{scriptOld ? "Update and Remove need" : "Update is off until the sheet has"} the new sheet script (steps in sheets/README.md).</p> : null}
      {!ready ? <button type="button" className="text-button side-linkbtn" onClick={onOpenSettings}>Type the sheet PIN in Settings</button> : null}
    </div>
  );
}

// One-time setup, out of the way (owner, 3 Dec 2026 15:14: "a small dropdown like popup for options that need only one
// time setup"): Google Sheet link and PIN, profit settings, the supplier website check, how the search works.
function SettingsPopup({ onClose, cfg, onCfg, profit, onProfit, supplierGate, onSupplierGate, running }: {
  onClose: () => void; cfg: SheetCfg; onCfg: (c: SheetCfg) => void; profit: ProfitSettings; onProfit: (p: Partial<ProfitSettings>) => void;
  supplierGate: boolean; onSupplierGate: (v: boolean) => void; running: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="settings-backdrop" onClick={onClose}>
      <div className="settings-pop" role="dialog" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <div className="settings-head"><strong>Settings</strong><span className="pc-muted">Set once, kept in this browser</span><button type="button" className="pc-small-btn" onClick={onClose}>Close</button></div>
        <section>
          <h3>Google Sheet (Sheet3)</h3>
          {cfg.pinOnServer ? (
            <span className="pc-good" style={{ fontSize: "12px" }}>Ready: the sheet link and PIN are built in. Nothing to set.</span>
          ) : (
            <>
              <input aria-label="Sheet PIN" placeholder="PIN" type="password" value={cfg.pin} onChange={(e) => onCfg({ ...cfg, pin: e.target.value })} />
              <span className={sheetReady(cfg) ? "pc-good" : "pc-muted"} style={{ fontSize: "12px" }}>{sheetReady(cfg) ? "Ready (sheet link built in)" : "The sheet link is built in. Type the PIN from the sheet's Apps Script."}</span>
            </>
          )}
        </section>
        <section>
          <h3>Search</h3>
          <label className="side-check">
            <input type="checkbox" checked={supplierGate} onChange={(e) => onSupplierGate(e.target.checked)} disabled={running} />
            Regal products: check the EAN on regalsales.co.uk before searching. An EAN Regal does not list (discontinued) is not searched on Amazon
          </label>
        </section>
        <section>
          <h3>Profit</h3>
          <ProfitSettingsBar s={profit} onChange={onProfit} open />
        </section>
        <section>
          <h3>How the search works</h3>
          <p className="side-muted">
            For each product: brand + title + size, then brand + size, then brand + size + pack + title (and the brand as Amazon spells it). Brand and size must match and the listing must share at least one product word; a different pack size is the same product. Every results page is read. Selling price = lowest new offer. Amazon requests stay 3 seconds apart in a pinned Amazon tab in your Chrome; a CAPTCHA stops the run. Any file size: the products go to the extension in batches of {EXTENSION_BATCH}.
          </p>
        </section>
      </div>
    </div>
  );
}

function ProfitSettingsBar({ s, onChange, open }: { s: ProfitSettings; onChange: (patch: Partial<ProfitSettings>) => void; open?: boolean }) {
  const field = (key: "ship" | "misc" | "vatPct" | "dsfPct" | "targetRoi" | "minProfit" | "checkFrom", label: string, step: string) => (
    <label style={{ display: "grid", gap: "3px", fontSize: "12px", color: "#000" }}>
      {label}
      <input type="number" step={step} min="0" value={s[key] ?? (key === "minProfit" ? 0.5 : key === "checkFrom" ? 3 : 0)} onChange={(e) => onChange({ [key]: parseFloat(e.target.value) || 0 })}
        style={{ width: "110px", padding: "5px 7px", border: "1px solid #cbd5e1", borderRadius: "6px", fontSize: "14px" }} />
    </label>
  );
  const extra = (key: "shipMed" | "shipHeavy" | "miscMed", label: string, dflt: number) => (
    <label style={{ display: "grid", gap: "3px", fontSize: "12px", color: "#000" }}>
      {label}
      <input type="number" step="0.01" min="0" value={s[key] ?? dflt} onChange={(e) => onChange({ [key]: parseFloat(e.target.value) || 0 })}
        style={{ width: "110px", padding: "5px 7px", border: "1px solid #cbd5e1", borderRadius: "6px", fontSize: "14px" }} />
    </label>
  );
  return (
    <details open={open} style={{ margin: "4px 0 8px", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "10px 14px", background: "#fff" }}>
      <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: "12px" }}>Shipping {gbp(s.ship)} / {gbp(s.shipMed ?? 2.7)} · packaging {gbp(s.misc)} / {gbp(s.miscMed ?? 0.35)} by weight · fee category automatic</summary>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", marginTop: "10px" }}>
        {field("ship", "Shipping under 2 kg £", "0.01")}
        {extra("shipMed", "Shipping 2–15 kg £", 2.7)}
        {extra("shipHeavy", "Shipping over 15 kg £", 4.59)}
        {field("misc", "Packaging under 2 kg £", "0.01")}
        {extra("miscMed", "Packaging 2 kg and over £", 0.35)}
        {field("vatPct", "VAT %", "0.1")}
        <label style={{ display: "grid", gap: "3px", fontSize: "12px", color: "#000" }}>
          <span><input type="checkbox" checked={s.dsfOn !== false} onChange={(e) => onChange({ dsfOn: e.target.checked })} /> Digital services fee %</span>
          <input type="number" step="0.1" min="0" value={s.dsfPct} disabled={s.dsfOn === false} onChange={(e) => onChange({ dsfPct: parseFloat(e.target.value) || 0 })}
            style={{ width: "110px", padding: "5px 7px", border: "1px solid #cbd5e1", borderRadius: "6px", fontSize: "14px" }} />
        </label>
        {field("targetRoi", "Target ROI % (max buy)", "1")}
        {field("minProfit", "Profitable from £ gross profit", "0.05")}
        {field("checkFrom", "Suspicious from £ (0 = never)", "0.5")}
        <label style={{ display: "grid", gap: "3px", fontSize: "12px", color: "#000" }}>
          Fee category when Amazon shows none
          <select value={s.preset} onChange={(e) => onChange({ preset: e.target.value as FeePreset })} style={{ padding: "5px 7px", fontSize: "14px" }}>
            {Object.entries(PRESETS).map(([key, p]) => <option key={key} value={key}>{p.name}</option>)}
          </select>
        </label>
        <label style={{ display: "grid", gap: "3px", fontSize: "12px", color: "#000" }}>
          Cost column in your file is
          <select value={s.costIs ?? "pack"} onChange={(e) => onChange({ costIs: e.target.value as "pack" | "unit" })} style={{ padding: "5px 7px", fontSize: "14px" }}>
            <option value="pack">the pack (sterling) price</option>
            <option value="unit">the unit price</option>
          </select>
        </label>
      </div>
      <p style={{ margin: "8px 0 0", fontSize: "12px", color: "#000" }}>
        The smaller pack is costed (Amazon 3, supplier 12: a pack of 3; Amazon 12, supplier 6: a pack of 6). Selling price = the Amazon price for that many; product cost = supplier unit cost × that many; referral fee and VAT on that selling price; shipping and packaging once, by the weight of that pack.
        A gross profit of the “Suspicious from” amount or more gets “Check the price” and counts as profitable only after you press “Price is OK”.
        Fee category comes from the Amazon product page. Same formula as sellerassistant.app (FBM): selling price = lowest new offer. Saved in this browser.
      </p>
    </details>
  );
}

function AsinChip({ asin, url }: { asin: string; url: string }) {
  const [copied, setCopied] = useState(false);
  if (!asin) return null;
  const copy = (event: React.MouseEvent) => {
    event.stopPropagation();
    navigator.clipboard?.writeText(asin).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1200); }).catch(() => {});
  };
  return (
    <span className="pc-asin" style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }} onClick={(e) => e.stopPropagation()}>
      <span className="pc-asin-code" style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: "14px", fontWeight: 700, color: "#000", background: "#fef3c7", border: "1px solid #f59e0b", borderRadius: "6px", padding: "2px 8px", userSelect: "all", letterSpacing: "0.5px" }}>{asin}</span>
      <button type="button" onClick={copy} title="Copy ASIN" style={{ display: "inline-flex", alignItems: "center", gap: "3px", fontSize: "12px", padding: "2px 8px", border: "1px solid #cbd5e1", borderRadius: "6px", background: copied ? "#dcfce7" : "#fff", cursor: "pointer" }}>
        {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}{copied ? "Copied" : "Copy"}
      </button>
      <a href={url} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: "3px", fontSize: "12px", color: "#2563eb" }}>
        Product page <ExternalLink size={11} aria-hidden="true" />
      </a>
      <a href={`https://keepa.com/#!product/2-${asin}`} target="_blank" rel="noreferrer" title="Keepa's free Amazon UK price history chart for this listing" style={{ display: "inline-flex", alignItems: "center", gap: "3px", fontSize: "12px", color: "#2563eb" }}>
        Price history <ExternalLink size={11} aria-hidden="true" />
      </a>
    </span>
  );
}


type ListingDetails = { priceFrom?: string; price?: string; category?: string; image?: string; error?: string;
  brand?: string; soldBy?: string; offers?: number; sellerChecked?: boolean; sizeText?: string; units?: number; bullets?: string; bought?: string; breadcrumb?: string };
// hasSize: the product page's size details were read too (extension 1.8.0+)
type SellerInfo = { brand: string; soldBy: string; offers: number; hasSize?: boolean; sizeText?: string; units?: number; price?: string; bullets?: string; category?: string; path?: string };

// "Other sizes" listing whose title gives no size, checked on its product page (owner, 11 Dec 2026): close title,
// no size in the title. When the page shows the supplier's size it becomes a match.
const CLOSE_HIT = 0.66;
const PAGE_SIZE = 50;
// AI title reader (owner, 14 Dec 2026): its units count unless low confidence or the listing was added by hand
const aiUnitsOf = (c: AmazonSearchCandidate) => (c.ai && c.ai.confidence !== "low" && !c.addedByYou ? c.ai.units : 0);
// Units of one listing (owner, 15 Dec 2026): the product page's "Number of items" > the AI > the title reader when it is
// sure > the extension's count. The title reader handles most titles, so the AI only reads the ones it is not sure about.
const titleReadOf = (result: AmazonMatchRow, c: AmazonSearchCandidate) => readTitle(c.amazonTitle || c.title, result.size || "");
// "10 SPONGE SCOURER JUMBO PK10" for your 10pk (product 139): one pack or ten? "Number of items: 10" on the page does not say it either, nor can
// the AI know. Only a page that names the whole count (100) settles it, or the pack you type
const saidTwice = (result: AmazonMatchRow, c: AmazonSearchCandidate) => {
  const t = c.addedByYou ? null : titleReadOf(result, c);
  return !!t?.twice && +(c.countFrom?.match(/product page: (\d+) item/)?.[1] ?? 0) !== (t.atLeast ?? 0) * supplierCount(result.size || "");
};
function unitsOf(result: AmazonMatchRow, c: AmazonSearchCandidate): number {
  const ext = c.packCount && c.packCount > 0 ? c.packCount : 1;
  // Your size is a multipack (2x45g): the title first, then the AI; the page's "Number of items" may count pieces or packs
  if (multipackOf(result.size || "") && !c.addedByYou) {
    const t = titleReadOf(result, c), items = +(c.countFrom?.match(/product page: (\d+) item/)?.[1] ?? 0);
    return t.sure ? t.units : aiUnitsOf(c) || (items ? unitsForItems(items, result.size || "") : t.units);
  }
  // "3 SCENTS" is one refill (31 Dec 2026): counts saved before that, by the AI or from the product page, took it for 3 pieces
  if (/^\s*\d+\s*scents?\s*$/i.test(result.size || "") && !c.addedByYou) {
    const t = titleReadOf(result, c), items = +(c.countFrom?.match(/product page: (\d+) item/)?.[1] ?? 0);
    return t.sure && t.counted ? t.units : Math.max(items, t.units, t.atLeast ?? 0);
  }
  if (saidTwice(result, c)) return Math.max(ext, titleReadOf(result, c).atLeast ?? 1); // the bigger count is costed until you settle it
  if (c.countFrom || c.addedByYou) return ext;
  const ai = aiUnitsOf(c);
  if (ai) return ai;
  const t = titleReadOf(result, c);
  return t.sure ? t.units : Math.max(ext, t.atLeast ?? 0);
}
// The AI reads a listing only when the title reader is not sure of its count, or the title words say it may be another
// variant (owner, 15 Dec 2026: "AI will simply pick the data what we need" - not every listing of every product)
// AI credits only for close matches (owner, 18 Dec 2026): the size / pack unit matches the supplier's (a match, not an
// Other size or another unit size) and at least half of the supplier title's words are in the listing
function needsAi(result: AmazonMatchRow, c: AmazonSearchCandidate): boolean {
  if (titleReadOf(result, c).twice) return false; // the title and the page do not say it: nor can the AI
  if (c.ai || c.addedByYou || savedOverrideOf(result, c)?.units) return false; // a pack count you typed needs no AI
  if (c.sizeMatch === false || unitStatus(result, c) === "other") return false;
  if ((c.titleHit ?? c.titleScore ?? 0) < 0.5) return false;
  if ((!c.countFrom || multipackOf(result.size || "")) && !titleReadOf(result, c).sure) return true;
  if (!dictionaryReady()) return false;
  const m = titleMatchOf(result, c);
  // Another model (TWISTER vs ZigZag) is clear from the title alone: no AI credit (owner, 21 Dec 2026)
  if (m.otherModel || m.kind) return false;
  return m.label === "variant" || m.label === "mixed" || m.giftSet;
}
// Apply AI reads to one product: matches get their units; an Other sizes listing the AI is sure is the supplier's size
// moves to the matches
function withAiReads(result: AmazonMatchRow, reads: Record<string, AiRead>): AmazonMatchRow {
  const candidates = result.candidates.map((c) => (reads[c.asin] && !c.ai ? { ...c, ai: reads[c.asin] } : c));
  const promoted: AmazonSearchCandidate[] = [];
  const otherSizes: OtherSizeListing[] = [];
  for (const o of result.otherSizes ?? []) {
    const a = reads[o.asin] ?? o.ai;
    if (a && a.sameSize && a.confidence === "high" && !candidates.some((c) => c.asin === o.asin)) {
      promoted.push({ asin: o.asin, title: o.title, amazonTitle: o.title, imageUrl: o.image, productUrl: o.url || `https://www.amazon.co.uk/dp/${o.asin}`, price: o.price,
        priceSource: o.price ? "search page" : "", tier: "high", reason: "", titleScore: o.titleHit, titleHit: o.titleHit, eanMatch: false, brandMatch: true,
        sizeMatch: true, packCount: a.units, amazonPackCount: a.units, searchedBy: "AI title reader", bought: o.bought, ai: a });
    } else otherSizes.push(a && !o.ai ? { ...o, ai: a } : o);
  }
  return { ...result, candidates: [...candidates, ...promoted], otherSizes };
}
// Items on a product page in the supplier's units: 30 items for "30's" = 1; 45 for "15's" = 3
const unitsForItems = (items: number, size: string) => {
  const n = supplierCount(size) || multipackOf(size)?.k || 0; // 2 items for "2x45g" = 1
  if (!n) return items;
  if (items === n) return 1;
  return items > n && items % n === 0 ? items / n : items;
};
const needsPageSize = (result: AmazonMatchRow, o: OtherSizeListing) =>
  !o.pageSize && (o.titleHit ?? 0) >= CLOSE_HIT && !!result.size && !titleHasSize(result.size, o.title);
function withPageSize(result: AmazonMatchRow, info: Record<string, SellerInfo>): AmazonMatchRow {
  const others = result.otherSizes ?? [];
  if (!others.some((o) => info[o.asin]?.hasSize)) return result;
  const promoted: AmazonSearchCandidate[] = [];
  const rest: OtherSizeListing[] = [];
  for (const o of others) {
    const d = info[o.asin];
    if (!d?.hasSize) { rest.push(o); continue; }
    const price = o.price || (/^£/.test(d.price || "") ? d.price! : "");
    if (d.sizeText && result.size && sizeInText(result.size, d.sizeText) && !titleHasSize(result.size, o.title)) {
      promoted.push({ asin: o.asin, title: o.title, amazonTitle: o.title, imageUrl: o.image, productUrl: o.url || `https://www.amazon.co.uk/dp/${o.asin}`, price,
        priceSource: price ? (o.price ? "search page" : "product page") : "", tier: (o.titleHit ?? 0) >= CLOSE_HIT ? "high" : "low", reason: "",
        titleScore: o.titleHit, titleHit: o.titleHit, eanMatch: false, brandMatch: true, sizeMatch: true, packCount: d.units ? unitsForItems(d.units, result.size || "") : 1,
        amazonPackCount: d.units ? unitsForItems(d.units, result.size || "") : 1, searchedBy: "product page size", bought: o.bought, sizeFrom: `product page: ${d.sizeText}`,
        ...(d.path ? { path: d.path, category: d.category, categorySource: "product page" } : {}), brandOnPage: d.brand, soldBy: d.soldBy, offers: d.offers, sellerChecked: true });
    } else rest.push({ ...o, price, pageSize: d.sizeText || "no size on the product page", pageUnits: d.units ? unitsForItems(d.units, result.size || "") : undefined });
  }
  return { ...result, candidates: [...result.candidates.filter((c) => !promoted.some((p) => p.asin === c.asin)), ...promoted], otherSizes: rest };
}
const versionAtLeast = (v: string, min: string) => {
  const a = v.split(".").map((x) => parseInt(x, 10) || 0), b = min.split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) { if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0); }
  return true;
};

// ---------- Product card (owner, 3 Dec 2026 12:20): supplier fixed on the left, Amazon listings scroll on the right ----------
// Every listing row is a side-by-side comparison at a glance (photo, title, size, pack, price, profit); a click opens the
// full comparison table and the profit breakdown. Filter: profitable listings by default, all on request.

export type ListingSort = "profit" | "match";
export type ListingFilter = "best" | "profitable" | "low" | "loss" | "all" | "amazon" | "other" | "variant" | "private";
// Who sells the listing (owner, 29 Dec 2026): the seller of the Buy Box, read with the brand on the product page
function SellerChip({ c }: { c: { sellerChecked?: boolean; soldBy?: string; offers?: number } }) {
  if (!c.sellerChecked) return null;
  const name = sellerName(c.soldBy), amazon = isAmazonSeller(c.soldBy), offers = realOffers(c.offers) ?? 0, more = offers > 1 ? ` · ${offers} offers` : "";
  return <span className={`pc-chip${amazon ? " pc-amazon-sells" : ""}`} title={amazon ? "Amazon itself sells this listing" : name ? "Seller of the main offer on the Amazon page, when it was read" : "The Amazon page named no seller, for example because there is no main offer"}><b>Seller</b> {name || "not shown"}{more}</span>;
}

// Size written in an Amazon title for the "Other sizes" tag: "4 count × pack of 2", "4 Washups", "500ml".
// Cards are drawn again only when their own data changes (owner, 23 Dec 2026: 1,600+ products made the page so slow that
// buttons did not react). Callbacks are left out of the comparison: the page passes ones that always call its latest code.
// "globals" changes when the shared lookups the cards read (dictionary, variants, brand and price checks) change.
// Shortlisted from here: said on the listing, and taken off again without leaving the search (owner, 29 Dec 2026)
function ShortLine({ mark, onRemove }: { mark: ShortlistMark; onRemove?: (id: number) => Promise<string> }) {
  const [step, setStep] = useState<"" | "ask" | "busy">(""), [error, setError] = useState("");
  const who = mark.mine ? "you" : mark.by;
  return (
    <div className={`short-line is-${mark.status}`} onClick={(e) => e.stopPropagation()}>
      <span>{mark.status === "shortlisted" ? <>Shortlisted by <b>{who}</b></> : <>{mark.status === "accepted" ? "Accepted" : "Rejected"} by <b>{mark.decided}</b>{mark.reason ? <> “{mark.reason}”</> : null}</>}</span>
      {mark.status === "shortlisted" && mark.mine && onRemove ? (mark.seen ? <small>Another user has seen it: it can&apos;t be removed any more</small>
        : step === "ask" ? <span role="alertdialog" aria-label="Remove from Shortlisted?">Remove from Shortlisted?{" "}
          <button type="button" className="pc-small-btn is-red" onClick={() => { setStep("busy"); setError(""); void onRemove(mark.id).then((e) => { setError(e); setStep(""); }); }}>Yes, remove</button>{" "}
          <button type="button" className="pc-small-btn" onClick={() => setStep("")}>No</button></span>
        : <button type="button" className="pc-small-btn" disabled={step === "busy"} onClick={() => setStep("ask")}>{step === "busy" ? "Removing…" : "Remove"}</button>) : null}
      {error ? <small role="alert" className="pc-bad">{error}</small> : null}
    </div>
  );
}
type ProductOrder = "file" | "profitable" | "highest" | "month";
type ProductCardProps = React.ComponentProps<typeof ProductCardView> & { globals?: unknown };
const CARD_DATA: Array<keyof ProductCardProps> = ["result", "earlyPhoto", "shortMarks", "profit", "defaultFilter", "extensionReady", "savedKeys", "busy", "position", "total", "activity", "queueAhead", "teamNote", "queued", "listingSort", "globals", "info", "supplierSearch", "supplierCode", "focusAt"];
const sameSup = (a: SupplierCost, b: SupplierCost) => a === b || (Object.keys(a) as Array<keyof SupplierCost>).every((k) => Object.is(a[k], b[k]));
const ProductCard = React.memo(function ProductCard({ globals: _globals, ...props }: ProductCardProps) {
  void _globals;
  return <ProductCardView {...props} />;
}, (a, b) => CARD_DATA.every((k) => Object.is(a[k], b[k])) && sameSup(a.sup, b.sup)
  && !a.onPhotoNow === !b.onPhotoNow && !a.onReadPages === !b.onReadPages && !a.onCheckPack === !b.onCheckPack);

// Supplier title words found in the Amazon title in bold green (owner, 8 Dec 2026), plus a label chip.
function HighlightedTitle({ title, m }: { title: string; m: TitleMatch }) {
  return <>{highlightParts(title, m.hits).map((p, i) => (p.hit ? <b key={i} className="pc-hit">{p.text}</b> : <React.Fragment key={i}>{p.text}</React.Fragment>))}</>;
}
const LABEL_TEXT: Record<string, [string, string, string]> = {
  all: ["ok", "✔ All words", "Every word of your title is in this listing"],
  mixed: ["warn", "All words + another variant", "Every word of your title is here, but it also names another product of the brand (mixed pack?)"],
  missing: ["warn", "Words missing", "Not every word of your title is in this listing: check by eye"],
  variant: ["bad", "✘ Different variant", "This listing names another product of the same brand from your supplier list"],
};
function TitleChips({ m }: { m: TitleMatch }) {
  const [cls, text, tip] = LABEL_TEXT[m.label];
  return (
    <>
      <span className={`pc-chip ${cls}`} title={tip}>{text}</span>
      {m.missing.length ? <span className="pc-chip bad" title="Words of your title not in this listing"><b>Missing</b> {m.missing.join(", ")}</span> : null}
      {m.important.length && !m.missingImportant.length ? <span className="pc-chip ok" title={`Has the words that only some results have: ${m.important.join(", ")}`}>Close match</span> : null}
      {m.giftSet ? <span className="pc-chip warn" title="Gift set / box / hamper while your product is not">Gift set</span> : null}
      {m.kind ? <span className="pc-chip bad" title="Another kind of product or packing than yours">{m.kind}</span> : null}
      {m.specs.map((x) => <span key={x} className="pc-chip bad" title="Another spec of the product (ply, in-1, SPF, size, bio / non-bio, soft / medium ...)">{x}</span>)}
      {m.otherVariant.length ? <span className="pc-chip bad" title="Words of another product of this brand in your supplier list"><b>Other variant</b> {m.otherVariant.join(", ")}</span> : null}
      {m.otherModel ? <span className="pc-chip bad" title="Your product's name is not in this listing and the listing names its own after the brand: another product (moved to Other variants)"><b>Other model</b> {m.otherModel.theirs.join(" ")} · yours {m.otherModel.yours.join(" ")}</span> : null}
    </>
  );
}

// How many of the supplier's units one "other size" listing holds, as a first guess the owner can change
// (owner, 8 Dec 2026: LUX 80g soap, supplier unit = 3pk, Amazon "80 g, 12-Pack" = 4 supplier units).
function piecesInTitle(title: string): number {
  const t = timesToX(title).toLowerCase();
  // "6 x 185 ml" = 6 (the number before x first), "Bacofoil 3 x Zipper Bags" = 3 (owner, 14 Dec 2026), "80 g x 3" = 3
  const m = t.match(/pack of (\d+)/) || t.match(/(\d+)\s*[- ]?\s*(?:pack|pk|count|ct|pcs|pieces|bars|rolls)\b/)
    || t.match(/(\d+)\s*x\s*\d+(?:[.,]\d+)?(?!\s*(?:cm|mm|m|in|inch|inches|")\b)(?![\d.,])(?!\s*x\s*\d)/) || (lengthCount(t) ? [String(lengthCount(t)), String(lengthCount(t))] : null)
    || t.match(/(?:^|[^\d.,])(\d+)\s*x\s+[a-z]/)
    || t.match(/\bx\s*(\d+)\b(?!\s*(?:cm|mm|m|in|inch|inches)\b)(?!\s*x\s*\d)/);
  return m ? +m[1] : 1;
}
// Supplier count sizes: "15's", "6pk", "10 pack", "12 count"
const supplierCountWord = (size: string) => (size || "").trim().replace(/^\d+\s*/, "").toLowerCase(); // "3pk" -> "pk"
const supplierCount = (size: string) => { const m = (size || "").trim().match(/^(\d+)\s*(?:'?s|pk|packs?|count|ct|pcs|pieces|x)?$/i); return m ? +m[1] : 0; };
function guessUnits(title: string, supplierSize: string): number {
  const n = supplierCount(supplierSize);
  const times = nTimesWord(title);
  if (times > 1) return times; // "3 x Zipper Bags" = 3 of the supplier's units
  const packs = packsOfSupplierCount(title, n);
  if (packs > 1) return packs; // "3 x 3 Vac Sacs" for 3pk = 3 units
  const m = piecesInTitle(title);
  if (n > 1 && m >= n && m % n === 0) return m / n;
  if (n > 1 && m > n) return m / n; // "45 bags" for your 10pk: 4.5, not 45 of your packs
  if (m > 1) return m;
  // "(45 Bags)" for 15 bags a unit = 3 units
  const tot = timesToX(title).toLowerCase().match(/(\d+)\s*(?:bags?|sheets?|wipes|rolls?|tablets?|tabs|pods|capsules?|caps|pads?|cloths?|sponges?|scourers?|sachets?|liners?|towels?|pieces|pcs)\b/);
  if (n > 1 && tot && +tot[1] > n && +tot[1] % n === 0) return +tot[1] / n;
  return m;
}

// Other sizes / Other variants row (owner, 14 Dec 2026): opens like a match, with the full side-by-side comparison, large
// photos and the cost working, so a listing can be costed per unit or per pack by hand before "Add as a match".
function OtherSizeRow({ o, result, sup, profit, onAdd, match, packCount, onZoom, onReadPage, extensionReady = false, moved, onUndoMove, typedSize, onCheckBrand, checkingBrand, brandError }: {
  onCheckBrand?: () => void; checkingBrand?: "this" | "another"; brandError?: string; // read the brand before adding it (owner, 26 Dec 2026)
  typedSize?: string; // the size you typed that sent it here
  o: OtherSizeListing; result: AmazonMatchRow; sup: SupplierCost; profit: ProfitSettings;
  onAdd?: (o: OtherSizeListing, units: number, price: number, fee: OwnFee) => void;
  match?: TitleMatch; packCount?: number; // set for "Other variants": same size, another variant
  onZoom?: (c: AmazonSearchCandidate) => void; onReadPage?: (asins: string[]) => Promise<void>; extensionReady?: boolean;
  moved?: Moved; onUndoMove?: () => void; // moved here by you (owner, 24 Dec 2026): shown with an undo
}) {
  const [units, setUnits] = useState<number>(() => packCount || (o.ai && o.ai.confidence !== "low" ? o.ai.units : 0) || o.pageUnits || guessUnits(o.title, result.size));
  const [price, setPrice] = useState<number>(() => parsePounds(o.price));
  const [preset, setPreset] = useState<FeePreset | undefined>(() => savedOverrides.get(`${eanDigits(result.ean)}|${o.asin}`)?.preset as FeePreset | undefined);
  const [feePct, setFeePct] = useState<number | undefined>(() => savedOverrides.get(`${eanDigits(result.ean)}|${o.asin}`)?.feePct);
  const [open, setOpen] = useState(false);
  const [keepa, setKeepa] = useState(false);
  const [reading, setReading] = useState(false);
  const amazonSize = otherSizeText(o.title) || (amazonSizeText(o.title) !== "—" ? amazonSizeText(o.title) : "");
  const trial: AmazonSearchCandidate = { asin: o.asin, title: o.title, amazonTitle: o.title, imageUrl: o.image, productUrl: o.url, price: o.price,
    tier: "high", reason: "", titleScore: o.titleHit, eanMatch: false, sizeMatch: true, brandMatch: true, packCount: units, searchedBy: "other size" };
  const trialResult = { ...result, overrides: { [o.asin]: { units, price: price > 0 ? price : undefined, preset, feePct } } };
  useSalesOf([o.asin]); // a fee from Keepa changes the profit
  const k = listingProfit(trialResult, trial, sup, profit);
  const c = k.calc;
  const min = minProfitOf(profit);
  return (
    <div data-asin={o.asin} className={`pc-row-wrap${open ? " is-open" : ""}${soldByAmazon(o) ? " is-amazon" : ""}`}>
    <div className="pc-row pc-other-row" onClick={() => setOpen(!open)} role="button" tabIndex={0} aria-expanded={open}
      onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) setOpen(!open); }} title="Open: side-by-side check, large photos and the cost working">
      <div onClick={(e) => { e.stopPropagation(); onZoom?.(trial); }} title="Compare the photos large" className="pc-zoomable">
        <PhotoBox src={o.image} alt={`Amazon photo: ${o.title}`} size={96} />
        <span className="pc-zoom-hint">Compare</span>
      </div>
      <div className="pc-info">
        <div className="pc-row-title">{match ? <HighlightedTitle title={o.title} m={match} /> : o.title}</div>
        <div className="pc-chips">
          {moved ? <span className="pc-chip pc-moved" onClick={(e) => e.stopPropagation()}>{MOVED_TEXT[moved]}{moved === "size" && typedSize ? ` (size ${typedSize}, yours is ${result.size || "?"})` : ""}{onUndoMove ? <> · <button type="button" className="pc-linkbtn" onClick={onUndoMove}>undo</button></> : null}</span> : null}
          {match ? null : <span className="pc-chip warn"><b>Size</b> {amazonSize || "not in title — check by eye"} · yours is {result.size || "?"}</span>}
          {o.pageSize ? <span className="pc-chip" title="Read on the Amazon product page"><b>Product page</b> {o.pageSize}</span> : null}
          <span className="pc-chip"><b>Price</b> {o.price || "—"}</span>
          <span className="pc-chip"><b>Title words</b> {Math.round((o.titleHit || 0) * 100)}%</span>
          <SalesChip asin={o.asin} label={o.bought} />
        </div>
        <div className="pc-asin-line" onClick={(e) => e.stopPropagation()}>
          <AsinChip asin={o.asin} url={o.url || `https://www.amazon.co.uk/dp/${o.asin}`} />
          <KeepaButton asin={o.asin} open={keepa} onToggle={() => setKeepa(!keepa)} />
          <SellerChip c={o} />
          {o.sellerChecked ? (
            <span className={`pc-chip ${o.brandOnPage && brandInTitle(brandOf(result), o.brandOnPage) ? "ok" : "warn"}`} title={`Brand on the Amazon page${o.soldBy ? ` · sold by ${o.soldBy}` : ""}`}><b>Brand</b> {o.brandOnPage || "—"}</span>
          ) : onCheckBrand ? (
            <button type="button" className="pc-chip warn pc-chip-btn" disabled={!!checkingBrand} onClick={onCheckBrand}
              title="Reads the brand and the sellers on this listing's Amazon page. Private label goes to the Private label tab, so you don't add it first to find out.">
              {checkingBrand === "this" ? "Reading the brand…" : brandError ? `Brand not read: ${brandError} · Try again` : "Check brand"}
            </button>
          ) : <span className="pc-chip" title="Needs the Chrome extension">Brand not checked yet</span>}
          {match ? <TitleChips m={match} /> : null}
          {o.pageUnits ? <span className="pc-chip" title="Number of items on the Amazon product page, in your units"><b>Units</b> {o.pageUnits} (product page)</span> : null}
          {o.ai ? <span className={`pc-chip${o.ai.sameSize ? " ok" : ""}`} title={`AI title reader (${o.ai.confidence} confidence): ${o.ai.reason}`}><b>AI</b> {o.ai.units} of your units{o.ai.perItem ? ` · ${o.ai.perItem} each` : ""}{o.ai.sameSize ? " · your size" : " · other size"}</span> : null}
        </div>
        {onAdd ? (
          <div className="pc-other-calc" onClick={(e) => e.stopPropagation()}>
            <label>Pack (how many of your {result.size || "supplier unit"})
              <input type="number" min="1" step="1" value={units || ""} onChange={(e) => setUnits(parseInt(e.target.value, 10) || 0)} />
            </label>
            <label>Selling price £
              <input type="number" min="0" step="0.01" value={Number.isFinite(price) && price > 0 ? price : ""} onChange={(e) => setPrice(parseFloat(e.target.value) || NaN)} />
            </label>
            <span className={c ? (c.net >= min - 1e-9 ? "pc-good" : c.net > 0 ? "pc-low" : "pc-bad") : "pc-muted"}>
              {c ? <>{gbp(c.net)} {c.net >= min - 1e-9 ? "profit" : c.net > 0 ? "low profit" : "loss"}{` for a pack of ${piecesText(k.packUsed, k.per)}`} · ROI {pc(c.roi)}</> : "Enter the units and a price"}
            </span>
            <button type="button" className="pc-small-btn" disabled={!c || units < 1 || units % 1 !== 0}
              title={units % 1 !== 0 ? `Not whole packs of your ${result.size}` : "Move this listing into the matches (selected), with these units and price, so it can go to the sheet"}
              onClick={() => onAdd(o, units, price, { preset, feePct })}>Add as a match</button>
          </div>
        ) : null}
      </div>
    </div>
    {keepa ? <KeepaPanel asin={o.asin} price={k.listingPrice} netAt={(x) => listingProfit(trialResult, trial, sup, profit, x).calc?.net} /> : null}
    {open ? (
      <ComparisonDetail result={trialResult} candidate={trial} k={k} sup={sup} profit={profit}
        onOverride={(p) => { if ("units" in p) setUnits(p.units || 0); if ("price" in p) setPrice(p.price ?? NaN); if ("preset" in p) setPreset(p.preset); if ("feePct" in p) setFeePct(p.feePct); }}
        onFetch={() => { if (!onReadPage) return; setReading(true); void onReadPage([o.asin]).finally(() => setReading(false)); }}
        fetching={reading} extensionReady={extensionReady && !!onReadPage} onZoom={() => onZoom?.(trial)} />
    ) : null}
    </div>
  );
}

function otherSizeText(title: string): string {
  const t = title || "";
  const count = t.match(/\b(\d+)\s*(?:count|ct|pk|pack|pcs|pieces|'s)\b/i) || t.match(/\b(\d+)\s+(?!x\b)([a-z-]{3,}s)\b/i);
  const packOf = t.match(/pack of (\d+)/i);
  const measure = t.match(/\d+(?:[.,]\d+)?\s*(?:ml|cl|ltr|litres?|l|kg|g|oz|cm|mm)\b/i);
  const parts: string[] = [];
  if (count) parts.push(count[0].replace(/\s+/g, " "));
  if (packOf && (!count || !/pack/i.test(count[0]))) parts.push(`pack of ${packOf[1]}`);
  if (!parts.length && measure) parts.push(measure[0].replace(/\s+/g, ""));
  return parts.join(" × ");
}

// Owner, 7 Dec 2026: Profitable = gross profit (of the pack costed) of at least the "Profitable from" setting (default £0.50). A smaller
// profit is kept as "Low profit" (worth watching: a shortage can let the price rise), a loss is "Not profitable".
const minProfitOf = (s: ProfitSettings) => (Number.isFinite(s.minProfit) ? (s.minProfit as number) : 0.5);
const isProfitable = (k: ListingProfit, min: number) => !!(k.ok && k.calc && k.calc.net >= min - 1e-9 && !k.tooGood);
const isLowProfit = (k: ListingProfit, min: number) => !!(k.ok && k.calc && k.calc.net > 0 && k.calc.net < min - 1e-9 && !k.tooGood);
// A listing without a £ price yet shows only under All (owner, 3 Dec 2026 15:14), with its Get price button.
const needsPrice = (k: ListingProfit) => !Number.isFinite(k.listingPrice);
// £3+ profit whose price you have not marked OK (owner, 26 Dec 2026): listed under Profitable with its "Check the price"
// label and colours, because nobody looks for it under Not profitable. Counted apart ("4 + 5 to check") and never as
// profitable until you press "Price is OK".
const isPriceToCheck = (k: ListingProfit) => !!(k.ok && k.calc && k.tooGood);
const isLoss = (k: ListingProfit) => !!(k.ok && k.calc && k.calc.net <= 0 && !k.tooGood);
const showUnder = (f: ListingFilter, k: ListingProfit, min: number) =>
  f === "all" ? true : f === "best" || f === "amazon" || f === "other" || f === "variant" || f === "private" ? false : f === "profitable" ? isProfitable(k, min) || isPriceToCheck(k) : f === "low" ? isLowProfit(k, min) : isLoss(k);

// The owner's rules (29 Dec 2026), checked in this order for every match: 1. surely the same product (brand, size, all title
// words, pack), 2. enough profit, 3. not sold by Amazon itself (never ordered, kept to see what other sellers do) and the
// price is believed, 4. sales a month. Only listings that pass 1 and 2 use Keepa tokens.
type Rule = { is: "best" | "good" | "slow" | "waiting" | "fee" | "risk" | "amazon" | "eye" | "skip"; why: string; sales: number };
const bestFromOf = (s: ProfitSettings) => (Number.isFinite(s.bestFrom) ? (s.bestFrom as number) : 300);
const goodFromOf = (s: ProfitSettings) => (Number.isFinite(s.goodFrom) ? (s.goodFrom as number) : 50);
// "Goddards Polishing Kit ... Cloth and Silver Polish" for a bottle of polish (owner's product 600, 30 Dec 2026): only the bottle was costed
// and it was BEST. A kit, set, bundle or cloth the supplier's title does not name; "set of 6" and "bundle of 3" are counts
const EXTRA = /\b(?<!\d\s*-?\s*packs?\s)(?:(?:kit|set|bundle)s?(?!\s*(?:of|-|:)?\s*\d)|cloths?|devices?|with\s+\d+\s*x?\s+(?:\w+\s+){0,3}refills)\b/gi; // "Plug-In Device with 12 Refills" for one refill
// "Tear N Wipe Microfibre Cleaning Cloths 40 Pack" for DISHMATIC TEAR N WIPE (product 37): the cloths are the product
const CLOTHS = /\b(?:cloths?|wipes?|dusters?)\b/i;
const extraIn = (title: string, yours: string) => (title.match(EXTRA) ?? []).find((w) => !(/^cloth/i.test(w) && CLOTHS.test(yours)) && !new RegExp(`\\b${w.replace(/s$/i, "")}s?\\b`, "i").test(yours)) ?? "";
function notSure(r: AmazonMatchRow, c: AmazonSearchCandidate): string[] {
  if (c.addedByYou) return []; // you said it is the same
  const o = overrideOf(r, c), out: string[] = [];
  if (!c.sellerChecked) out.push("brand not checked");
  if (!o.sizeText && !c.sizeFrom && ((unitStatus(r, c) === "unknown" && unitOf(r)?.kind !== "sht") || (measures(r.size || "").some((m) => m.kind !== "sht") && !titleHasSize(r.size || "", c.amazonTitle || c.title)))) out.push("size not in the title");
  if (aiSameProduct(r, c) !== true) {
    const m = dictionaryReady() ? titleMatchOf(r, c) : null;
    if (!m) out.push("title not checked");
    else {
      if (m.use) out.push(`another product: ${m.use}`);
      if (m.numberMissing.length) out.push(`number not in the title: ${m.numberMissing.join(", ")}`);
      if (m.assorted && m.missing.length) out.push("an assorted pack, yours is one of them");
      if (m.nameMissing.length) out.push(`name not in the title: ${m.nameMissing.join(", ")}`);
      else if (m.label !== "all") out.push(m.label === "missing" ? `title word missing: ${m.missing.join(", ")}` : "title names another variant");
    }
  }
  const more = extraIn(c.amazonTitle || c.title, r.title);
  if (more) out.unshift(`"${more}" in the title: maybe more than your product`);
  if (!o.units && saidTwice(r, c)) out.push(`pack unclear: 1 or ${titleReadOf(r, c).atLeast}? Type it at Amazon pack`);
  else if (!o.units && !c.countFrom && !aiUnitsOf(c) && !titleReadOf(r, c).sure) out.push("pack unclear");
  return out;
}
function ruleOf(r: AmazonMatchRow, c: AmazonSearchCandidate, k: ListingProfit, s: ProfitSettings): Rule {
  const { n, known } = saleNumber(c.asin, c.bought), sales = n ?? 0, net = k.calc?.net, eye = notSure(r, c);
  if (net === undefined || net < minProfitOf(s) - 1e-9) return { is: "skip", why: net === undefined ? "no price or cost" : `gross profit under ${gbp(minProfitOf(s))}`, sales };
  if (eye.length) return { is: "eye", why: eye.join(", "), sales };
  if (soldByAmazon(c)) return { is: "amazon", why: `Amazon itself sells it${(realOffers(c.offers) ?? 0) > 1 ? `; ${(c.offers ?? 0) - 1} other new offer${c.offers === 2 ? "" : "s"}` : "; no other seller seen"}`, sales };
  if (k.tooGood) return { is: "risk", why: `a profit of ${gbp(checkFromOf(s))} or more: check the price`, sales };
  if (!known) return { is: "waiting", why: "the monthly sales are not read yet", sales };
  // Best and Good only with the fee checked (owner, 31 Dec 2026), also when Keepa was asked and has no fee for it (product 510)
  if (n !== null && n >= goodFromOf(s) && k.feeFrom !== "you" && k.feeFrom !== "keepa") return { is: "fee", why: `${n.toLocaleString("en-GB")}+ sold a month; ${keepaFeeAsked(c.asin) ? `Keepa has no fee for this listing${k.feeFrom === "same" || k.feeFrom === "search" ? ` (${k.calc?.refPct}% is ${k.feeFrom === "same" ? "its sub-category's" : "from search results"})` : ""}: look it up in Seller Central and type it as Special fee %` : "the Amazon fee is not checked in Keepa yet"}`, sales };
  return n !== null && n >= bestFromOf(s) ? { is: "best", why: `${n.toLocaleString("en-GB")}+ sold a month`, sales } : n !== null && n >= goodFromOf(s) ? { is: "good", why: `${n.toLocaleString("en-GB")}+ sold a month`, sales }
    : { is: "slow", why: n === null ? "Amazon shows no sales number" : `under ${goodFromOf(s)} sold a month`, sales };
}
// Which listings Keepa is asked about by itself, and in what order (owner, 29-30 Dec 2026), when close enough: 0 = £1 profit or more;
// 1 = Amazon says "bought in past month"; 2 = the other profitable ones. null = never by itself, only by the Keepa button: sold by
// Amazon itself, a loss or low profit, or a title that also names another product of the brand
const keepaFromOf = (s: ProfitSettings) => (Number.isFinite(s.keepaFrom) ? (s.keepaFrom as number) : 1);
// Close enough to spend a token on (owner, 29 Dec 2026: "different products that are not even close but Keepa used tokens"): brand, size
// and pack are sure and the product's own name is in the title. An everyday word may be missing (liquid, spray, women)
function closeEnough(r: AmazonMatchRow, c: AmazonSearchCandidate): boolean {
  if (c.addedByYou) return true;
  return notSure(r, c).every((x) => x.startsWith("title word missing") || x === "title names another variant");
}
function keepaTurn(r: AmazonMatchRow, c: AmazonSearchCandidate, k: ListingProfit, s: ProfitSettings): 0 | 1 | 2 | null {
  const net = k.calc?.net ?? -Infinity;
  if (soldByAmazon(c) || net < minProfitOf(s) - 1e-9 || !closeEnough(r, c)) return null;
  if (!c.addedByYou && aiSameProduct(r, c) !== true && titleMatchOf(r, c).label === "mixed") return null;
  return net >= keepaFromOf(s) - 1e-9 ? 0 : hasAmazonNumber(c.asin, c.bought) ? 1 : 2;
}
// How to sell this case (owner, 31 Dec 2026): the listings that are surely this product, by pack size. A listing bigger than the case is
// worked out whole (two cases in one parcel), not as the part of it the card shows
function caseListings(r: AmazonMatchRow, sup: SupplierCost, s: ProfitSettings): { list: CaseListing[]; eye: number[]; amazon: number[]; risk: number[] } {
  const out = { list: [] as CaseListing[], eye: [] as number[], amazon: [] as number[], risk: [] as number[] };
  if (!(sup.packPrice > 0)) return out;
  for (const c of brandAndSizeMatches(r)) {
    let k = listingProfit(r, c, sup, s);
    if (k.calc && k.amazonPack > sup.pack) k = listingProfit(r, c, { ...sup, pack: k.amazonPack, packPrice: (sup.packPrice / sup.pack) * k.amazonPack }, s);
    const x = k.calc;
    if (!x || k.amazonPack % 1 !== 0) continue;
    if (notSure(r, c).length) { if (x.net >= minProfitOf(s) - 1e-9) out.eye.push(k.amazonPack); continue; }
    if (soldByAmazon(c)) { out.amazon.push(k.amazonPack); continue; }
    if (k.tooGood) { out.risk.push(k.amazonPack); continue; }
    const known = saleNumber(c.asin, c.bought), guess = known.n === null ? salesGuess(c.asin) : null;
    out.list.push({ units: k.amazonPack, asin: c.asin, title: c.amazonTitle || c.title, net: Math.round(x.net * 100) / 100, sales: known.n ?? guess, estimate: known.n === null, offers: realOffers(c.offers),
      price: x.price, feePct: x.refPct, fee: x.referral, feeSure: k.feeFrom === "keepa" || k.feeFrom === "you", vat: x.vat, ship: x.ship, misc: x.misc, dsf: x.dsf, cost: x.cog, each: x.cog / k.amazonPack,
      slab: k.weight.slot === "small" ? "under 2 kg" : k.weight.slot === "medium" ? "2–15 kg" : "over 15 kg" });
  }
  return out;
}
const bestMonth = (r: AmazonMatchRow, sup: SupplierCost, s: ProfitSettings) => pickWays(waysOf(caseListings(r, sup, s).list, sup.pack, sup.unit), minProfitOf(s)).month?.monthProfit ?? null;
function caseView(r: AmazonMatchRow, sup: SupplierCost, s: ProfitSettings): CaseView {
  const all = caseListings(r, sup, s), ways = waysOf(all.list, sup.pack, sup.unit), pick = pickWays(ways, minProfitOf(s)), like = pick.month ?? pick.perCase;
  const model = brandAndSizeMatches(r).find((c) => c.asin === like?.best.asin);
  const of = (l: number[], units: number) => l.filter((u) => u === units).length;
  // the price a pack size nobody sells would need: same fee category as the best way, its own weight
  const missing = !model ? [] : otherSplits(sup.pack, ways.map((w) => w.units)).slice(0, 5).map((units) => {
    const base = listingProfit(r, model, sup, s), w = parcelWeight("", `${r.title} ${r.size || ""}`, units, sup.unitKg, units), st = { ...s, ...parcelCosts(w.slot, s) }, fees = keepaFeeOf(model.asin);
    const net = (price: number) => { const f = base.feeFrom === "you" || !fees ? null : feeByKeepa([fees], presetFor(model.category), price); return calculateProfit(price, partCost(sup, units), st, f?.preset ?? base.preset, base.feePct ?? f?.pct).net; };
    return { units, price: priceFor(net, minProfitOf(s)), check: of(all.eye, units), risk: of(all.risk, units), amazon: of(all.amazon, units) };
  });
  return { title: r.title, size: r.size || "", pack: sup.pack, packPrice: sup.packPrice, ways, missing, minProfit: minProfitOf(s), left: { eye: all.eye.length, amazon: all.amazon.length, risk: all.risk.length } };
}
const RULE_TEXT: Record<Rule["is"], string> = { best: "Best", good: "Good", slow: "Slow", waiting: "Waiting for sales", fee: "Waiting for fee", risk: "Risk", amazon: "Amazon sells · not to order", eye: "Check by eye", skip: "Skip" };
function RuleBadge({ rule }: { rule: Rule }) {
  if (rule.is === "skip") return null; // "low profit" and "not profitable" say it already
  return <div className={`rule-line is-${rule.is}`}><b>{RULE_TEXT[rule.is]}</b> <span>{rule.why}</span></div>;
}
/** The limits, in the side bar (owner: "make setting in side bar"); used on Enter or when leaving the box */
function RuleLimits({ s, onChange }: { s: ProfitSettings; onChange: (patch: Partial<ProfitSettings>) => void }) {
  const box = (label: string, unit: string, value: number, step: string, set: (v: number) => void) => {
    const keep = (el: HTMLInputElement) => { const v = parseFloat(el.value); if (Number.isFinite(v) && v >= 0) { if (v !== value) set(v); } else el.value = String(value); };
    return <label>{label}<span><input key={value} type="number" min="0" step={step} defaultValue={value} onBlur={(e) => keep(e.target)} onKeyDown={(e) => { if (e.key === "Enter") keep(e.currentTarget); }} />{unit}</span></label>;
  };
  return (
    <div className="rule-limits">
      {box("Best from", "sales a month", bestFromOf(s), "50", (v) => onChange({ bestFrom: v }))}
      {box("Good from", "sales a month", goodFromOf(s), "10", (v) => onChange({ goodFrom: v }))}
      {box("Profit from £", "gross", minProfitOf(s), "0.05", (v) => onChange({ minProfit: v }))}
      {box("Ask Keepa from £", "gross", keepaFromOf(s), "0.25", (v) => onChange({ keepaFrom: v }))}
    </div>
  );
}

// How good a product is, for the order of the products (owner, 26 Dec 2026: "profitable products on top, then others"):
// group 0 = profitable, 1 = to check (the price or the brand), 2 = low profit, 3 = the rest; best = its highest gross profit
type ProductRank = { group: number; best: number; kg?: number; fees?: string }; // kg: the weight it was worked out with
const feesOf = (r: AmazonMatchRow) => r.candidates.map((c) => keepaFeeOf(c.asin)?.pct ?? `${savedFeesOf(c.path).length}/${savedFeesOf(keepaPathOf(c.asin)).length}`).join("|");
function productRank(result: AmazonMatchRow, sup: SupplierCost, s: ProfitSettings): ProductRank {
  const min = minProfitOf(s), out: ProductRank = { group: 3, best: -Infinity, kg: sup.unitKg, fees: feesOf(result) };
  for (const c of brandAndSizeMatches(result)) {
    const k = listingProfit(result, c, sup, s);
    if (!k.calc) continue;
    const g = isProfitable(k, min) ? (brandConfirmed(c) ? 0 : 1) : isPriceToCheck(k) ? 1 : isLowProfit(k, min) ? 2 : 3;
    if (g < out.group || (g === out.group && k.calc.net > out.best)) { out.group = g; out.best = k.calc.net; }
  }
  return out;
}

// "300mm x 300m", "30cm x 300m", "(5m) x 300mm", "12\" x 300m" as written in a title
function lengthText(t: string): string {
  const u = `(?:mm|cm|metres?|meters?|mtrs?|m|inch(?:es)?|"|ft|feet)`;
  const m = (t || "").match(new RegExp(`\\(?\\d+(?:[.,]\\d+)?\\s*${u}?\\)?\\s*[x×]\\s*\\d+(?:[.,]\\d+)?\\s*${u}(?![a-z])`, "i"))
    || (t || "").match(new RegExp(`\\b\\d+(?:[.,]\\d+)?\\s*(?:mm|cm|metres?|meters?|mtrs?|m)(?![a-z])`, "i"));
  return m ? m[0].replace(/\s+/g, " ").trim() : "";
}
const isSingleSize = (size: string | undefined) => /^\s*(?:single|each|ea|one|1|1\s*(?:pc|pcs|pk|pack|piece|item|unit))\s*$/i.test(size || "");
// One-line AI status (owner, 23 Dec 2026: "when AI is paused then just say AI is paused")
function aiShort(note: string): string {
  if (/^AI paused/.test(note)) return "AI is paused";
  const m = note.match(/product (\d+) of (\d+)/);
  if (/^AI reading/.test(note) && m) return `AI reading pack counts · ${m[1]} of ${m[2]}`;
  if (/^AI title reader: last read by/.test(note)) return note.replace(/^AI title reader: last read by/, "AI: last read by");
  return note.length > 60 ? `${note.slice(0, 57)}…` : note;
}
// Size as written in the Amazon title ("4 x 120ml", "500ml", "Pack of 6"), for the side-by-side chips.
// Count words Amazon uses for pieces ("Pack of 3 Satchets", "3 Vac Sacs", "15 Bags")
const PIECE_WORDS = "sachets?|satchets?|sacs?|bags?|sheets?|wipes|rolls?|tablets?|tabs|pods|capsules?|caps|pads?|cloths?|sponges?|scourers?|bars?|liners?|towels?|pieces|pcs|refills?|cartridges?|bottles?|cans|tins|packs?";
function amazonSizeText(title: string): string {
  const t = (title || "").replace(/\bl['\u2019`](?=[a-z])/gi, "l"); // "x2 L'Oreal" is not "2 L"
  const m = t.match(/\d+\s*[x×]\s*\d+(?:[.,]\d+)?\s*(?:ml|cl|l|ltr|g|kg|oz)\b/i) || t.match(/\d+(?:[.,]\d+)?\s*(?:ml|cl|ltr|litres?|l|g|kg|oz)\b/i)
    || t.match(/\b\d+\s*[x×]\s*\d+(?:\s+[a-z-]+){0,2}/i) // "3 x 3 Vac Sacs"
    || itemCount(t) // "Refills (3) - Pack of 2": one item holds 3 refills; the 2 is the pack (owner, 17 Dec 2026)
    || t.match(new RegExp(`\\bpack of \\d+\\s+(?:${PIECE_WORDS})\\b`, "i")) // "Pack of 3 Satchets" (owner, 14 Dec 2026)
    || t.match(new RegExp(`\\b\\d+\\s+(?:[a-z-]+\\s+)?(?:${PIECE_WORDS})\\b|\\b\\d+\\s*(?:'s|pcs|count|ct)\\b`, "i"))
    || t.match(/\bpack of \d+|\b\d+\s*-?\s*(?:pk|pack)\b/i); // only a pack count: that is the Pack, shown as the size last
  // one item's size (owner, 15 Dec 2026: "6 x 200 ML" -> 200 ML; the 6 is shown as the pack)
  return m ? m[0].replace(/\s+/g, " ").replace(/^\d+\s*[x×]\s*(?=\d+(?:[.,]\d+)?\s*(?:ml|cl|l|ltr|g|kg|oz)\b)/i, "") : "—";
}
// A real size in a title: "75L", "450mm x 300m", "500g" ("" when there is none)
const measureText = (t: string) => lengthText(t) || (t || "").match(/\b\d+(?:[.,]\d+)?\s*(?:ml|cl|ltr|litres?|l|g|kg|oz|cm|mm)\b/i)?.[0].replace(/\s+/g, " ") || "";
// "Refills (3)", "Sponges (10)": pieces in one item, written as a number in brackets after the piece word
function itemCount(t: string): [string] | null {
  const m = t.match(new RegExp(`\\b(${PIECE_WORDS})\\s*\\((\\d+)\\)`, "i"));
  return m && !/^packs?$/i.test(m[1]) ? [`${m[2]} ${m[1].toLowerCase()}`] : null;
}

function PhotoBox({ src, alt, size, onClick, onState }: { src: string; alt: string; size: number; onClick?: () => void; onState?: (ok: boolean) => void }) {
  const [failedSrc, setFailedSrc] = useState(""); // another photo gets its own chance
  const failed = !!src && failedSrc === src;
  // Straight from the supplier's website (28 Dec 2026: no Render bandwidth); through our server only when that is refused
  const [proxied, setProxied] = useState("");
  const direct = proxied !== src;
  return (
    <div className="pc-photo" style={{ width: size, height: size }} onClick={onClick}>
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={direct ? src : imageSource(src)} alt={alt} loading="lazy" onLoad={() => onState?.(true)}
          onError={() => { if (direct && imageSource(src) !== src) setProxied(src); else { setFailedSrc(src); onState?.(false); } }} />
      ) : <span>{src ? "Photo unavailable" : "No photo"}</span>}
    </div>
  );
}

// Brand with where it came from (owner, 3 Dec 2026: never leave it empty): your file's Brand column, else read from
// the title with the same rule the search uses.
function brandLabel(result: AmazonMatchRow): string {
  const fromSearch = (result.brand || "").trim();
  const src = String(result.brandSource || "");
  if (fromSearch) return `${fromSearch} (${src === "file" || src === "supplier" ? "from your file" : "from title"})`;
  const guess = brandFromTitle(result.title);
  return guess ? `${guess} (from title)` : "—";
}

// A supplier code with a small copy button (owner, 25 Dec 2026)
function CodeValue({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="pc-code">{value}
      <button type="button" className="pc-code-copy" title={copied ? "Copied" : `Copy ${value}`} aria-label={copied ? "Copied" : `Copy ${value}`}
        onClick={() => { navigator.clipboard?.writeText(value).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1200); }).catch(() => {}); }}>
        {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
      </button>
    </span>
  );
}

// Weight of one piece, with where it comes from; click to type it (owner, 26 Dec 2026: many products had none)
function WeightEdit({ sup, kgPack, onWeight }: { sup: SupplierCost; kgPack: number; onWeight?: (kg: number | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState("");
  const each = sup.unitKg ? String(Math.round(sup.unitKg * 1000) / 1000) : "";
  const done = (v: string) => {
    const t = v.trim().toLowerCase(), m = t.match(/^(\d+(?:[.,]\d+)?)\s*(kg|g)?$/);
    if (!t) { setEditing(false); setErr(""); if (sup.kgFrom === "typed by you") onWeight?.(null); return; }
    const kg = m ? parseFloat(m[1].replace(",", ".")) / (m[2] === "g" ? 1000 : 1) : 0;
    if (!(kg > 0 && kg < 1000)) { setErr("e.g. 0.47 or 470g"); return; }
    setEditing(false); setErr(""); if (String(Math.round(kg * 1000) / 1000) !== each || sup.kgFrom === "typed by you") onWeight?.(kg);
  };
  if (editing) return (
    <span className="pc-weight-edit"><input type="text" autoFocus defaultValue={each} placeholder="0.47" aria-label="Weight of one piece in kg"
      onKeyDown={(e) => { if (e.key === "Enter") done(e.currentTarget.value); if (e.key === "Escape") { setEditing(false); setErr(""); } }} onBlur={(e) => done(e.currentTarget.value)} />
      <small>{err || `kg for ONE piece · Enter to save${sup.kgFrom === "typed by you" ? " · empty = remove yours" : ""}`}</small></span>
  );
  return (
    <span>{each ? <>{each} kg each{sup.pack > 1 ? ` · ${kgPack.toFixed(2)} kg pack` : ""}</> : "—"}
      {onWeight ? <button type="button" className="pc-weight-btn" title={each ? `From ${sup.kgFrom || "your file"}. Wrong? Click and type the weight of one piece.` : "No weight in your file: click and type the weight of one piece. Until then it is estimated from the size."} onClick={() => setEditing(true)}>{each ? "✎" : "type it ✎"}</button> : null}
      {sup.kgFrom && sup.kgFrom !== "your file" ? <small className="pc-weight-from">{sup.kgFrom}</small> : null}</span>
  );
}

function SupplierPanel({ result, sup, info, onWeight, search, code, onSetImage, onPhotoNow }: { result: AmazonMatchRow; sup: SupplierCost; info?: ProductInfo; onWeight?: (kg: number | null) => void; search?: string; code?: string; onSetImage?: (url: string) => void; onPhotoNow?: () => Promise<string> }) {
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMsg, setPhotoMsg] = useState("");
  const photo = photoOf(result), early = readyPhotos.get(result.key);
  const [brokenPhoto, setBrokenPhoto] = useState("");
  const hasPhoto = !!photo && brokenPhoto !== photo;
  const [pasted, setPasted] = useState("");
  const kgPack = sup.unitKg ? sup.unitKg * sup.pack : NaN;
  const facts: [string, React.ReactNode][] = [
    ["Size", result.size || "—"], // as in the sheet
    ["Pack", String(sup.pack)],
    ["Pack price", gbp(sup.packPrice)],
    ["Unit cost", gbpUnit(sup.unit)],
    ["Weight", <WeightEdit key="weight" sup={sup} kgPack={kgPack} onWeight={onWeight} />],
    ["Brand", brandLabel(result)],
    ["EAN", !result.ean ? "—" : realEan(result.ean) ? result.ean : `${result.ean} (not real)`],
  ];
  // Links to this product on the supplier's website: the one in the panel; on Amazon matching Regal's, for Regal products
  // only (owner, 15 Dec 2026: "it's not regalsales always")
  const regalCode = sup.source.match(/^Regal (\S+)/)?.[1] ?? "";
  const find = search || (regalCode || result.supplierSite ? REGAL_SEARCH : "");
  const finds: [string, string][] = find ? ([["code", code || (siteHost(find) === "regalsales.co.uk" ? regalCode : "")], ["EAN", realEan(result.ean)], ["title", cleanSupplierText(result.title || "").replace(/\s*\([a-z]{1,3}\)\s*~?$/i, "")]] as [string, string][]).filter(([, v]) => v) : [];
  return (
    <aside className="pc-supplier" aria-label={`Supplier product ${result.title}`}>
      <p className="pc-kicker">Supplier</p>
      <PhotoBox src={photo} alt={`Supplier photo: ${result.title}`} size={200} onState={(ok) => setBrokenPhoto(ok ? "" : photo)} />
      {!result.regalImageUrl && hasPhoto && early ? <p className="pc-note warn">Photo found: {early.page ? <a href={early.page} target="_blank" rel="noreferrer" title="Open the page this photo came from">{early.from}&nbsp;↗</a> : early.from}. Check it is the same product.</p> : null}
      {result.supplierImageFrom ? <p className="pc-note warn">Photo found: {result.supplierPage ? <a href={result.supplierPage} target="_blank" rel="noreferrer" title="Open the page this photo came from">{result.supplierImageFrom}&nbsp;↗</a> : result.supplierImageFrom}. Check it is the same product.</p> : null}
      <h3 className="pc-title">{result.title || "No title"}</h3>
      <dl className="pc-facts">
        {facts.map(([k, v]) => (<React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>))}
        {info?.map((x, i) => (
          <React.Fragment key={`info-${i}`}><dt>{x.name}</dt><dd>{x.code ? x.values.map((v) => <CodeValue key={v} value={v} />) : x.values.join(" · ")}</dd></React.Fragment>
        ))}
      </dl>
      <p className="pc-muted">Cost from {sup.source}</p>
      {result.supplierSite && result.supplierSite.status !== "found" ? (
        <p className="pc-note bad" role="status">
          {result.supplierSite.status === "missing" ? "REGALSALES.CO.UK has no data for this EAN" : "Could not check REGALSALES.CO.UK for this EAN"}: not searched on Amazon.{" "}
          <a href={result.supplierSite.url} target="_blank" rel="noreferrer">Open Regal search <ExternalLink size={11} aria-hidden="true" /></a>
        </p>
      ) : !hasPhoto ? (
        <div className="pc-note bad">
          {onPhotoNow ? (
            <p style={{ margin: "0 0 6px" }}>
              <button type="button" className="pc-small-btn" disabled={photoBusy} onClick={() => { setPhotoBusy(true); setPhotoMsg(""); void onPhotoNow().then((m) => setPhotoMsg(m)).finally(() => setPhotoBusy(false)); }}>
                {photoBusy ? "Getting it…" : "Get photo from supplier website now"}
              </button>{photoMsg ? <> {photoMsg}</> : null}
            </p>
          ) : null}
          No supplier photo found.{" "}
          {realEan(result.ean) ? <a href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(String(result.ean).replace(/\D/g, ""))}`} target="_blank" rel="noreferrer">By EAN</a> : null}
          {" · "}
          <a href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(titleWithSize(result.title, result.size).replace(/\(.*?\)|CO:\w+/g, " "))}`} target="_blank" rel="noreferrer">By title</a>
          {onSetImage ? (
            <span className="pc-paste">
              <input type="url" placeholder="Paste photo link" value={pasted} onChange={(e) => setPasted(e.target.value)} />
              <button type="button" disabled={!/^https:\/\/\S+$/.test(pasted.trim())} onClick={() => onSetImage(pasted.trim())}>Use</button>
            </span>
          ) : null}
        </div>
      ) : null}
      {finds.length ? (
        <p className="pc-find">Find on {siteHost(find)}:{" "}
          {finds.map(([by, words], n) => (
            <React.Fragment key={by}>{n ? " · " : ""}<a href={searchLink(find, words)} target="_blank" rel="noreferrer" title={`Search ${siteHost(find)} for ${words}`}>{by}&nbsp;↗</a></React.Fragment>
          ))}
        </p>
      ) : null}
      <a className="pc-link" href={amazonSearchUrl(result)} target="_blank" rel="noreferrer">Open the Amazon UK search <ExternalLink size={12} aria-hidden="true" /></a>
    </aside>
  );
}

type WorkLine = ["Amazon" | "Supplier" | "Settings" | "", string, string];
// The working of a listing's profit, line by line; also kept with a shortlisted product as it was that day
function breakdownOf(result: AmazonMatchRow, k: ListingProfit, sup: SupplierCost, profit: ProfitSettings): WorkLine[] {
  const c = k.calc, pcs = (units: number) => piecesText(units, k.per);
  // Where each figure comes from (owner, 26 Dec 2026: "label things what is from Amazon and what is from the supplier")
  // Weight, then the slab it falls in, then the price of that slab (owner, 29 Dec 2026: "what total weight was calculated and how the slab is calculated")
  const n = k.packUsed, kg3 = (x: number) => `${Math.round(x * 1000) / 1000} kg`, kg4 = (x: number) => `${Math.round(x * 10000) / 10000} kg`, w = k.weight, small = w.slot === "small";
  const slab = small ? "under 2 kg" : w.slot === "medium" ? "2–15 kg" : "over 15 kg", total = w.kg != null ? kg3(w.kg) : "", each = sup.unitKg || (w.kg ?? 0) / n;
  const items = k.per > 1 ? `${n} × ${result.size.trim()}` : `${n}`;
  const weightLine: WorkLine = w.kg == null ? ["", "Parcel weight: no weight or size known, taken as under 2 kg", "—"]
    : sup.unitKg ? [sup.kgFrom === "typed by you" ? "Settings" : "Supplier", `Parcel weight for ${pcs(n)} (${sup.kgFrom === "your file" && sup.pack > 1 ? `${kg3(each * sup.pack)} ÷ ${sup.pack} = ${kg4(each)} each, × ${items}` : `${kg4(each)} each${sup.kgFrom === "typed by you" ? ", typed by you" : ""}, × ${items}`})`, total]
    : ["", `Parcel weight for ${pcs(n)}, ${w.why.replace(/ x \d+$/, "").replace(/[()]/g, "")} (${kg4(each)} each with packing, × ${items})`, total];
  const slabs = (name: string) => (total ? `${total} → ${name} slab` : `taken as ${name}`);
  return c ? [
    ["", k.modeText, `${pcs(k.packUsed)}`],
    ["Amazon", k.packUsed === k.amazonPack ? `Selling price for ${pcs(k.packUsed)}` : `Selling price for ${pcs(k.packUsed)} (${gbp4(k.listingPrice)} ÷ ${pcs(k.amazonPack)} × ${pcs(k.packUsed)})`, gbp4(c.price)],
    ["Supplier", k.mode === "same" ? `Product cost (pack of ${pcs(sup.pack)})` : k.per > 1 ? `Product cost of ${pcs(k.packUsed)} pieces = ${k.packUsed} × ${result.size.trim()} (${gbp4(sup.packPrice)} ÷ ${sup.pack} = ${gbp4(ceil4(sup.unit))}, × ${k.packUsed}${ceil4(sup.unit) * k.packUsed > sup.packPrice + 1e-9 ? "; not more than the pack price" : ""})` : `Product cost for ${k.packUsed} (${gbp4(sup.packPrice)} ÷ ${sup.pack} = ${gbp4(ceil4(sup.unit))}, × ${k.packUsed}${ceil4(sup.unit) * k.packUsed > sup.packPrice + 1e-9 ? "; not more than the pack price" : ""})`, gbp4(c.cog)],
    ["Amazon", `Referral fee ${c.referralMin ? `(${gbp4(c.price)} × ${c.refPct}% is under the minimum of ${gbp4(c.referral)})` : `(${gbp4(c.price)} × ${c.refPct}%)`} · ${k.feePct ? "your own fee" : k.feeFrom === "keepa" ? `✓ checked in Keepa${k.keepaCat ? `, ${k.keepaCat.split(" > ").pop()}` : ""}` : k.feeFrom === "same" ? "saved fee of the same sub-category" : k.feeFrom === "search" ? `estimated from search results (${(k.feeOfAsins ?? []).slice(0, 2).join(", ")})` : `${feeShort(k.preset)}, ${k.presetFrom === "chosen by you" ? "chosen by you" : "estimate"}`}`, gbp4(c.referral)],
    ...(profit.dsfOn === false ? [] : [["Amazon", `Digital services fee (${gbp4(c.referral)} × ${profit.dsfPct}%)`, gbp4(c.dsf)] as WorkLine]),
    ["Amazon", profit.vatPct > 0 ? `VAT ${profit.vatPct}% inside the price (${gbp4(c.price)} ÷ ${100 + profit.vatPct} × ${profit.vatPct})` : "VAT", gbp4(c.vat)],
    weightLine,
    ["Settings", `Shipping: ${slabs(slab)} (under 2 kg ${gbp(profit.ship)} · 2–15 kg ${gbp(parcelCosts("medium", profit).ship)} · over 15 kg ${gbp(parcelCosts("heavy", profit).ship)})`, gbp4(c.ship)],
    ["Settings", `Packaging: ${slabs(small ? "under 2 kg" : "2 kg or more")} (under 2 kg ${gbp(profit.misc)} · 2 kg or more ${gbp(parcelCosts("medium", profit).misc)})`, gbp4(c.misc)],
    ["", `Total cost (${[c.cog, c.referral, ...(profit.dsfOn === false ? [] : [c.dsf]), c.vat, c.ship, c.misc].map(gbp4).join(" + ")})`, gbp4(c.totalCost)],
    ["", `Gross profit (${gbp4(c.price)} − ${gbp4(c.totalCost)} = ${gbp4(c.net)})`, gbp(c.net)],
    ["", `Margin (profit ÷ ${gbp(c.price)}) / ROI (profit ÷ ${gbp(c.cog + c.ship + c.misc)}: product, shipping, packaging)`, `${pc(c.margin)} / ${pc(c.roi)}`],
    ["Amazon", `Break-even selling price for ${pcs(k.packUsed)}`, gbp(c.breakEven)],
    ["Supplier", `Most to pay for ${pcs(k.packUsed)} at ${profit.targetRoi}% ROI`, gbp(c.maxBuy)],
  ] : [];
}

function ComparisonDetail({ result, candidate, k, sup, profit, onOverride, onFetch, fetching, extensionReady, onZoom }: {
  onZoom: () => void;
  result: AmazonMatchRow; candidate: AmazonSearchCandidate; k: ListingProfit; sup: SupplierCost; profit: ProfitSettings;
  onOverride: (patch: { price?: number; units?: number; preset?: FeePreset; feePct?: number; sizeText?: string }) => void; onFetch: () => void; fetching: boolean; extensionReady: boolean;
}) {
  const c = k.calc;
  const o = overrideOf(result, candidate);
  const title = candidate.amazonTitle || candidate.title;
  const url = candidate.asin ? `https://www.amazon.co.uk/dp/${candidate.asin}` : candidate.productUrl;
  const pcs = (units: number) => piecesText(units, k.per), one = k.per > 1 ? `for ${k.per}` : "unit"; // "£0.24 for 10"
  const rows: [string, React.ReactNode, React.ReactNode][] = [
    ["Title", result.title, title],
    ["Brand", brandLabel(result), (title.match(new RegExp((result.brand || brandFromTitle(result.title)).replace(/[^A-Za-z0-9]/g, "").split("").join("[^A-Za-z0-9]?"), "i")) || [""])[0] || "—"],
    ["Size", result.size || "—", k.per > 1 ? measureText(title) || "single" : k.amazonPack > 1 && supplierCount(result.size || "") > 1 && packsOfSupplierCount(title, supplierCount(result.size || "")) > 0 ? result.size : amazonSizeText(title)],
    ["Pack", `${sup.pack}`, `${pcs(k.amazonPack)}${k.per > 1 ? ` = ${piecesText(k.amazonPack, 1)} × your ${result.size.trim()}` : ""} (${k.mode === "same" ? "same pack" : `a pack of ${pcs(k.packUsed)} is costed`})`],
    ["Price", `${gbp(sup.packPrice)} pack · ${gbpUnit(sup.unit)} unit`, `${Number.isFinite(k.listingPrice) ? `${gbp(k.listingPrice)}${k.amazonPack === 1 ? "" : " pack"} · ${gbp(amazonUnit(k))} ${one}` : "no £ price"}${candidate.buyBox && candidate.buyBox !== candidate.price ? ` (Buy Box ${candidate.buyBox})` : ""}`],
    ["Code", `EAN ${result.ean || "—"}`, <AsinChip key="asin" asin={candidate.asin} url={url} />],
    ["Weight", sup.unitKg ? `${Math.round(sup.unitKg * 10000) / 10000} kg each` : "—", `${k.weight.kg != null ? `about ${k.weight.kg} kg parcel` : "assumed under 2 kg"} (${k.weight.why})`],
    ["Category", "—", k.keepaCat ? `${k.keepaCat} (Keepa)` : candidate.path ? candidate.path : candidate.category ? candidate.categorySource === "closest match" ? `not read yet (another listing: ${candidate.category})` : candidate.category : "not read yet"],
    ["Seller", "—", candidate.sellerChecked ? `${sellerName(candidate.soldBy) || "not shown"}${realOffers(candidate.offers) ? ` · ${candidate.offers} new offer${candidate.offers === 1 ? "" : "s"}` : ""}` : "not read yet"],
  ];
  const breakdown = breakdownOf(result, k, sup, profit);
  return (
    <div className="pc-detail" onClick={(e) => e.stopPropagation()}>
      <table className="pc-compare">
        <thead><tr><th /><th>Supplier</th><th>Amazon</th></tr></thead>
        <tbody>
          <tr><th>Photo<br /><button type="button" className="pc-small-btn" onClick={onZoom}>Compare large</button></th>
            <td className="pc-zoomable" onClick={onZoom}><PhotoBox src={photoOf(result)} alt="Supplier photo" size={240} /></td>
            <td className="pc-zoomable" onClick={onZoom}><PhotoBox src={largeAmazonImage(candidate)} alt={`Amazon photo ${candidate.asin}`} size={240} /></td></tr>
          {rows.map(([label, a, b]) => <tr key={label}><th>{label}</th><td>{a}</td><td>{b}</td></tr>)}
        </tbody>
      </table>
      <div className="pc-detail-bottom">
        <div className="pc-edit">
          <label>Selling price £
            <input type="number" step="0.01" min="0" defaultValue={o.price ?? (Number.isFinite(parsePounds(candidate.price)) ? parsePounds(candidate.price) : "")}
              onChange={(e) => onOverride({ price: parseFloat(e.target.value) || undefined })} />
          </label>
          <label>Pack of the Amazon listing
            <input type="number" step="1" min="1" key={`${k.amazonPack}-${k.per}`} defaultValue={pcs(k.amazonPack)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
              onBlur={(e) => { if (e.target.value === pcs(k.amazonPack)) return; const n = parseInt(e.target.value, 10) || 0, units = unitsOfPieces(n, k.per); onOverride({ units, ...(units && n < k.per ? { sizeText: result.size } : {}) }); }} />
          </label>
          <label>Fee category
            <select value={o.preset ?? ""} disabled={!!k.feePct} title={k.feePct ? "Your own fee % is used: empty it to use the category again" : undefined} onChange={(e) => onOverride({ preset: (e.target.value || undefined) as FeePreset | undefined })}>
              <option value="">{o.preset || k.feePct ? "Automatic (Keepa, else the Amazon category)" : `Automatic: ${feeName(k)}`}</option>
              {Object.entries(PRESETS).map(([pk, p]) => <option key={pk} value={pk}>{p.name}</option>)}
            </select>
          </label>
          <label>Special fee % (this listing only)
            <input type="number" step="0.1" min="0" max="100" placeholder="empty = the category's fee" defaultValue={o.feePct ?? ""}
              onChange={(e) => { const v = parseFloat(e.target.value); onOverride({ feePct: v > 0 && v <= 100 ? v : undefined }); }} />
          </label>
          <span className="pc-muted">{k.presetFrom}</span>
          {candidate.asin && extensionReady ? (
            <button type="button" className="pc-small-btn" disabled={fetching} onClick={onFetch}>{fetching ? "Reading product page…" : "Refresh price & category"}</button>
          ) : null}
        </div>
        {c ? (
          <table className="pc-breakdown"><tbody>
            {breakdown.map(([from, label, value]) => <tr key={label} className={label.startsWith("Gross profit") ? "pc-total" : ""}><td>{from ? <span className={`pc-from ${from.toLowerCase()}`}>{from}</span> : null}{label.split(/(\([^()]*\d[^()]*\))/).map((t, i) => (i % 2 ? <span key={i} className="pc-work">{t}</span> : t))}</td><td>{value}</td></tr>)}
          </tbody></table>
        ) : <p className="pc-muted">Needs a £ price (type it or use Get price) and a supplier cost.</p>}
      </div>
    </div>
  );
}

// Seconds left of a pause in the search ("Waiting between Amazon requests"), counted down on the page.
function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return left > 0 ? <b className="pc-countdown">{left} s</b> : null;
}

// Seconds since the last word from the Chrome extension (owner, 10 Dec 2026: "don't know if it is working or not").
// The extension reports every 2 s while it searches, so a long silence means something is stuck.
function Heartbeat({ at, stopping }: { at: number; stopping: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  if (!at) return null;
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 15) return <span className="finder-beat ok" title="The Chrome extension reports every 2 seconds">● live</span>;
  return <span className="finder-beat late" role="alert">No update from the Chrome extension for {s} s{stopping ? "" : " (an Amazon page can take up to 45 s)"}</span>;
}

// Size chip you can click to type the listing's size (owner, 24 Dec 2026): "12 rolls" for your 4pk = 3 of your units,
// "500ml" for your 250ml = 2. The units go to the Pack (and the profit); both are kept per EAN + ASIN.
function SizeEdit({ typed, supplierSize, onSave, children }: { typed?: string; supplierSize: string; onSave: (sizeText: string | undefined, units: number | "keep" | "other" | undefined) => void; children: React.ReactNode }) {
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState("");
  if (!editing) {
    return (
      <span className="pc-size-edit" role="button" tabIndex={0} title="Wrong size? Click and type this listing's size (e.g. 12 rolls, 500ml, 2 x 250g): the pack and profit follow, kept for next time"
        onClick={(e) => { e.stopPropagation(); setEditing(true); }} onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); setEditing(true); } }}>
        {typed ? <span className="pc-chip ok pc-byyou"><b>Size</b> {typed} · set by you</span> : children}<span className="pc-edit-mark" aria-hidden="true">✎</span>
      </span>
    );
  }
  const done = (v: string) => {
    const text = v.trim();
    if (!text) { setEditing(false); setErr(""); onSave(undefined, undefined); return; }
    const read = unitsFromSize(text, supplierSize), units = wholeUnits(read);
    if (read == null) { setErr(`Can't read that against your ${supplierSize || "size"}: try e.g. 2, twin, 12 rolls, 500ml, 2 x 250g`); return; }
    // The size of one of yours ("twin" for your 2x45g) says nothing about how many the listing holds: "12x ... (Twin Pack)"
    // stays 12. After another typed size, the app's own count comes back.
    setEditing(false); setErr("");
    if (units == null) { onSave(text, "other"); return; } // not your size: Size is a filter, it goes to Other sizes
    onSave(text, units !== 1 ? units : typed ? undefined : "keep");
  };
  return (
    <span className="pc-chip pc-pack-edit" onClick={(e) => e.stopPropagation()}>
      <b>Size of this listing</b>
      <input type="text" autoFocus defaultValue={typed ?? ""} placeholder="e.g. 12 rolls" aria-label="Size of this Amazon listing" style={{ width: 110 }}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") done(e.currentTarget.value); if (e.key === "Escape") { setEditing(false); setErr(""); } }}
        onBlur={(e) => done(e.currentTarget.value)} />
      <small>{err || `yours is ${supplierSize || "?"} · Enter to save · empty = app's reading`}</small>
    </span>
  );
}

// Pack chip you can click to type the number of pieces in the listing (owner, 23 Dec 2026: "Pack (2, ...)" was costed as
// 1). Enter or leaving the box saves it (kept per EAN + ASIN for next time); an empty box goes back to the app's count.
function PackEdit({ k, supPack, supSize, byYou, from, onSave, onOtherSize }: { k: ListingProfit; supPack: number; supSize?: string; byYou: boolean; from?: string; onSave: (units: number | undefined, ofYours?: boolean) => void; onOtherSize?: (pieces: number) => void }) {
  const [editing, setEditing] = useState(false);
  const label = <><b>Amazon pack</b> {piecesText(k.amazonPack, k.per)}{k.mode === "same" ? ` · same as supplier${k.per > 1 ? ` (${supPackText(supPack, supSize, k.per)})` : ""}` : ` · supplier ${supPackText(supPack, supSize, k.per)}`}{byYou ? " · set by you" : from ? " · from product page" : ""}</>;
  if (!editing) {
    return (
      <button type="button" className={`pc-chip pc-chip-btn ${k.mode === "same" ? "ok" : "warn"}${byYou ? " pc-byyou" : ""}`} onClick={(e) => { e.stopPropagation(); setEditing(true); }}
        title={`${k.per > 1 ? `The title says pack of ${piecesText(k.amazonPack, k.per)}: that is ${k.amazonPack} of your ${(supSize || "").trim()}. ` : ""}${from ? `Number of items read on the Amazon product page (${from}). ` : ""}Wrong? Click and type the pack: the profit follows and the number is kept for next time.`}>
        {label} <span aria-hidden="true">✎</span>
      </button>
    );
  }
  const done = (v: string) => {
    setEditing(false);
    const n = parseInt(v, 10);
    if (!(n >= 1)) { onSave(undefined); return; }
    const units = unitsOfPieces(n, k.per);
    if (units !== undefined) onSave(units, n < k.per); else onOtherSize?.(n); // 50 pieces for your 100: another size
  };
  return (
    <span className="pc-chip pc-pack-edit" onClick={(e) => e.stopPropagation()}>
      <b>Pack of this listing</b>
      <input type="number" min={1} step={1} autoFocus defaultValue={piecesText(k.amazonPack, k.per)} aria-label="Pack of this Amazon listing"
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") done(e.currentTarget.value); if (e.key === "Escape") setEditing(false); }}
        onBlur={(e) => done(e.currentTarget.value)} />
      <small>Enter to save · empty = app&apos;s count{k.per > 1 ? ` · 1 = one of your ${(supSize || "").trim()}` : ""}</small>
    </span>
  );
}

function ProductCardView({
  result, profit, sup, onToggle, onToggleAll, onOverride, onFetchDetails, extensionReady, savedKeys, defaultFilter, onSetImage, onSearchAgain, busy,
  position, total, activity, queueAhead, teamNote, queued, onPriceOk, onReadPages, onAddOther, onRemoveAdded, listingSort = "profit", onListingSort, onConfirmBrand, onKeepListing,
  onCheckPack, onPhotoNow, onMove, onCheckBrands, info, supplierSearch, supplierCode, focusAsin, focusAt, onWeight, shortMarks, onRemoveShort,
}: {
  focusAsin?: string; focusAt?: number; // jumped to by ASIN: its tab is opened and the listing shown
  onWeight?: (kg: number | null) => void; // the weight of one piece, typed
  supplierSearch?: string; supplierCode?: string; // the supplier's search address ({q} = the words) and this product's code
  info?: ProductInfo; // extra columns of your file to show in product info
  result: AmazonMatchRow; profit: ProfitSettings; sup: SupplierCost; savedKeys?: Set<string>; defaultFilter: ListingFilter;
  onToggle: (key: string) => void; onToggleAll: (keys: string[], select: boolean) => void;
  onOverride: (key: string, patch: { price?: number; units?: number; preset?: FeePreset; feePct?: number; sizeText?: string }) => void;
  onFetchDetails: (asins: string[]) => Promise<void>; extensionReady: boolean; onSetImage?: (url: string) => void;
  onSearchAgain?: () => void; busy?: boolean;
  onAddOther?: (o: OtherSizeListing, units: number, price: number, fee: OwnFee) => void; onRemoveAdded?: (asin: string) => void;
  listingSort?: ListingSort; onListingSort?: (v: ListingSort) => void; onConfirmBrand?: (asin: string) => void; onKeepListing?: (pageBrandOrAsin: string) => void;
  position?: number; total?: number; // "57 of 848" on every product (owner, 7 Dec 2026)
  activity?: { text: string; waitUntil: number; step?: number }; // this product is being searched: what is happening now
  queued?: boolean; // "Search again" pressed while another search runs: searched as soon as it ends
  shortMarks?: Map<string, ShortlistMark>; onRemoveShort?: (id: number) => Promise<string>; // "" or why not
  earlyPhoto?: ReadyPhoto; // read through photoOf(); here so that the card is drawn again when it comes in
  onPriceOk?: (asin: string, ok: boolean) => void; // £3+ profit: the owner checked the price
  onCheckBrands?: (asins: string[]) => Promise<Record<string, string>>; // Other sizes / variants: brand first; gives back what could not be read
  onReadPages?: (asins: string[]) => Promise<void>; // Other sizes: read their product pages for the size
  onCheckPack?: (asins: string[]) => Promise<void>; // "Check pack": read the product page now, then the AI if still unclear
  onPhotoNow?: () => Promise<string>; // Supplier offers: this product's photo from the supplier's website now
  onMove?: (asin: string, to: Moved | undefined, sizeText?: string) => void; // move a listing to another tab, or back
  queueAhead?: number; teamNote?: string; // still waiting: products to be searched before this one
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<ListingFilter>(defaultFilter);
  const [fetching, setFetching] = useState<Set<string>>(new Set());
  const [checkingPack, setCheckingPack] = useState<Set<string>>(new Set());
  const matches = brandAndSizeMatches(result);
  const others: OtherSizeListing[] = [...unitSizeOthers(result), ...(result.otherSizes ?? [])]
    .filter((o, i, all) => !otherPrivateReason(result, o) && !AMAZON_BRAND.test(o.title) && brandInTitle(brandOf(result), o.title) && all.findIndex((x) => x.asin === o.asin) === i);
  const variants = otherVariants(result);
  const privates = privateListings(result);
  const profits = matches.map((c) => listingProfit(result, c, sup, profit));
  const minProfit = minProfitOf(profit);
  const cardRef = useRef<HTMLElement>(null);
  const focusTab: ListingFilter | "" = !focusAsin ? "" : matches.some((c) => c.asin === focusAsin) ? "all" : variants.some((c) => c.asin === focusAsin) ? "variant"
    : others.some((o) => o.asin === focusAsin) ? "other" : privates.some((x) => x.c.asin === focusAsin) ? "private" : "";
  useEffect(() => {
    if (!focusAt || !focusAsin || !focusTab) return;
    const open = window.setTimeout(() => setFilter(focusTab), 0);
    const t = window.setTimeout(() => {
      const el = cardRef.current?.querySelector(`[data-asin="${focusAsin}"]`);
      if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("pc-found"); window.setTimeout(() => el.classList.remove("pc-found"), 3000); }
    }, 900); // after the page has come to the product
    return () => { window.clearTimeout(open); window.clearTimeout(t); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusAt]);
  // Every tab's number is counted with the SAME test that fills the tab (owner, 25 Dec 2026: "Profitable (0)" showed a
  // profitable listing whose brand was not checked yet). Profitable ones with the brand still to check are shown in the
  // tab with an amber label and counted apart ("0 + 1 to check"); only brand-checked ones count as profitable.
  const countUnder = (f: ListingFilter) => profits.filter((k) => showUnder(f, k, minProfit)).length;
  const profitableCount = profits.filter((k, i) => isProfitable(k, minProfit) && brandConfirmed(matches[i])).length;
  const toCheckCount = countUnder("profitable") - profitableCount;
  const waitingBrand = profits.filter((k, i) => k.calc && k.calc.net > 0 && !brandConfirmed(matches[i])).length;
  const lowCount = countUnder("low");
  const priceless = profits.filter(needsPrice).length;
  const lossCount = countUnder("loss");
  useSalesOf([...matches, ...variants].map((c) => c.asin), [...matches, ...variants].map((c) => c.path)); // drawn again when their sales come in
  const rules = matches.map((c, i) => ruleOf(result, c, profits[i], profit)), bestCount = rules.filter((x) => x.is === "best").length;
  const amazonCount = matches.filter(soldByAmazon).length, sellerUnread = matches.filter((c) => !c.sellerChecked).length;
  const netOf = (k: ListingProfit) => (k.calc ? k.calc.net : -Infinity);
  const shown = matches.map((c, i) => [c, profits[i], i] as const).filter(([c, k, i]) => (filter === "best" ? rules[i].is === "best" : filter === "amazon" ? soldByAmazon(c) : showUnder(filter, k, minProfit)))
    .sort((a, b) => (listingSort === "profit" ? netOf(b[1]) - netOf(a[1]) : 0) || a[2] - b[2])
    .map(([c, k, i]) => [c, k, rules[i]] as const);
  const [caseOpen, setCaseOpen] = useState(false);
  // shown only when it has something to say: a case of more than one, and a way to sell it that earns enough
  const caseWays = result.status === "pending" || sup.pack < 2 ? [] : waysOf(caseListings(result, sup, profit).list, sup.pack, sup.unit), casePick = pickWays(caseWays, minProfit), caseBest = casePick.month ?? casePick.perCase;
  const [zoom, setZoom] = useState<AmazonSearchCandidate | null>(null);
  const [keepaOpen, setKeepaOpen] = useState<Set<string>>(new Set());
  const toggleKeepa = (asin: string) => setKeepaOpen((cur) => { const n = new Set(cur); if (!n.delete(asin)) n.add(asin); return n; });
  const [readingPages, setReadingPages] = useState(false);
  const [brandBusy, setBrandBusy] = useState<Set<string>>(new Set());
  const [brandErrors, setBrandErrors] = useState<Record<string, string>>({});
  const [brandAsk, setBrandAsk] = useState<{ tab: string; asins: string[] }>({ tab: "", asins: [] }); // the last check: says how it ended
  const canCheckBrand = !!onCheckBrands && extensionReady;
  function checkBrandsOf(asins: string[]) {
    if (!onCheckBrands || !asins.length || brandBusy.size) return;
    setBrandBusy(new Set(asins)); setBrandAsk({ tab: filter, asins });
    void onCheckBrands(asins).then((errs) => setBrandErrors((cur) => ({ ...Object.fromEntries(Object.entries(cur).filter(([a]) => !asins.includes(a))), ...errs }))).finally(() => setBrandBusy(new Set()));
  }
  const brandProps = (asin: string) => ({ onCheckBrand: canCheckBrand ? () => checkBrandsOf([asin]) : undefined, checkingBrand: (brandBusy.has(asin) ? "this" : brandBusy.size ? "another" : undefined) as "this" | "another" | undefined, brandError: brandErrors[asin] });
  const brandBar = (list: OtherSizeListing[]) => {
    const todo = list.filter((o) => !o.sellerChecked).map((o) => o.asin), take = todo.slice(0, 20);
    const brandAsked = brandAsk.tab === filter ? brandAsk.asins : [];
    const asked = new Set(brandAsked), out = privates.filter((x) => asked.has(x.c.asin)).length, failed = brandAsked.filter((a) => brandErrors[a]).length;
    const ok = brandAsked.length - out - failed;
    return (todo.length && canCheckBrand) || (brandAsked.length && !brandBusy.size) ? (
      <p className="pc-other-note">
        {todo.length && canCheckBrand ? <button type="button" className="pc-small-btn" disabled={brandBusy.size > 0} onClick={() => checkBrandsOf(take)}
          title="Opens each listing's Amazon page (one every few seconds) and reads its brand and sellers. Private label goes to the Private label tab.">
          {brandBusy.size ? `Checking ${brandBusy.size} brand${brandBusy.size === 1 ? "" : "s"}…` : `Check brands (${take.length}${todo.length > take.length ? ` of ${todo.length}` : ""})`}
        </button> : null}{" "}
        {!brandBusy.size && brandAsked.length ? <span role="status">Checked {brandAsked.length}: {ok} fine{out ? <>, <b>{out} private label</b> (moved to the Private label tab)</> : ", no private label"}{failed ? `, ${failed} not read` : ""}.</span> : null}
      </p>
    ) : null;
  };
  const selected = new Set(result.selectedCandidateKeys ?? []);
  const shownKeys = shown.map(([c]) => candidateKeyOf(c));
  const allSelected = shownKeys.length > 0 && shownKeys.every((key) => selected.has(key));
  const pending = result.status === "pending";
  const noPrice = matches.filter((c, i) => c.asin && !Number.isFinite(profits[i].listingPrice)).map((c) => c.asin);
  const eanKey = String(result.ean || "").replace(/\D/g, "").replace(/^0+/, "");
  async function fetchDetails(asins: string[]) {
    setFetching((f) => new Set([...f, ...asins]));
    try { await onFetchDetails(asins); } finally { setFetching((f) => { const n = new Set(f); asins.forEach((a) => n.delete(a)); return n; }); }
  }
  return (
    <article ref={cardRef} className="pc-card" id={position ? `product-${position}` : undefined}>
      <SupplierPanel result={result} sup={sup} info={info} onWeight={onWeight} search={supplierSearch} code={supplierCode} onSetImage={onSetImage} onPhotoNow={onPhotoNow} />
      <section className="pc-listings" aria-label={`Amazon listings for ${result.title}`}>
        <header className="pc-head">
          <div className="pc-head-title">
            {position ? <span className="pc-num" title="Position in your file">{position} of {total}</span> : null}
            <strong>{pending ? (result.savedLoading ? "Loading the saved result…" : activity ? "Searching Amazon now" : "Waiting to be searched") : `${matches.length} Amazon listing${matches.length === 1 ? "" : "s"}`}</strong>
            {pending && !result.savedLoading ? (
              <span className="pc-activity" role="status">
                {activity ? <>{activity.step ? <b>Step {activity.step}: </b> : null}{activity.text || "Starting…"} {activity.waitUntil ? <Countdown until={activity.waitUntil} /> : null}</>
                  : teamNote ? teamNote : busy ? (queueAhead ? `${queueAhead} product${queueAhead === 1 ? "" : "s"} before this one` : "Next in line") : (result.message || "Not searched")}
              </span>
            ) : null}
            {pending && activity ? <span className="pc-working" aria-hidden="true"><span /></span> : null}
            {!pending && teamNote ? <span className="pc-activity" role="status">{teamNote}</span> : null}
            {!pending && matches.length ? <span className={profitableCount ? "pc-good" : "pc-bad"}>{profitableCount} profitable</span> : null}
            {caseBest ? <button type="button" className="pc-small-btn sc-open" onClick={() => setCaseOpen(true)} title="Singles, small packs or the whole case: what earns most, with the calculation"><b>How to sell this case</b> {caseBest.units === 1 ? "singles" : `pack of ${caseBest.units}`} · {gbp(caseBest.caseProfit)} a case</button> : null}
            {!pending && waitingBrand ? <span className="pc-saved-at" title="Not counted until the brand on its Amazon page is checked">{waitingBrand} waiting for brand check</span> : null}
            {result.savedAt ? <span className="pc-saved-at" title="Shown from an earlier search; Amazon was not searched again">Searched {new Date(result.savedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span> : null}
            {!pending && onSearchAgain && extensionReady ? (
              queued ? <span className="pc-queued" role="status">Next: searched as soon as the product being searched now is done</span>
              : <button type="button" className="pc-small-btn" onClick={onSearchAgain} title={busy ? "Searched right after the product being searched now; the file then carries on by itself" : "Search Amazon again for this product (fresh prices)"}>Search again</button>
            ) : null}
          </div>
          <div className="pc-head-tools">
            {!pending ? (
              <div className="pc-seg" role="group" aria-label="Matches shown for this product" title="This product only">
                <button type="button" aria-pressed={filter === "best"} onClick={() => setFilter("best")} title={`Surely the same product, ${gbp(minProfit)} or more profit, ${bestFromOf(profit)}+ sold a month, not sold by Amazon`}>Best ({bestCount})</button>
                <button type="button" aria-pressed={filter === "profitable"} onClick={() => setFilter("profitable")} title={toCheckCount ? `${toCheckCount} more to check: the price (${gbp(checkFromOf(profit))} or more profit) or the brand on the Amazon page` : undefined}>Profitable ({profitableCount}{toCheckCount ? ` + ${toCheckCount} to check` : ""})</button>
                <button type="button" aria-pressed={filter === "low"} onClick={() => setFilter("low")} title={`Profit above £0 but under ${gbp(minProfit)} gross profit: kept to watch (a shortage can let the price rise)`}>Low profit ({lowCount})</button>
                <button type="button" aria-pressed={filter === "loss"} onClick={() => setFilter("loss")}>Not profitable ({lossCount})</button>
                <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All ({matches.length}{priceless ? `, ${priceless} no price` : ""})</button>
                <button type="button" aria-pressed={filter === "amazon"} onClick={() => setFilter("amazon")} title={`Matches that Amazon itself sells. They stay in the other tabs too.${sellerUnread ? ` ${sellerUnread} listing(s) have no seller read yet.` : ""}`}>Sold by Amazon ({amazonCount})</button>
                <button type="button" aria-pressed={filter === "private"} onClick={() => setFilter("private")} title="Left out by the brand check (another brand on the Amazon page, Generic, Amazon's own brand, only the brand owner sells). Check and keep the ones that are fine.">Private label ({privates.length})</button>
                <button type="button" aria-pressed={filter === "variant"} onClick={() => setFilter("variant")} title="Right brand and size, but the listing names another product of the brand from your supplier list: not counted as matches">Other variants ({variants.length})</button>
                <button type="button" aria-pressed={filter === "other"} onClick={() => setFilter("other")} title="Same product line, another count or size: not counted as matches, no profit worked out">Other sizes ({others.length})</button>
              </div>
            ) : null}
            {noPrice.length && extensionReady ? (
              <button type="button" className="pc-small-btn" disabled={noPrice.every((a) => fetching.has(a))} onClick={() => fetchDetails(noPrice)}>Get missing prices ({noPrice.length})</button>
            ) : null}
            {shown.length ? (
              <>
              <label className="pc-sort" title="Order of the listings below (applies to every product)">Sort
                <select value={listingSort} onChange={(e) => onListingSort?.(e.target.value === "match" ? "match" : "profit")}>
                  <option value="profit">Most profit first</option>
                  <option value="match">Best title match first</option>
                </select>
              </label>
              <label className="pc-selectall"><input type="checkbox" checked={allSelected} onChange={() => onToggleAll(shownKeys, !allSelected)} /> Select all shown</label>
              </>
            ) : null}
          </div>
        </header>
        <div className="pc-scroll">
          {filter === "other" ? (
            <div className="pc-other">
              <p className="pc-other-note">Same brand and most of your title words, but another count or size. Not counted as matches. If one is the same product, enter how many of your units it holds and the price, then “Add as a match”: it moves to the matches, selected, ready for the sheet.</p>
              {onReadPages && extensionReady && others.some((o) => !o.pageSize) ? (
                <p className="pc-other-note">
                  <button type="button" className="pc-small-btn" disabled={readingPages} onClick={() => { setReadingPages(true); void onReadPages(others.filter((o) => !o.pageSize).map((o) => o.asin).slice(0, 20)).finally(() => setReadingPages(false)); }}
                    title="Opens each listing's Amazon product page (one every few seconds) and reads its size, number of items and price. Listings with your size move to the matches.">
                    {readingPages ? "Reading product pages…" : `Read product pages (${Math.min(20, others.filter((o) => !o.pageSize).length)})`}
                  </button>{" "}Listings with your size on their product page move to the matches.
                </p>
              ) : null}
              {brandBar(others)}
              {!others.length ? (
                <p className="pc-empty">No other sizes found in the Amazon searches for this product.{extensionReady && onSearchAgain ? " Products searched before extension 1.6.6 only looked at the searches with your size: “Search again” also searches without it." : ""}{" "}
                  <a href={`https://www.amazon.co.uk/s?k=${encodeURIComponent(`${result.brand || brandFromTitle(result.title)} ${result.title}`.replace(/\s+/g, " ").trim())}`} target="_blank" rel="noreferrer">Search Amazon without the size <ExternalLink size={11} aria-hidden="true" /></a></p>
              ) : null}
              {others.map((o) => (
                <OtherSizeRow key={`${o.asin}-${o.price}-${o.pageUnits ?? ""}`} {...brandProps(o.asin)} o={o} result={result} sup={sup} profit={profit}
                  moved={movedOf(result, o.asin)} typedSize={savedOverrides.get(`${eanDigits(result.ean)}|${o.asin}`)?.sizeText} onUndoMove={onMove ? () => onMove(o.asin, undefined) : undefined}
                  onZoom={setZoom} onReadPage={onReadPages} extensionReady={extensionReady}
                  onAdd={onAddOther ? (x, units, price, fee) => { onAddOther(x, units, price, fee); setFilter("all"); } : undefined} />
              ))}
            </div>
          ) : null}
          {filter === "variant" ? (
            <div className="pc-other">
              <p className="pc-other-note">Right brand and size, but the title names another product of the same brand in your supplier list (another scent or line). Not counted as matches. If one is your product after all, check the units and price, then “Add as a match”.</p>
              {brandBar(variants.map(asOther))}
              {!variants.length ? <p className="pc-empty">No listings of other variants.</p> : null}
              {variants.map((c) => (
                <OtherSizeRow key={c.asin} {...brandProps(c.asin)} result={result} sup={sup} profit={profit} match={titleMatchOf(result, c)} packCount={c.packCount}
                  moved={movedOf(result, c.asin)} onUndoMove={onMove ? () => onMove(c.asin, undefined) : undefined}
                  onZoom={setZoom} onReadPage={(asins) => onFetchDetails(asins)} extensionReady={extensionReady}
                  o={asOther(c)}
                  onAdd={onAddOther ? (x, units, price, fee) => { onAddOther(x, units, price, fee); setFilter("all"); } : undefined} />
              ))}
            </div>
          ) : null}
          {filter === "private" ? (
            <div className="pc-other">
              <p className="pc-other-note">Left out because the Amazon page shows another brand (a seller&apos;s own brand, or a maker such as PZ Cussons), Generic, Amazon&apos;s own brand, or only the brand owner sells it. Not counted or sent to the sheet. Open the product page if unsure; press “Keep” for one that is fine.</p>
              {!privates.length ? <p className="pc-empty">No private-label listings.</p> : null}
              {privates.map(({ c, reason, otherSize }) => {
                const k = listingProfit(result, c, sup, profit);
                const byBrand = brandReason(reason) && c.brandOnPage;
                return (
                  <div key={c.asin} data-asin={c.asin} className="pc-row pc-other-row">
                    <PhotoBox src={c.imageUrl} alt={`Amazon photo: ${c.amazonTitle || c.title}`} size={72} />
                    <div className="pc-info">
                      <div className="pc-row-title">{c.amazonTitle || c.title}</div>
                      <div className="pc-chips">
                        <span className="pc-chip bad">{reason}</span>
                        <span className="pc-chip"><b>Price</b> {Number.isFinite(k.listingPrice) ? gbp(k.listingPrice) : "—"}</span>
                        {otherSize ? <span className="pc-chip"><b>Size</b> another size or count</span> : k.calc ? <span className={`pc-chip ${k.calc.net > 0 ? "ok" : ""}`}><b>Gross profit</b> {gbp(k.calc.net)}</span> : null}
                      </div>
                      <div className="pc-asin-line">
                        <AsinChip asin={c.asin} url={`https://www.amazon.co.uk/dp/${c.asin}`} />
                        <KeepaButton asin={c.asin} open={keepaOpen.has(c.asin)} onToggle={() => toggleKeepa(c.asin)} />
                        <SellerChip c={c} />
                        {onKeepListing ? (
                          <button type="button" className="pc-small-btn" onClick={() => onKeepListing(byBrand ? c.brandOnPage! : `asin ${c.asin}`)}
                            title={byBrand ? `${c.brandOnPage} makes ${brandOf(result)}: keep every ${c.brandOnPage} listing of ${brandOf(result)}` : "This listing is fine: keep it"}>
                            {byBrand ? `Keep: ${c.brandOnPage} is the same company` : "Keep this listing"}
                          </button>
                        ) : null}
                      </div>
                      {keepaOpen.has(c.asin) ? <KeepaPanel asin={c.asin} price={k.listingPrice} /> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
          {!pending && !matches.length && filter !== "other" && filter !== "variant" && filter !== "private" ? (
            <p className="pc-empty">{result.message || "No listing with the same brand and size was found."}
              {others.length ? <> <button type="button" className="pc-linkbtn" onClick={() => setFilter("other")}>{others.length} listing{others.length === 1 ? "" : "s"} in other sizes</button></> : null}</p>
          ) : null}
          {!pending && matches.length && !shown.length ? (
            <p className="pc-empty">{filter === "best" ? "No listing passes all the rules (yet)." : filter === "amazon" ? `Amazon itself sells none of these listings.${sellerUnread ? ` ${sellerUnread} have no seller read yet.` : ""}` : filter === "profitable" ? "No profitable listing at these prices." : filter === "low" ? "No low profit listing." : "No listing at a loss."}{priceless && filter !== "amazon" && filter !== "best" ? ` ${priceless} listing(s) have no price yet.` : ""} <button type="button" className="pc-linkbtn" onClick={() => setFilter("all")}>Show all {matches.length}</button></p>
          ) : null}
          {shown.map(([candidate, k, rule]) => {
            const key = candidateKeyOf(candidate);
            const title = candidate.amazonTitle || candidate.title;
            const c = k.calc;
            const isOpen = open === key;
            const isSel = selected.has(key);
            const saved = savedKeys?.has(`${eanKey}|${candidate.asin}`), mark = shortMarks?.get(shortlistKey(result, candidate.asin));
            const o = overrideOf(result, candidate);
            const url = candidate.asin ? `https://www.amazon.co.uk/dp/${candidate.asin}` : candidate.productUrl;
            return (
              <div key={key} data-asin={candidate.asin} className={`pc-row-wrap${soldByAmazon(candidate) ? " is-amazon" : ""}${isSel ? " is-selected" : ""}${isOpen ? " is-open" : ""}${c ? (k.tooGood ? " st-check" : c.net >= minProfit - 1e-9 ? (brandConfirmed(candidate) ? " st-good" : " st-brand") : c.net > 0 ? " st-low" : " st-bad") : ""}`}>
                <div className="pc-row" onClick={() => setOpen(isOpen ? null : key)} role="button" tabIndex={0} aria-expanded={isOpen}
                  onKeyDown={(e) => { if (e.key === "Enter") setOpen(isOpen ? null : key); }}>
                  <div className="pc-check" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" aria-label={`Select ${title}`} checked={isSel && brandConfirmed(candidate)} disabled={!brandConfirmed(candidate)}
                      title={brandConfirmed(candidate) ? "" : "Brand not checked yet: can't be sent to the sheet"} onChange={() => onToggle(key)} />
                    {mark ? <span className={`pc-saved pc-short ${mark.status}`} title={`Shortlisted by ${mark.by} on ${new Date(mark.at).toLocaleDateString("en-GB")}${mark.decided ? `, ${mark.status} by ${mark.decided}${mark.reason ? `: ${mark.reason}` : ""}` : ""}${mark.status === "rejected" ? ". It can be shortlisted again" : ""}`}>{mark.status === "shortlisted" ? "Listed" : mark.status === "accepted" ? "Accepted" : "Rejected"}</span>
                      : saved ? <span className="pc-saved" title="On the Google Sheet already">Saved</span> : null}
                  </div>
                  <div onClick={(e) => { e.stopPropagation(); setZoom(candidate); }} title="Compare the photos large" className="pc-zoomable">
                    <PhotoBox src={candidate.imageUrl} alt={`Amazon photo: ${title}`} size={96} />
                    <span className="pc-zoom-hint">Compare</span>
                  </div>
                  <div className="pc-info">
                    <RuleBadge rule={rule} />
                    {mark ? <ShortLine key={`${mark.id}-${mark.status}`} mark={mark} onRemove={onRemoveShort} /> : null}
                    <div className="pc-row-title">{dictionaryReady() ? <HighlightedTitle title={title} m={titleMatchOf(result, candidate)} /> : title}</div>
                    <div className="pc-chips">
                      <SizeEdit typed={o.sizeText} supplierSize={result.size || ""} onSave={(sizeText, units) => units === "other" ? onMove?.(candidate.asin, "size", sizeText) : onOverride(key, units === "keep" ? { sizeText } : { sizeText, units })}>
                      {candidate.sizeFrom ? <span className="pc-chip ok" title="The title gives no size: read on the Amazon product page"><b>Size</b> {candidate.sizeFrom}</span>
                        : (() => {
                          // Count sizes: "Pack of 3 Satchets" is the supplier's 3pk (owner, 14 Dec 2026)
                          // A single item ("SINGLE", owner 21 Dec 2026): one item is your unit; how many are in the listing is the Pack
                          // Widths / lengths ("300mm x 300m", owner 24 Dec 2026)
                          const dimText = lengthText(title);
                          if (dimText && lengthText(`${result.title} ${result.size || ""}`)) {
                            const same = dimensionCheck(`${result.title} ${result.size || ""}`, title) === "ok";
                            return <span className={`pc-chip${same ? " ok" : " warn"}`}><b>Size</b> {dimText}{same ? " · same as yours" : ` · yours is ${lengthText(result.title) || result.size}`}</span>;
                          }
                          if (isSingleSize(result.size) && !/\d\s*(?:ml|cl|l|ltr|litres?|g|kg|oz|cm|mm)\b/i.test(title)) return <span className="pc-chip ok" title="Your size is one item: the number of items is shown as the Pack"><b>Size</b> single item · same as your {result.size}</span>;
                          if (multipackOf(result.size || "")) {
                            const u = k.amazonPack, known = !!o.units || titleReadOf(result, candidate).sure || !!candidate.ai;
                            return <span className={`pc-chip${known ? " ok" : ""}`}><b>Size</b> {!known ? `${amazonSizeText(title)} · yours is ${result.size}` : u === 1 ? `same as your ${result.size}` : `${u} × your ${result.size}`}</span>;
                          }
                          if (k.per > 1) return <span className="pc-chip" title={`The title gives one number, as the pack: single pieces, ${piecesText(k.amazonPack, k.per)} in the pack. Your size is ${result.size}. Click to type the size.`}><b>Size</b> {measureText(title) || "single"}</span>;
                          const n = supplierCount(result.size || "");
                          if (n < 2) return <span className="pc-chip"><b>Size</b> {amazonSizeText(title)}</span>;
                          // "6 x 3 Vac Sacs", "12 packs of 100 sheets": the size is the 3; "12 Rolls" for your 4pk = 3 of yours
                          const m = timesToX(title).match(new RegExp(`(?:\\bx\\s*|\\bof\\s+)${n}(?![\\d.,])\\s*((?:[a-z-]+\\s+)?(?:${PIECE_WORDS})\\b)?`, "i"));
                          const own = m || packsOfSupplierCount(title, n) > 0 || new RegExp(`(?:^|[^\\d.,])${n}\\s*(?:'?s\\b|pk\\b|packs?\\b|[a-z-]*\\s*(?:${PIECE_WORDS})\\b)`, "i").test(title);
                          const text = own ? `${n}${m?.[1] ? ` ${m[1]}` : supplierCountWord(result.size || "")}` : amazonSizeText(title) !== "—" ? amazonSizeText(title) : k.amazonPack > 1 ? `${k.amazonPack * n} pieces` : "not in title", many = !own && k.amazonPack > 1 && titleReadOf(result, candidate).sure;
                          return <span className={`pc-chip${own || many ? " ok" : ""}`} title={`Your size is ${result.size}`}><b>Size</b> {text}{own ? ` · same as your ${result.size}` : many ? ` = ${k.amazonPack} × your ${result.size}` : ` · yours is ${result.size}`}</span>;
                        })()}
                      </SizeEdit>
                      <PackEdit k={k} supPack={sup.pack} supSize={result.size} byYou={!!o.units} from={saidTwice(result, candidate) ? undefined : candidate.countFrom} onSave={(units, ofYours) => onOverride(key, { units, ...(ofYours ? { sizeText: result.size } : {}) })} // "1" at a 100 pack: one of your 100pk
                        onOtherSize={onMove ? (n) => onMove(candidate.asin, "size", `${n} pieces`) : undefined} />
                      {!o.units && saidTwice(result, candidate) ? <span className="pc-chip warn" title={`${titleReadOf(result, candidate).why} The bigger count is costed until you type the right one at Amazon pack ✎.`}>Pack unclear: 1 or {titleReadOf(result, candidate).atLeast}?</span> : !candidate.ai && !candidate.countFrom && !candidate.addedByYou && !o.units && !titleReadOf(result, candidate).sure
                        ? (onCheckPack && extensionReady ? (
                          <button type="button" className="pc-chip warn pc-chip-btn" disabled={checkingPack.has(candidate.asin)}
                            title={`The title doesn't make the pack count clear (${titleReadOf(result, candidate).why}). One click: reads this listing's Amazon product page (Number of items, About this item); if that doesn't settle it either, the AI reads it.`}
                            onClick={(e) => { e.stopPropagation(); const a = candidate.asin; setCheckingPack((s) => new Set(s).add(a));
                              void onCheckPack([a]).finally(() => setCheckingPack((s) => { const n = new Set(s); n.delete(a); return n; })); }}>
                            {checkingPack.has(candidate.asin) ? "Reading the product page…" : `Pack unclear (${piecesText(titleReadOf(result, candidate).units, k.per)}?) · Check now`}
                          </button>
                        ) : <span className="pc-chip warn" title={`The title doesn't make the pack count clear: ${titleReadOf(result, candidate).why}. The AI reads it when a model is free; until then check the pack by eye.`}>Pack unclear ({piecesText(titleReadOf(result, candidate).units, k.per)}?) · check by eye</span>) : null}
                      {candidate.ai ? (
                        <span className={`pc-chip ${candidate.ai.sameSize ? (aiUnitsOf(candidate) ? "ok" : "") : "warn"}`}
                          title={`AI title reader${candidate.ai.by ? ` · ${candidate.ai.by}` : ""} (${candidate.ai.confidence} confidence): ${candidate.ai.reason}${candidate.ai.confidence === "low" ? " · low confidence, not used" : ""}`}>
                          <b>AI</b> {candidate.ai.units} of your units{candidate.ai.perItem ? ` · ${candidate.ai.perItem} each` : ""}{candidate.ai.sameSize ? "" : " · other size?"}{aiSameProduct(result, candidate) === true && dictionaryReady() && titleMatchOf(result, candidate).label === "variant" ? " · same product (title words say otherwise)" : ""}
                        </span>
                      ) : null}
                      <span className="pc-chip"><b>Price</b> {Number.isFinite(k.listingPrice) ? gbp(k.listingPrice) : "—"}{k.amazonPack !== 1 && Number.isFinite(k.listingPrice) ? <small> {gbp(amazonUnit(k))} {k.per > 1 ? `per ${k.per}` : "each"}</small> : null}{candidate.buyBox && candidate.buyBox !== candidate.price ? <small> Buy Box {candidate.buyBox}</small> : null}</span>
                      <span className={`pc-chip${k.feeFrom === "keepa" ? " ok" : ""}`} title={k.presetFrom}><b>Amazon fee</b> {k.calc ? `${k.calc.refPct}%` : feeShort(k.preset)} {k.feeFrom === "keepa" ? "✓ checked" : k.feeFrom === "you" ? "· set by you" : k.feeFrom === "same" ? "· same sub-category" : k.feeFrom === "search" ? "· estimated from search results" : "· estimate"}</span>
                      <SalesChip asin={candidate.asin} label={candidate.bought} match={keepaTurn(result, candidate, k, profit) !== null} />
                      {candidate.addedByYou ? <span className="pc-chip warn" title="You moved this listing from Other sizes">Added by you
                        {onRemoveAdded ? <> · <button type="button" className="pc-linkbtn" onClick={(e) => { e.stopPropagation(); onRemoveAdded(candidate.asin); }}>move back</button></> : null}</span> : null}
                    </div>
                    <div className="pc-asin-line" onClick={(e) => e.stopPropagation()}>
                      <AsinChip asin={candidate.asin} url={url} />
                      {candidate.sellerChecked ? <span className="pc-chip ok" title={`Brand on the Amazon page${candidate.soldBy ? ` · sold by ${candidate.soldBy}` : ""}`}><b>Brand</b> {candidate.brandOnPage || "—"}</span>
                        : <span className="pc-chip warn" title="The brand under the title on the Amazon page is read automatically after the search. Until then this listing is not counted or sent to the sheet.">
                          {fetching.has(candidate.asin) ? "Reading brand from the Amazon page…" : candidate.sellerError ? `Brand not read: ${candidate.sellerError}` : "Brand not checked yet"}
                          {extensionReady && !fetching.has(candidate.asin) ? <> · <button type="button" className="pc-linkbtn" onClick={(e) => { e.stopPropagation(); void fetchDetails([candidate.asin]); }} title="Read the brand from this listing's Amazon page now">check now</button></> : null}</span>}
                      <SellerChip c={candidate} />
                      {unitStatus(result, candidate) === "unknown" && unitOf(result)?.kind !== "sht" ? <span className="pc-chip warn" title={`Your unit is ${unitOf(result)?.value}${unitOf(result)?.kind === "wt" ? "g" : unitOf(result)?.kind === "vol" ? "ml" : " sheets"}; this title shows none: check by eye`}>Unit size not in title</span> : null}
                      {dictionaryReady() && !candidate.addedByYou && aiSameProduct(result, candidate) !== true ? <TitleChips m={titleMatchOf(result, candidate)} /> : null}
                    </div>
                  </div>
                  {/* Right column (owner, 24 Dec 2026: compact): Move to… level with the title, the profit, then the ASIN and links */}
                  <div className="pc-profit" onClick={(e) => { if (!c) e.stopPropagation(); }}>
                    {onMove && candidate.asin && !candidate.addedByYou ? (
                        // a dropdown, not a button, so a stray click moves nothing (owner, 24 Dec 2026)
                        <select className="pc-move" value="" aria-label={`Move ${candidate.asin} to another tab`} title="Not your product or not your size? Move it: kept for next time, undo in that tab"
                          onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}
                          onChange={(e) => { const v = e.target.value as Moved | ""; if (v) onMove(candidate.asin, v); }}>
                          <option value="">Move to…</option>
                          <option value="size">Other sizes (another size or count)</option>
                          <option value="variant">Other variants (another scent / line)</option>
                          <option value="not">Not this product</option>
                        </select>
                      ) : null}
                    {c ? (
                      <>
                        {/* number and label on one line, then per pack · margin · ROI (owner, 24 Dec 2026: compact) */}
                        <div className="pc-profit-top">
                          <strong className={k.tooGood ? "pc-low" : c.net >= minProfit - 1e-9 ? "pc-good" : c.net > 0 ? "pc-low" : "pc-bad"}>{gbp(c.net)}</strong>
                          <span className={`pc-status ${c.net >= minProfit - 1e-9 && !k.tooGood ? (brandConfirmed(candidate) ? "good" : "check") : c.net > 0 && !k.tooGood ? "low" : "bad"}`}
                          title={c.net >= minProfit - 1e-9 && !k.tooGood && !brandConfirmed(candidate) ? "Not counted as profitable until the brand on its Amazon page is checked (check now)" : undefined}>
                          {k.tooGood ? "check the price" : c.net >= minProfit - 1e-9 ? (brandConfirmed(candidate) ? "profit" : "profit · check brand") : c.net > 0 ? "low profit" : "not profitable"}</span>
                        </div>
                        <span title={k.modeText}>pack of {piecesText(k.packUsed, k.per)} · margin {pc(c.margin)} · ROI {pc(c.roi)}</span>
                        {k.tooGood ? (
                          <span className="pc-toogood" onClick={(e) => e.stopPropagation()} title={`A profit of ${gbp(checkFromOf(profit))} or more is often one seller's inflated price. Not counted as profitable until you check the price on Amazon and mark it OK.`}>
                            Too good? Check the price{onPriceOk ? <> · <button type="button" className="pc-linkbtn" onClick={() => onPriceOk(candidate.asin, true)}>Price is OK</button></> : null}
                          </span>
                        ) : c.net >= checkFromOf(profit) - 1e-9 && isPriceOk(result, candidate) ? (
                          <span className="pc-priceok" onClick={(e) => e.stopPropagation()}>Price checked by you{onPriceOk ? <> · <button type="button" className="pc-linkbtn" onClick={() => onPriceOk(candidate.asin, false)}>undo</button></> : null}</span>
                        ) : null}
                      </>
                    ) : (
                      <div className="pc-noprice">
                        <input type="number" step="0.01" min="0" placeholder="£ price" aria-label={`Price for ${candidate.asin}`} defaultValue={o.price ?? ""}
                          onChange={(e) => onOverride(key, { price: parseFloat(e.target.value) || undefined })} />
                        {candidate.asin && extensionReady ? (
                          <button type="button" className="pc-small-btn" disabled={fetching.has(candidate.asin)} onClick={() => fetchDetails([candidate.asin])}>
                            {fetching.has(candidate.asin) ? "Fetching…" : "Get price"}
                          </button>
                        ) : null}
                      </div>
                    )}
                    <KeepaButton asin={candidate.asin} open={keepaOpen.has(candidate.asin)} onToggle={() => toggleKeepa(candidate.asin)} />
                  </div>
                </div>
                {keepaOpen.has(candidate.asin) ? <KeepaPanel asin={candidate.asin} price={k.listingPrice} netAt={(x) => listingProfit(result, candidate, sup, profit, x).calc?.net} /> : null}
                {isOpen ? (
                  <ComparisonDetail result={result} candidate={candidate} k={k} sup={sup} profit={profit}
                    onOverride={(patch) => onOverride(key, patch)} onFetch={() => fetchDetails([candidate.asin])}
                    fetching={fetching.has(candidate.asin)} extensionReady={extensionReady} onZoom={() => setZoom(candidate)} />
                ) : null}
              </div>
            );
          })}
        </div>
      </section>
      {caseOpen ? <SellCase v={caseView(result, sup, profit)} onClose={() => setCaseOpen(false)} onListing={(asin) => { setCaseOpen(false); setFilter("all"); window.setTimeout(() => { const el = cardRef.current?.querySelector(`[data-asin="${asin}"]`); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("pc-found"); window.setTimeout(() => el.classList.remove("pc-found"), 3000); } }, 150); }} /> : null}
      {zoom ? <PhotoCompare result={result} candidate={zoom} onClose={() => setZoom(null)} /> : null}
    </article>
  );
}

// Large side-by-side photos for the visual check (owner, 3 Dec 2026: small photos are not comparable). Click a photo
// to zoom in (2x, drag to scroll); Esc or the background closes it.
function PhotoCompare({ result, candidate, onClose }: { result: AmazonMatchRow; candidate: AmazonSearchCandidate; onClose: () => void }) {
  const [zoomed, setZoomed] = useState<"" | "s" | "a">("");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const title = candidate.amazonTitle || candidate.title;
  const pane = (which: "s" | "a", label: string, src: string, text: string) => (
    <figure className={`pc-lb-pane${zoomed === which ? " is-zoomed" : ""}`}>
      <figcaption><b>{label}</b> {text}</figcaption>
      <div className="pc-lb-img" onClick={() => setZoomed(zoomed === which ? "" : which)}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={`${label} photo`} onError={(e) => { const p = imageSource(src); if (p !== src && !e.currentTarget.src.includes(p)) e.currentTarget.src = p; }} />
        ) : <span>No photo</span>}
      </div>
    </figure>
  );
  // drawn at the end of the page: inside a product card it would be cut to the card (the cards are only drawn when on screen)
  return createPortal(
    <div className="pc-lightbox" role="dialog" aria-modal="true" aria-label="Compare photos" onClick={onClose}>
      <div className="pc-lb-inner" onClick={(e) => e.stopPropagation()}>
        <div className="pc-lb-head">
          <strong>Same product?</strong>
          <span className="pc-muted">Click a photo to zoom in. Esc closes.</span>
          <button type="button" className="pc-small-btn" onClick={onClose}>Close</button>
        </div>
        <div className="pc-lb-grid">
          {pane("s", "Supplier", photoOf(result), `${result.title} · ${result.size}`)}
          {pane("a", `Amazon ${candidate.asin}`, largeAmazonImage(candidate), title)}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function AttributeMatchSummary({ result, candidate }: { result: AmazonMatchRow; candidate: AmazonSearchCandidate }) {
  const attributes = [
    { label: "Brand", value: result.brand, match: candidate.brandMatch },
    { label: "Variant", value: result.variant, match: candidate.variantMatch },
    ...(!result.variant && result.title && candidate.variantMatch === false
      ? [{ label: "Title variant", value: result.title, match: false }]
      : []),
    { label: "Size", value: result.size, match: candidate.sizeMatch },
    { label: "Pack", value: result.pack, match: candidate.packMatch },
  ].filter(({ value }) => value.trim());

  if (!attributes.length) return null;

  return (
    <div className="amazon-attribute-checks" role="list" aria-label="Quick supplier attribute checks" style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "12px" }}>
      {attributes.map(({ label, value, match }) => {
        const isSingleItemFallback = label === "Pack" && candidate.packMatchType === "single-item-fallback";
        const isPackCountDiffAllowed = label === "Pack" && candidate.packMatchType === "pack-count-difference-allowed";
        const packDifferenceAllowed = label === "Pack" && (match === false || isPackCountDiffAllowed);
        const state = match === true || packDifferenceAllowed ? "match" : match === false ? "mismatch" : "unknown";
        const stateLabel = isPackCountDiffAllowed
          ? "Pack count differs (allowed)"
          : packDifferenceAllowed
            ? "Allowed difference"
            : isSingleItemFallback
              ? "Single-item fallback"
              : match === true
                ? "Match"
                : match === false
                  ? "Mismatch"
                  : "Check";
        const displayValue = isPackCountDiffAllowed
          ? `${value} (pack count differs - same item size)`
          : packDifferenceAllowed
            ? `${value} (pack count may differ)`
            : isSingleItemFallback
              ? `${value} (single-item fallback)`
              : value;
        const stateColors = {
          match: { bg: "#dcfce7", color: "#166534", iconColor: "#16a34a" },
          mismatch: { bg: "#fee2e2", color: "#991b1b", iconColor: "#dc2626" },
          unknown: { bg: "#fef3c7", color: "#000", iconColor: "#d97706" },
        };
        const colors = stateColors[state as keyof typeof stateColors] || stateColors.unknown;

        return (
          <span
            key={label}
            role="listitem"
            className={`amazon-attribute-check amazon-attribute-${state}`}
            aria-label={`Supplier ${label} ${value}: ${stateLabel.toLowerCase()} against the Amazon listing`}
            title={`Supplier ${label} ${value} · ${stateLabel.toLowerCase()} against the Amazon listing`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "6px 10px",
              borderRadius: "6px",
              backgroundColor: colors.bg,
              color: colors.color,
              fontSize: "12px",
              fontWeight: 500,
            }}
          >
            {match === true ? <Check size={12} aria-hidden="true" style={{ color: colors.iconColor }} /> : null}
            {match === false ? <X size={12} aria-hidden="true" style={{ color: colors.iconColor }} /> : null}
            {match === undefined ? <CircleHelp size={12} aria-hidden="true" style={{ color: colors.iconColor }} /> : null}
            <strong style={{ fontWeight: 600 }}>{label}</strong>
            <span style={{ fontWeight: 400 }}>{displayValue}</span>
            <span className="amazon-attribute-status" style={{ fontSize: "10px", textTransform: "uppercase", opacity: 0.8 }}>{stateLabel}</span>
          </span>
        );
      })}
    </div>
  );
}

function ScoreMetric({
  label,
  percentage,
  help,
  emptyLabel = "Not scored",
}: {
  label: string;
  percentage: number | null;
  help?: string;
  emptyLabel?: string;
}) {
  const value = percentage === null ? emptyLabel : `${Math.round(percentage)}%`;
  const isEmpty = percentage === null;
  return (
    <div
      className={`amazon-score-metric${isEmpty ? " amazon-score-metric-empty" : ""}`}
      aria-label={`${label}: ${value}`}
      title={help}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: "2px",
        padding: "8px 12px",
        backgroundColor: isEmpty ? "#f1f5f9" : "#f8fafc",
        borderRadius: "8px",
        border: isEmpty ? "1px dashed #cbd5e1" : "1px solid #e2e8f0",
        minWidth: "70px",
      }}
    >
      <strong style={{ fontSize: "18px", fontWeight: 700, color: isEmpty ? "#94a3b8" : "#1e293b" }}>{value}</strong>
      <span style={{ fontSize: "11px", color: "#000", textTransform: "uppercase", letterSpacing: "0.3px" }}>{label}</span>
    </div>
  );
}

function CandidateRow({
  candidate,
  index,
  isSelected,
  onSelect,
  onDetails,
  sourceTitle,
  fallbackSearchUrl,
  result,
  onToggleExpand,
  isExpanded,
}: {
  candidate: AmazonSearchCandidate;
  index: number;
  isSelected: boolean;
  onSelect: () => void;
  onDetails: (candidate: AmazonSearchCandidate) => void;
  sourceTitle: string;
  fallbackSearchUrl: string;
  result: AmazonMatchRow;
  onToggleExpand: () => void;
  isExpanded: boolean;
}) {
  const [isHovered, setIsHovered] = useState(false);
  const displayTitle = candidate.amazonTitle || candidate.title;
  const sellerValue = candidate.seller || (candidate.listingDetailsChecked ? "Not shown" : "Not checked");
  const visualLabel = candidate.visualVerdict
    ? visualLabels[candidate.visualVerdict]
    : candidate.tier === "low"
      ? "Manual review"
      : `${candidate.tier} match`;

  const tierColors = {
    high: { bg: "#dcfce7", color: "#166534", border: "#86efac" },
    medium: { bg: "#fef3c7", color: "#000", border: "#fde68a" },
    low: { bg: "#fef3c7", color: "#000", border: "#fde68a" },
  };
  const tierColor = tierColors[candidate.tier as keyof typeof tierColors] || tierColors.medium;

  const visualVerdictColors = {
    strong: { bg: "#dcfce7", color: "#166534" },
    possible: { bg: "#fef3c7", color: "#000" },
    different: { bg: "#fee2e2", color: "#991b1b" },
    uncertain: { bg: "#f1f5f9", color: "#000" },
    unavailable: { bg: "#f1f5f9", color: "#000" },
  };
  const visualColor = candidate.visualVerdict ? visualVerdictColors[candidate.visualVerdict] : visualVerdictColors.unavailable;

  const stageLabels: Record<string, string> = {
    "ean": "EAN",
    "brand-size": "Brand + Size",
    "brand-size-variant": "Brand + Size + Variant",
    "brand-title-size": "Brand + Title + Size",
    "brand-title-size-variant": "Brand + Title + Size + Variant",
    "brand-title": "Brand + Title",
    "brand-title-variant": "Brand + Title + Variant",
    "size-title": "Size + Title",
    "size-title-variant": "Size + Title + Variant",
    "title-only": "Title Only",
    "title-variant": "Title + Variant",
    "image": "Image",
    "image-brand-size": "Image + Brand + Size",
    "brand-size-category": "Brand + Size + Category",
    "brand-title-category": "Brand + Title + Category",
    "brand-only": "Brand Only",
    "detail": "Detailed",
    "category": "Category",
    "brand": "Brand",
    "title-specific": "Specific Title",
    "title-fallback": "Title Fallback",
  };

  return (
    <>
      <tr
        className={`amazon-candidate-row${isSelected ? " is-selected" : ""}`}
        style={{
          backgroundColor: isSelected ? "#eff6ff" : (index % 2 === 0 ? "#ffffff" : "#fafafa"),
          borderBottom: "1px solid #e2e8f0",
          transition: "background-color 0.15s ease",
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <td style={{ width: "48px", padding: "12px 8px", textAlign: "center", verticalAlign: "middle" }}>
          <button
            type="button"
            onClick={onSelect}
            aria-label={isSelected ? `Deselect ${displayTitle}` : `Select ${displayTitle}`}
            aria-pressed={isSelected}
            style={{
              width: "22px",
              height: "22px",
              borderRadius: "4px",
              border: isSelected ? "2px solid #3b82f6" : "2px solid #cbd5e1",
              backgroundColor: isSelected ? "#3b82f6" : "transparent",
              color: "white",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              transition: "all 0.15s ease",
              padding: 0,
            }}
          >
            {isSelected && <Check size={14} aria-hidden="true" />}
          </button>
        </td>
        <td style={{ width: "130px", padding: "12px 8px", verticalAlign: "middle" }}>
          <ImageFrame
            src={candidate.imageUrl}
            alt={`Amazon listing image: ${displayTitle}`}
            label={visualLabel}
            width={110}
            height={110}
          />
        </td>
        <td style={{ padding: "12px 16px", verticalAlign: "top", minWidth: "280px" }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: "10px" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p className="amazon-candidate-title" title={displayTitle} style={{ margin: "0 0 6px 0", fontSize: "14px", fontWeight: 500, color: "#000", lineHeight: 1.3, overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{displayTitle}</p>

              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                <span style={{ display: "inline-flex", alignItems: "center", padding: "3px 8px", borderRadius: "4px", fontSize: "11px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.3px", backgroundColor: tierColor.bg, color: tierColor.color, border: `1px solid ${tierColor.border}` }}>
                  {candidate.tier.toUpperCase()}
                </span>
                {candidate.visualVerdict && (
                  <span style={{ display: "inline-flex", alignItems: "center", padding: "3px 8px", borderRadius: "4px", fontSize: "11px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.3px", backgroundColor: visualColor.bg, color: visualColor.color }}>
                    {visualLabels[candidate.visualVerdict]}
                  </span>
                )}
                <span style={{ fontSize: "11px", color: "#000", backgroundColor: "#f1f5f9", padding: "3px 8px", borderRadius: "4px" }}>
                  {stageLabels[candidate.searchedBy] || candidate.searchedBy}
                </span>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", fontSize: "12px", color: "#000", marginBottom: "8px" }}>
                <span><strong>Price:</strong> {candidate.amazonUnitPrice ? `${candidate.amazonUnitPrice} / item` : candidate.price || "Not found"}</span>
                <span><strong>Pack:</strong> {candidate.amazonPackBreakdown ?? candidate.amazonPackCount ?? "Not identified"}</span>
                <span><strong>ASIN:</strong> {candidate.asin || "N/A"}</span>
              </div>

              <AttributeMatchSummary result={result} candidate={candidate} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px", flexShrink: 0 }}>
              <button
                type="button"
                onClick={onToggleExpand}
                aria-expanded={isExpanded}
                style={{ padding: "6px 12px", fontSize: "12px", display: "inline-flex", alignItems: "center", gap: "4px" }}
              >
                {isExpanded ? (
                  <>
                    <ChevronUp size={13} aria-hidden="true" />
                    Hide
                  </>
                ) : (
                  <>
                    <ChevronDown size={13} aria-hidden="true" />
                    Details
                  </>
                )}
              </button>
              <a className="amazon-product-link" href={candidate.productUrl || fallbackSearchUrl} target="_blank" rel="noreferrer" style={{ padding: "6px 12px", fontSize: "12px", display: "inline-flex", alignItems: "center", gap: "4px", textAlign: "center" }}>
                <ExternalLink size={13} aria-hidden="true" /> Open
              </a>
            </div>
          </div>
        </td>
        <td style={{ width: "140px", padding: "12px 16px", verticalAlign: "top" }}>
          <div className="amazon-candidate-scores" aria-label="Independent match scores" style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <ScoreMetric label="Title match" percentage={typeof candidate.titleWordCoverage === "number" ? candidate.titleWordCoverage * 100 : null} />
            <ScoreMetric
              label="Image match"
              percentage={typeof candidate.imageMatchScore === "number" ? candidate.imageMatchScore : null}
              emptyLabel="Check failed"
              help="Visual evidence is required; an unavailable or inconclusive image check cannot confirm this listing."
            />
          </div>
        </td>
      </tr>
      {isExpanded && (
        <tr className="amazon-candidate-expanded-row" style={{ backgroundColor: isSelected ? "#eff6ff" : "#fafafa" }}>
          <td colSpan={5} style={{ padding: "0 16px 16px 72px", borderBottom: "1px solid #e2e8f0" }}>
            <div style={{ padding: "16px", backgroundColor: "#ffffff", borderRadius: "8px", border: "1px solid #e2e8f0", marginTop: "8px" }}>
              <div className="amazon-candidate-popover-heading" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px", paddingBottom: "12px", borderBottom: "1px solid #e2e8f0" }}>
                <p className="amazon-compare-label" style={{ margin: 0, fontSize: "11px", fontWeight: 600, color: "#000", textTransform: "uppercase", letterSpacing: "0.5px" }}>AMAZON LISTING DETAILS</p>
                {isSelected && <span className="amazon-top-match-label" style={{ fontSize: "11px", fontWeight: 600, color: "#3b82f6", backgroundColor: "#dbeafe", padding: "3px 8px", borderRadius: "4px" }}>Selected Match</span>}
              </div>
              <p className="amazon-candidate-title-full" style={{ margin: "0 0 8px 0", fontSize: "15px", fontWeight: 600, color: "#000" }}>{displayTitle}</p>
              {candidate.amazonTitle && candidate.amazonTitle !== candidate.title ? (
                <p className="amazon-candidate-search-title" style={{ margin: "0 0 12px 0", fontSize: "13px", color: "#000" }}>Search result label: {candidate.title}</p>
              ) : null}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px", marginBottom: "16px" }}>
                <p className="amazon-candidate-detail" style={{ margin: 0, fontSize: "13px" }}><strong>Brand:</strong> {candidate.amazonBrand || (candidate.listingDetailsChecked ? "Not shown" : "Not checked")}</p>
                <p className="amazon-candidate-detail" style={{ margin: 0, fontSize: "13px" }}><strong>Shipper / seller:</strong> {sellerValue}</p>
                <p className="amazon-candidate-detail" style={{ margin: 0, fontSize: "13px" }}><strong>Amazon listing price:</strong> {candidate.price || "Not found"}</p>
                <p className="amazon-candidate-detail" style={{ margin: 0, fontSize: "13px" }}><strong>Pack quantity in listing:</strong> {candidate.amazonPackBreakdown ?? candidate.amazonPackCount ?? "Not identified"}</p>
                <p className="amazon-candidate-detail" style={{ margin: 0, fontSize: "13px" }}><strong>ASIN:</strong> {candidate.asin || "Not available"}</p>
              </div>
              {candidate.amazonUnitPrice || candidate.supplierPackEquivalentPrice ? (
                <div className="amazon-unit-price" style={{ marginBottom: "16px", padding: "12px", backgroundColor: "#f8fafc", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
                  {candidate.amazonUnitPrice ? (
                    <p style={{ margin: "0 0 6px 0", fontSize: "13px" }}><strong>Amazon price per item:</strong> {candidate.amazonUnitPrice}</p>
                  ) : null}
                  {candidate.supplierPackEquivalentPrice && result.pack ? (
                    <p style={{ margin: "0", fontSize: "13px" }}><strong>At supplier pack size ({result.pack}):</strong> {candidate.supplierPackEquivalentPrice}</p>
                  ) : null}
                  <small style={{ color: "#000" }}>Estimated from the listing price and pack count in the title (assumed one item when omitted).</small>
                </div>
              ) : null}
              <AttributeMatchSummary result={result} candidate={candidate} />
              {candidate.visualReason ? <p className="amazon-candidate-visual-reason" style={{ margin: "12px 0 0 0", fontSize: "13px", color: "#000", padding: "10px", backgroundColor: "#f8fafc", borderRadius: "6px" }}>{candidate.visualReason}</p> : null}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function AmazonDetailsButton({
  candidate,
  sourceTitle,
  onDetails,
}: {
  candidate: AmazonSearchCandidate;
  sourceTitle: string;
  onDetails: (candidate: AmazonSearchCandidate) => void;
}) {
  const [isLoading, setIsLoading] = useState(false);

  async function loadDetails() {
    if (!candidate.asin || isLoading) return;
    setIsLoading(true);
    try {
      const response = await fetch("/api/amazon/offer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ asin: candidate.asin }),
      });
      const payload = (await response.json().catch(() => null)) as AmazonOfferDetailsResponse | null;
      if (!response.ok || !payload) {
        throw new Error("Could not read Amazon listing details. Open the listing to verify them manually.");
      }

      const amazonTitle = payload.amazonTitle.trim();
      const updatedCandidate = updateAmazonTitleMatch(sourceTitle, {
        ...candidate,
        amazonTitle: amazonTitle || candidate.amazonTitle,
        amazonBrand: payload.amazonBrand.trim() || candidate.amazonBrand,
        seller: payload.seller.trim() || candidate.seller,
        price: payload.price.trim() || candidate.price,
        listingDetailsChecked: true,
        listingDetailsMessage: payload.message,
      });
      onDetails(updatedCandidate);
    } catch (error) {
      onDetails({
        ...candidate,
        listingDetailsChecked: true,
        listingDetailsMessage: error instanceof Error ? error.message : "Could not read Amazon listing details.",
      });
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <button
      type="button"
      className="secondary-button amazon-details-button"
      onClick={loadDetails}
      disabled={isLoading || !candidate.asin}
      aria-busy={isLoading}
      title={candidate.asin ? undefined : "Amazon did not provide an ASIN for this listing."}
      style={{ padding: "8px 12px", fontSize: "13px" }}
    >
      {isLoading ? <LoaderCircle size={13} className="amazon-detail-spinner" aria-hidden="true" /> : null}
      {isLoading ? "Checking Amazon…" : candidate.listingDetailsChecked ? "Refresh page details" : "Read Amazon page details"}
    </button>
  );
}

// Which row has the column names? (owner, 15 Dec 2026: "headers are not at row 1 ... ask the user the header row number")
// The top of the sheet as it is in Excel, with row numbers and column letters; click a row or type its number.
function HeaderRowStep({ fileName, preview, detected, busy, onUse, onCancel }: {
  fileName: string; preview: string[][]; detected: number | null; busy?: boolean;
  onUse: (row: number, noHeader: boolean) => void; onCancel: () => void;
}) {
  const [row, setRow] = useState(String(detected ?? 1));
  const [noHeader, setNoHeader] = useState(detected === null);
  const n = Math.max(1, Math.min(preview.length || 1, parseInt(row, 10) || 1));
  const cols = Math.max(0, ...preview.map((r) => r.length));
  return (
    <section className="header-step" aria-label="Choose the header row">
      <div className="offer-columns-head">
        <strong>Which row has the column names?</strong>
        <span><b>{fileName}</b> as it is in Excel. Click the row that holds the column names (Description, Barcode, Price…) or type its number.{detected ? ` Row ${detected} looks like it, so it is filled in.` : ""}</span>
      </div>
      <div className="header-step-controls">
        <label>{noHeader ? "Data starts on row" : "Column names are on row"} <input type="number" min={1} max={preview.length || undefined} value={row} onChange={(e) => setRow(e.target.value)} /></label>
        <label><input type="checkbox" checked={noHeader} onChange={(e) => setNoHeader(e.target.checked)} /> My file has no column-names row (use the letters A, B, C…)</label>
        <button type="button" className="primary-button" disabled={busy} onClick={() => onUse(n, noHeader)}>{busy ? "Reading…" : `Use row ${n} →`}</button>
        <button type="button" className="pc-small-btn" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
      <div className="offer-table-wrap">
        <table className="offer-table header-step-table">
          <thead><tr><th></th>{Array.from({ length: cols }, (_, i) => <th key={i}>{columnLetter(i)}</th>)}</tr></thead>
          <tbody>
            {preview.map((r, i) => (
              <tr key={i} className={i + 1 === n ? (noHeader ? "is-first-data" : "is-header") : i + 1 < n ? "is-above" : ""} onClick={() => setRow(String(i + 1))} title={`Row ${i + 1}: click to choose`}>
                <td>{i + 1}</td>
                {Array.from({ length: cols }, (_, j) => <td key={j}>{r[j] ?? ""}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="offer-hint">Rows above it are skipped. The dropdowns then show each column as “C - Description”.</p>
    </section>
  );
}

// Supplier offers: the file's rows with title, size, pack and price; anything missing is an input box (owner, 15 Dec 2026)
const OfferTable = React.memo(OfferTableView, (a, b) => a.source === b.source && a.mapping === b.mapping && a.open === b.open && a.disabled === b.disabled);
function OfferTableView({ source, mapping, open, disabled, onCell, onFillAll }: {
  source: ParsedSource; mapping: ColumnMapping; open: boolean; disabled?: boolean;
  onCell: (rowIndex: number, col: number, value: string) => void; onFillAll: (col: number, value: string) => void;
}) {
  const cols = OFFER_FIELDS.map(([f, label]) => {
    const col = mapping[f as OfferField] ?? null;
    const typed = col !== null && (source.headers[col] ?? "").endsWith(TYPED);
    return { f, label: f === "cost" ? `Price ${mapping.costIs === "unit" ? "per unit" : "per case"}` : label, col, typed };
  });
  const missing = offerMissing(source, mapping);
  const noSize = mapping.size === null ? 0 : source.rows.filter((r) => !(r[mapping.size!] ?? "").trim()).length;
  const photoCol = mapping.image;
  const [all, setAll] = useState<Record<string, string>>({});
  return (
    <details className="offer-table-box" open={open}>
      <summary>
        <strong>Offer table</strong> · {source.rows.length} row{source.rows.length === 1 ? "" : "s"}
        {missing ? <span className="offer-missing"> · {missing} row{missing === 1 ? "" : "s"} still need a title or unit cost</span> : <span className="offer-ok"> · every row has a title and a unit cost</span>}
        {noSize ? <span className="offer-missing"> · {noSize} without a size (type it if you know it; else the search goes by the title)</span> : null}
      </summary>
      {cols.some((c) => c.typed) ? (
        <p className="offer-hint">Your file has no {cols.filter((c) => c.typed).map((c) => c.label.toLowerCase()).join(", ")} column: type it on each row, or fill every empty box at once:{" "}
          {cols.filter((c) => c.typed).map((c) => (
            <span key={c.f} className="offer-fill">
              <input type="text" inputMode={c.f === "cost" || c.f === "pack" ? "decimal" : "text"} placeholder={c.label} value={all[c.f] ?? ""} disabled={disabled}
                onChange={(e) => setAll((a) => ({ ...a, [c.f]: e.target.value }))} />
              <button type="button" className="pc-small-btn" disabled={disabled || !(all[c.f] ?? "").trim()} onClick={() => onFillAll(c.col!, (all[c.f] ?? "").trim())}>Fill empty</button>
            </span>
          ))}
        </p>
      ) : null}
      <div className="offer-table-wrap">
        <table className="offer-table">
          <thead><tr><th>#</th>{photoCol !== null ? <th>Photo</th> : null}{cols.map((c) => <th key={c.f}>{c.label}{c.typed ? " (typed)" : ""}</th>)}</tr></thead>
          <tbody>
            {source.rows.slice(0, 1000).map((r, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                {photoCol !== null ? <td className="offer-photo">{/^https?:/.test(r[photoCol] ?? "") ? <PhotoBox src={r[photoCol]} alt="" size={44} /> : null}</td> : null}
                {cols.map((c) => {
                  const v = c.col === null ? "" : r[c.col] ?? "";
                  if (c.col !== null && !c.typed && v.trim()) return <td key={c.f}>{v}</td>;
                  return (
                    <td key={c.f}>
                      <input type="text" className={v.trim() ? "" : "offer-empty"} inputMode={c.f === "cost" || c.f === "pack" ? "decimal" : "text"}
                        aria-label={`${c.label}, row ${i + 1}`} placeholder={c.f === "cost" ? "£" : c.label} value={v} disabled={disabled || c.col === null}
                        onChange={(e) => c.col !== null && onCell(i, c.col, e.target.value)} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function ColumnSelect({
  field,
  label,
  required,
  source,
  value,
  onChange,
  noneLabel,
  ask,
}: {
  field: keyof ColumnMapping;
  label: string;
  required?: boolean;
  source: ParsedSource;
  value: number | null;
  onChange: (field: keyof ColumnMapping, value: number | null) => void;
  noneLabel?: string; // a required column that can be typed instead (Supplier offers)
  ask?: boolean; // the owner chooses: nothing is picked until then, and "not in my file" is a choice of its own
}) {
  const open = ask && (value === null || value === NOT_CHOSEN);
  return (
    <label className="amazon-column-field" htmlFor={`amazon-column-${field}`}>
      <span>{label}{required ? " *" : ""}</span>
      <select
        id={`amazon-column-${field}`}
        className={open ? "column-open" : undefined}
        value={open ? "" : value ?? ""}
        onChange={(event) => { if (ask && event.target.value === "") return; onChange(field, event.target.value === "" ? null : Number(event.target.value)); }}
      >
        {ask ? <><option value="">Choose a column…</option><option value={NOT_IN_FILE}>{noneLabel || "Not in my file"}</option></>
          : !required || noneLabel ? <option value="">{noneLabel || "Not provided"}</option> : null}
        {source.headers.map((header, index) => (/^Column [A-Z]+$/.test(header) && index !== value && !source.rows.some((r) => (r[index] ?? "").trim())) ? null : (
          <option key={`${field}-${index}`} value={index}>
            {/\((typed|from [^)]*|supplier website)\)$/.test(header) || header === "Section" ? `+ ${header}` : `${columnLetter(index)} - ${header || "(no name)"}`}
          </option>
        ))}
      </select>
    </label>
  );
}

// More columns of your file in product info (owner, 25 Dec 2026: "like supplier's code"): pick a column, name it, remove it
function InfoColumns({ source, info, onChange }: { source: ParsedSource; info: InfoColumn[]; onChange: (info: InfoColumn[]) => void }) {
  const rename = (col: number, v: string) => {
    const name = v.replace(/\s+/g, " ").trim().slice(0, 40) || infoName(source.headers[col] ?? "");
    if (info.some((x) => x.col === col && x.name !== name)) onChange(info.map((x) => (x.col === col ? { ...x, name } : x)));
    return name;
  };
  const free = source.headers.map((h, i) => [h, i] as const).filter(([h, i]) => !info.some((x) => x.col === i) && !h.endsWith(TYPED) && h !== "Photo (from file)"
    && source.rows.some((r) => (r[i] ?? "").trim())); // a column with nothing in it is not offered
  return (
    <div className="info-columns" role="group" aria-label="More columns in product info">
      <span className="info-columns-title" title="Shown on every product under EAN. Not used for matching, the search or the Google Sheet.">Also show in product info</span>
      {info.map((x) => (
        <span className="info-column" key={x.col}>
          <small>{columnLetter(x.col)} - {source.headers[x.col] || "(no name)"}</small>
          <input type="text" key={x.name} defaultValue={x.name} maxLength={40} aria-label={`Name shown for column ${source.headers[x.col]}`} title="The name shown on the card: change it if you like"
            onBlur={(e) => { e.currentTarget.value = rename(x.col, e.currentTarget.value); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
          <button type="button" title="Stop showing it" aria-label={`Stop showing ${x.name}`} onClick={() => onChange(info.filter((y) => y.col !== x.col))}>✕</button>
        </span>
      ))}
      {info.length < MAX_INFO ? (
        <select value="" aria-label="Add a column to product info" onChange={(e) => { if (e.target.value === "") return; const col = Number(e.target.value); onChange([...info, { col, name: infoName(source.headers[col] ?? "") }]); }}>
          <option value="">+ Add a column…</option>
          {free.map(([h, i]) => <option key={i} value={i}>{columnLetter(i)} - {h || "(no name)"}</option>)}
        </select>
      ) : <small className="side-muted">{MAX_INFO} is the most, to keep the cards compact.</small>}
    </div>
  );
}

type JumpHit = { pos: number; row: number; title: string; why: string; asin?: string };
// "Jump to product" box: type, Enter goes to the first, or pick from the list
function JumpBox({ find, onGo }: { find: (text: string) => JumpHit[]; onGo: (hit: JumpHit) => void }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const hits = open && text.trim() ? find(text) : [];
  const go = (h: JumpHit) => { setOpen(false); onGo(h); };
  return (
    <span className="jump-box" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}>
      <input type="search" value={text} placeholder="Jump to: number, EAN, title, ASIN, code" aria-label="Jump to a product by number, EAN, title, ASIN or supplier code"
        onChange={(e) => { setText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => { if (e.key === "Enter") { const h = find(text)[0]; if (h) go(h); else setOpen(true); } if (e.key === "Escape") setOpen(false); }} />
      {open && text.trim() ? (
        <span className="jump-list" role="listbox">
          {hits.map((h) => (
            <button type="button" role="option" aria-selected={false} key={`${h.pos}-${h.asin ?? h.why}`} onClick={() => go(h)}><b>{h.pos}</b> <span>{h.title}</span> <small>{h.why}</small></button>
          ))}
          {!hits.length ? <small className="jump-none">Nothing found in this file.</small> : null}
        </span>
      ) : null}
    </span>
  );
}

export function AmazonWorkbench({ buildVersion, mode = "amazon" }: { buildVersion: string; mode?: "amazon" | "offers" }) {
  const offers = mode === "offers"; // Supplier offers page (owner, 15 Dec 2026)
  const inputRef = useRef<HTMLInputElement>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const detailWaiters = useRef(new Map<string, (details: Record<string, ListingDetails>) => void>());
  const [source, setSource] = useState<ParsedSource | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const sourceState = source, mappingState = mapping;
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [hasRun, setHasRun] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [results, setResults] = useState<AmazonMatchRow[]>([]);
  // Saved uploads (owner, 9 Dec 2026): the file is kept so it can be opened again instead of uploaded again
  const [fileId, setFileId] = useState("");
  const [filesTick, setFilesTick] = useState(0);
  // How far the open saved file has been searched (shown in the Uploaded files list)
  useEffect(() => {
    if (!fileId || !results.length) return;
    const searched = results.filter(wasSearched).length;
    const t = window.setTimeout(() => reportProgress(fileId, searched, results.length), 4000);
    return () => window.clearTimeout(t);
  }, [fileId, results]);
  const imageTried = useRef(new Set<string>());
  const [imageTick, setImageTick] = useState(0);
  const [regalSheet, setRegalSheet] = useState<RegalSheet | null>(null);
  // Default: only products (and listings) that make a profit (owner, 3 Dec 2026); "All" shows everything.
  const [listingFilter, setListingFilter] = useState<ListingFilter>("profitable");
  // Sort the listings inside each product (owner, 8 Dec 2026): most profitable first, or best title match first.
  const [sortBy, setSortBy] = useState<ListingSort>("profit");
  useEffect(() => {
    let saved = "";
    try { saved = localStorage.getItem("finder.sortBy") || ""; } catch { /* ignore */ }
    // remembered choice, read once after the first render (localStorage is not available on the server)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved === "match") setSortBy("match");
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const segRun = useRef<{ offset: number; total: number; resolve: (state: string) => void } | null>(null);
  const [singleOpen, setSingleOpen] = useState(false);
  const [sheetCfg, setSheetCfgState] = useState<SheetCfg>(() => {
    const envUrl = process.env.NEXT_PUBLIC_SHEET_URL || "";
    try { return { url: envUrl, pin: "", ...JSON.parse(window.localStorage.getItem("finder.sheet") || "{}") }; } catch { return { url: envUrl, pin: "" }; }
  });
  function setSheetCfg(next: SheetCfg) {
    setSheetCfgState(next);
    try { window.localStorage.setItem("finder.sheet", JSON.stringify({ url: next.url, pin: next.pin })); } catch { /* per browser only */ }
  }
  useEffect(() => {
    fetch("/api/sheet").then((r) => r.json()).then((d) => setSheetCfgState((c) => ({ ...c, pinOnServer: Boolean(d?.pinOnServer) }))).catch(() => { /* PIN box stays */ });
  }, []);
  const [sideOpen, setSideOpen] = useState<boolean>(() => {
    try { return window.localStorage.getItem("finder.side") !== "closed"; } catch { return true; }
  });
  function toggleSide() {
    setSideOpen((open) => {
      try { window.localStorage.setItem("finder.side", open ? "closed" : "open"); } catch { /* per browser only */ }
      return !open;
    });
  }
  const [page, setPage] = useState(0); // page of products shown (PAGE_SIZE a page)
  // Order of the products (owner, 26 Dec 2026). The ranking is taken once - when it is chosen, when a file has finished
  // loading, or with "Sort again" - so no card moves away while you tick, type or check it.
  const [productOrder, setProductOrder] = useState<ProductOrder>(() => { try { const v = window.localStorage.getItem("finder.productOrder"); return v === "profitable" || v === "highest" || v === "month" ? v : "file"; } catch { return "file"; } });
  const [orderRank, setOrderRank] = useState<Map<number, number> | null>(null);
  const orderWanted = useRef(true);
  const orderPicked = useRef<ProductOrder | null>(null); // the order you picked last
  const [orderAsk, setOrderAsk] = useState(0);
  const [amazonRows, setAmazonRows] = useState<Set<number>>(new Set()); // products with a match that Amazon itself sells
  const amazonOnly = listingFilter === "amazon", bestOnly = listingFilter === "best";
  const [bestRows, setBestRows] = useState<number[]>([]); // products with a BEST listing, highest sales first
  const bestShown = useRef(false), bestSorted = useRef<number[]>([]);
  const salesVersion = useSalesVersion(), feeVersion = useFeeVersion();
  // Not on the supplier's website (owner, 28 + 30 Dec 2026: "simply skip it, don't show in list"): hidden and left out of all
  // background work, also when they were searched on Amazon before that rule. "Show them" in the side bar lists only these.
  const [hiddenRows, setHiddenRows] = useState<Set<number>>(new Set());
  const [showHidden, setShowHidden] = useState(false);
  const [siteKnown, setSiteKnown] = useState<Map<string, "found" | "missing">>(new Map()); // by EAN
  const [siteFailed, setSiteFailed] = useState<Set<string>>(new Set());
  const [siteRead, setSiteRead] = useState(false); // what the database knows is in
  const siteAsked = useRef<Set<string>>(new Set()), siteOld = useRef<Set<string>>(new Set()), siteTurn = useRef<number[]>([]);
  const siteKnownRef = useRef<Map<string, "found" | "missing">>(new Map()), siteFailedRef = useRef<Set<string>>(new Set()), gateEansRef = useRef<Map<number, string>>(new Map());
  const siteSure = useRef<Set<string>>(new Set()); // Regal itself said "0 product(s) found": their old Amazon results are removed
  const noteSite = (eans: string[], status: "found" | "missing", sure = false) => {
    if (!eans.length) return;
    eans.forEach((e) => { siteKnownRef.current.set(e, status); if (sure) siteSure.current.add(e); });
    setSiteKnown(new Map(siteKnownRef.current));
  };
  const siteUnknown = (r: AmazonMatchRow) => { const e = gateEansRef.current.get(r.rowNumber); return !!e && siteKnown.get(e) !== "found"; };
  const ordered = React.useMemo(() => {
    const listed = hiddenRows.size || showHidden ? results.filter((r) => hiddenRows.has(r.rowNumber) === showHidden) : results;
    if (showHidden) return listed;
    const all = orderRank ? listed.map((r, i) => [r, orderRank.get(r.rowNumber) ?? 1e6 + i] as const).sort((a, b) => a[1] - b[1]).map(([r]) => r) : listed;
    if (bestOnly) { const at = new Map(bestRows.map((x, i) => [x, i])); return all.filter((r) => at.has(r.rowNumber)).sort((a, b) => at.get(a.rowNumber)! - at.get(b.rowNumber)!); }
    return amazonOnly ? all.filter((r) => amazonRows.has(r.rowNumber)) : all;
  }, [results, orderRank, amazonOnly, amazonRows, bestOnly, bestRows, hiddenRows, showHidden]);
  const [savedKeys, setSavedKeys] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(window.localStorage.getItem("finder.saved") || "[]") as string[]); } catch { return new Set(); }
  });
  function unmarkSaved(keys: string[]) {
    const gone = new Set(keys);
    setSavedKeys((cur) => {
      const next = new Set([...cur].filter((k) => !gone.has(k)));
      try { window.localStorage.setItem("finder.saved", JSON.stringify([...next].slice(-20000))); } catch { /* per browser only */ }
      return next;
    });
  }
  // "Saved" from the sheet itself (owner, 25 Dec 2026): the same on every computer, and rows deleted in the sheet show
  // as not saved. An old sheet script without "keys" keeps the marks of this browser.
  const [sheetScriptOld, setSheetScriptOld] = useState(false);
  const [sheetUpdateReady, setSheetUpdateReady] = useState(false);
  useEffect(() => {
    let live = true;
    const pin = (() => { try { return JSON.parse(localStorage.getItem("finder.sheet") || "{}").pin || ""; } catch { return ""; } })();
    fetch("/api/sheet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "keys", rows: [], pin }) })
      .then((r) => r.json()).then((d) => {
        if (!live) return;
        if (d?.ok && Array.isArray(d.keys)) {
          setSheetUpdateReady(Number(d.version) >= 2);
          const next = new Set<string>(d.keys);
          setSavedKeys(next);
          try { window.localStorage.setItem("finder.saved", JSON.stringify([...next].slice(-20000))); } catch { /* ignore */ }
        } else if (/unknown action/i.test(String(d?.error))) setSheetScriptOld(true);
      }).catch(() => {});
    return () => { live = false; };
  }, []);
  // What is on the Shortlisted page already, for the marks next to the listings
  const [shortMarks, setShortMarks] = useState<Map<string, ShortlistMark>>(new Map());
  const loadShortMarks = React.useCallback(() => {
    void fetch("/api/shortlist?keys=1").then((r) => r.json()).then((d) => { if (d?.ok) setShortMarks(new Map((d.items as Array<ShortlistMark & { key: string }>).map((x) => [x.key, x]))); }).catch(() => {});
  }, []);
  useEffect(() => {
    loadShortMarks();
    const again = () => { if (document.visibilityState === "visible") loadShortMarks(); }; // back from the Shortlisted tab
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [loadShortMarks]);
  async function removeShort(id: number): Promise<string> {
    let pin = ""; try { pin = String(JSON.parse(localStorage.getItem("finder.sheet") || "{}").pin || ""); } catch { /* the server may have it */ }
    const d = await fetch("/api/shortlist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "remove", id, pin }) }).then((r) => r.json()).catch(() => ({ ok: false, error: "No connection. Try again." }));
    if (!d.ok) { loadShortMarks(); return d.error || "That did not work. Try again."; }
    if (d.offSheet) for (const [k, m] of shortMarks) if (m.id === id) unmarkSaved([k]);
    if (d.sheet) { window.setTimeout(loadShortMarks, 8000); return `Removed here, but the Google Sheet did not follow: ${d.sheet} Delete the row there by hand.`; }
    loadShortMarks();
    return "";
  }
  function markSaved(keys: string[]) {
    setSavedKeys((cur) => {
      const next = new Set([...cur, ...keys]);
      try { window.localStorage.setItem("finder.saved", JSON.stringify([...next].slice(-20000))); } catch { /* per browser only */ }
      return next;
    });
  }
  const gateStop = useRef(false);
  // Set when Start is sent; cleared by any answer from the extension. No answer in 60 s = the page and the extension
  // are not talking (extension reloaded or off, page not reloaded): say so instead of waiting on a blank page.
  const extAnswered = useRef(true);
  const [supplierGate, setSupplierGate] = useState(true);
  const [progress, setProgress] = useState<AmazonProgress>(initialProgress);
  // Product Finder Chrome extension (owner, 2 Dec 2026): the search runs in the user's own Chrome (UK, £).
  const [extVersion, setExtVersion] = useState("");
  const [extStatus, setExtStatus] = useState("");
  const [profitSettings, setProfitSettings] = useState<ProfitSettings>(DEFAULT_PROFIT_SETTINGS);
  const [regalCosts, setRegalCosts] = useState<RegalCosts>({});
  const extRun = useRef<{ byRow: Map<number, MappedProduct[]> } | null>(null);
  // "Already checked" register (Neon, /api/checked): products of the current run by row, to mark them once searched
  const checkRun = useRef<Map<number, MappedProduct>>(new Map());
  // Listings added by hand, by product key (Neon, /api/added-matches): put back in place on every load and search
  const addedRef = useRef<Map<string, AddedMatch[]>>(new Map());
  const addedFor = (rowNumber: number) => { const p = checkRun.current.get(rowNumber); return p ? addedRef.current.get(checkedKey(p)) : undefined; };
  const [skippedBefore, setSkippedBefore] = useState(0);
  const [extActivity, setExtActivity] = useState<{ row: number; text: string; waitUntil: number; step: number } | null>(null);
  const [lastNewsAt, setLastNewsAt] = useState(0); // last FINDER_PROGRESS from the extension
  const [stopAsked, setStopAsked] = useState(false); // Stop pressed; cleared when a search starts
  const stepOf = useRef({ row: 0, base: 0 }); // Amazon requests made before the current product started
  const runKind = useRef<"file" | "again">("file");
  const runId = useRef(0);
  // The top bar's real height (owner, 11 Dec 2026: the progress bar hid under it, which is at least 78 px tall and
  // grows when it wraps): the panel and the progress bar stick just below it.
  const topbarRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = topbarRef.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty("--finder-top", `${Math.ceil(el.getBoundingClientRect().height)}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const autoResume = useRef<() => void>(() => {});
  const startMatchingRef = useRef<(s?: ParsedSource, m?: ColumnMapping, o?: { skipChecked?: boolean; resume?: boolean }) => Promise<void>>(async () => {});
  const teamRun = useRef<{ file: string; positions: Map<number, number> }>({ file: "", positions: new Map() });
  const teamBump = useRef<(n: number) => void>(() => {}); // products another user finished count in this search's progress
  const [myBlock, setMyBlock] = useState<{ from: number; to: number; only: Set<number> } | null>(null);
  const [team, setTeam] = useState<Teammate[]>([]); // who searches this file now, also you
  const autoResumes = useRef(0); // per Start: a search that stops with an error carries on by itself up to 3 times
  const [extLog, setExtLog] = useState<Array<{ t: number; m: string }>>([]); // each search started; a late Stop timer of an earlier search leaves a new one alone
  const [checkedNote, setCheckedNote] = useState("");
  const pageStarted = useRef(false); // this page sent FINDER_START (progress from other runs is not ours)
  const [orphanRun, setOrphanRun] = useState<{ done: number; total: number; stopping: boolean } | null>(null);
  // Title words: English dictionary + the supplier list's products by brand (owner, 8 Dec 2026)
  const [titleTick, setTitleTick] = useState(0);
  const [sheetTitles, setSheetTitles] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void loadDictionary().then(() => { if (live) setTitleTick((t) => t + 1); });
    fetch("/regal_sheet.json").then((r) => r.json()).then((d: { fields: string[]; rows: Record<string, unknown[]> }) => {
      const i = d.fields.indexOf("Description");
      if (live && i >= 0) setSheetTitles(Object.values(d.rows).map((r) => String(r[i] ?? "")));
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  // saved results still coming in (Load file): the background readers (AI, brands, photos) wait until they are all in
  const [savedLoading, setSavedLoading] = useState<{ done: number; total: number } | null>(null);
  const bgLoading = savedLoading !== null;
  // kept as they were while saved results load in batches (each batch would rebuild these lists and redraw every card)
  const frozenKeys = useRef({ titles: "", brands: "" });
  const titlesKey = bgLoading ? frozenKeys.current.titles : (frozenKeys.current.titles = results.map((r) => r.title).join("\n"));
  const vIndex = React.useMemo(() => buildVariantIndex([...sheetTitles, ...titlesKey.split("\n")]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheetTitles, titlesKey, titleTick]);
  if (variantIndex !== vIndex) setVariantIndex(vIndex);
  const brandsKey = bgLoading ? frozenKeys.current.brands : (frozenKeys.current.brands = results.map((r) => r.brand || "").join("\n"));
  React.useMemo(() => setKnownBrands([...sheetTitles, ...titlesKey.split("\n")], brandsKey.split("\n")), [sheetTitles, titlesKey, brandsKey]);
  // Private label: who sells the profitable listings (product page, saved in Neon for 30 days)
  const [sellerNote, setSellerNote] = useState("");
  // AI title reader (owner, 14 Dec 2026): listings are read once by the AI (saved in Neon), in the background, also while
  // the search runs (it does not touch Amazon). ONLY the page of products being looked at (owner, 25 Dec 2026: opening the
  // Regal list queued 1,048 products and spent credits on products nobody was looking at). It waits 2 s on a page first, so
  // paging through costs nothing, and stops when the page is left or another file is loaded.
  const [aiNote, setAiNote] = useState("");
  const [aiOn, setAiOn] = useState<AiStatus | null>(null);
  const aiTried = useRef<Set<string>>(new Set());
  // Pause (owner, 31 Dec 2026): opening a list to look at it costs no AI. Kept per browser, like Keepa's
  const [aiPaused, setAiPaused] = useState(() => { try { return localStorage.getItem("finder.aiPaused") === "1"; } catch { return false; } });
  const aiPausedNow = useRef(aiPaused);
  const pauseAi = (v: boolean) => { aiPausedNow.current = v; setAiPaused(v); setAiNote(""); try { localStorage.setItem("finder.aiPaused", v ? "1" : "0"); } catch { /* this visit only */ } };
  const aiBusy = useRef(false);
  const aiPageKeys = useRef<Set<string>>(new Set()); // the products on the page now
  const [aiTick, setAiTick] = useState(0); // look again for products finished while the reader was busy
  useEffect(() => { void aiEnabled().then(setAiOn); }, []);
  useEffect(() => {
    const first = Math.min(page, Math.max(0, Math.ceil(ordered.length / PAGE_SIZE) - 1)) * PAGE_SIZE;
    const onPage = ordered.slice(first, first + PAGE_SIZE);
    aiPageKeys.current = new Set(onPage.map((r) => r.key));
    if (!aiOn?.enabled || aiPaused || aiBusy.current || bgLoading) return; // after the saved results are in (they come in batches)
    // Only listings the title reader is not sure about (owner, 15 Dec 2026): Other sizes with a close title too
    // Other sizes never go to the AI (owner, 18 Dec 2026: AI only when size and pack match): the title reader and the
    // product page decide them
    // With the Chrome extension, a listing's product page is read first (Number of items, About this item): it often settles
    // the count with no AI request (owner, 15 Dec 2026)
    const pageDone = (c: AmazonSearchCandidate) => !extVersion || !versionAtLeast(extVersion, "1.8.4") || !!c.sellerError
      || (!!c.sellerChecked && (c.pageBullets !== undefined || !versionAtLeast(extVersion, "1.8.8"))) || (sellerAttempts.current.get(c.asin) ?? 0) >= 3;
    const aiListings = (r: AmazonMatchRow) => [
      ...r.candidates.filter((c) => needsAi(r, c) && pageDone(c)).map((c) => ({ asin: c.asin, title: c.amazonTitle || c.title,
        page: [c.sizeFrom, c.countFrom, c.pageBullets ? `about this item: ${c.pageBullets.slice(0, 280)}` : ""].filter(Boolean).join("; ") })),
    ].filter((l) => l.asin).slice(0, 30);
    const triedKey = (r: AmazonMatchRow, l: Array<{ asin: string }>) => `${r.key}|${l.map((x) => x.asin).sort().join(",")}`;
    const todo = onPage.filter((r) => r.status !== "pending").map((r) => ({ r, listings: aiListings(r) }))
      .filter(({ r, listings }) => listings.length && !aiTried.current.has(triedKey(r, listings)));
    if (!todo.length) return;
    aiBusy.current = true;
    void (async () => {
      let failed = "", paused = false, model = "", left = false;
      try {
        await new Promise((ok) => window.setTimeout(ok, 2000)); // only passing by: nothing is read
        for (const [i, { r, listings }] of todo.entries()) {
          if (aiPausedNow.current || !aiPageKeys.current.has(r.key)) { left = true; break; } // page left or another file loaded
          const tried = triedKey(r, listings);
          aiTried.current.add(tried);
          setAiNote(`AI reading ${listings.length} listing${listings.length === 1 ? "" : "s"} whose pack count the title and product page don't make clear: product ${i + 1} of ${todo.length}`);
          const got = await readTitles({ title: r.title, size: r.size || "" }, listings);
          if (got.model) model = got.model;
          if (Object.keys(got.reads).length) setResults((cur) => cur.map((row) => (row.key === r.key ? withAiReads(row, got.reads) : row)));
          if (got.allDown) { aiTried.current.delete(tried); paused = true; failed = got.error; break; }
          if (got.error) failed = `AI title reader: ${got.error}`;
        }
      } finally {
        aiBusy.current = false;
        if (paused) {
          // Every model out of quota or without a key: the title rules only; try again in 15 minutes
          setAiNote(`AI paused - every model is out of quota or has no key, so the title rules work alone; listings whose pack count is unclear show "Pack unclear · Check now". Trying again in 15 minutes. (${failed})`);
          window.setTimeout(() => { void aiEnabled().then(setAiOn); setAiTick((t) => t + 1); }, 15 * 60_000);
        } else {
          setAiNote(failed || (model ? `AI title reader: last read by ${model}` : ""));
          void aiEnabled().then(setAiOn); // today's usage
          if (!failed || left) setAiTick((t) => t + 1);
        }
      }
    })();
  }, [results, ordered, page, aiOn, aiPaused, aiTick, extVersion, bgLoading]);
  const sellerTried = useRef<Set<string>>(new Set());
  const sellerAttempts = useRef<Map<string, number>>(new Map());
  const needSize = useRef<Set<string>>(new Set()); // ASINs read for their product-page size (Other sizes)
  // Brand check panel: page brands that are not the supplier's brand, for the owner to decide (saved in Neon, shared)
  const [brandReviews, setBrandReviews] = useState<Array<{ pageBrand: string; supplierBrand: string; verdict: string; decidedAt?: number }>>([]);
  useEffect(() => {
    fetch("/api/brand-reviews").then((r) => r.json()).then((j) => { if (j && Array.isArray(j.reviews)) setBrandReviews(j.reviews); }).catch(() => {});
  }, []);
  setBrandVerdicts(brandReviews);
  // £3+ profits checked by the owner (Neon, shared)
  const [priceMarks, setPriceMarks] = useState<string[]>([]);
  useEffect(() => {
    fetch("/api/price-checks").then((r) => r.json()).then((j) => { if (j && Array.isArray(j.marked)) setPriceMarks(j.marked); }).catch(() => {});
  }, []);
  setPriceOk(priceMarks);
  const [weights, setWeights] = useState<Map<string, SavedWeight>>(new Map());
  setSavedWeights(weights);
  const [packMarks, setPackMarks] = useState<Map<string, SavedOverride>>(new Map());
  const overrideTimers = useRef(new Map<string, number>());
  useEffect(() => {
    fetch("/api/listing-overrides").then((r) => r.json()).then((j) => {
      if (j && Array.isArray(j.items)) setPackMarks(new Map(j.items.map((i: { ean: string; asin: string; units?: number; price?: number; moved?: Moved; sizeText?: string; preset?: string; feePct?: number }) => [`${i.ean}|${i.asin}`, { units: i.units, price: i.price, moved: i.moved, sizeText: i.sizeText, preset: i.preset, feePct: i.feePct }])));
    }).catch(() => {});
  }, []);
  setSavedOverrides(packMarks);
  function markPrice(result: AmazonMatchRow, asin: string, ok: boolean) {
    const key = `${eanDigits(result.ean)}|${asin}`;
    setPriceMarks((cur) => (ok ? [...new Set([...cur, key])] : cur.filter((k) => k !== key)));
    fetch("/api/price-checks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ean: result.ean, asin, ok }) }).catch(() => {});
  }
  function reviewBrand(pageBrand: string, supplierBrand: string, verdict: "allow" | "block" | "clear") {
    setBrandReviews((cur) => [...cur.filter((r) => !(r.pageBrand.toLowerCase() === pageBrand.toLowerCase() && r.supplierBrand.toLowerCase() === supplierBrand.toLowerCase())),
      ...(verdict === "clear" ? [] : [{ pageBrand, supplierBrand, verdict, decidedAt: Date.now() }])]);
    fetch("/api/brand-reviews", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pageBrand, supplierBrand, verdict }) }).catch(() => {});
  }
  const sellerBusy = useRef(false);
  const runningRef = useRef(false);

  useEffect(() => {
    queueMicrotask(() => {
      try {
        const saved = JSON.parse(window.localStorage.getItem("finder.profit") || "{}");
        setProfitSettings({ ...DEFAULT_PROFIT_SETTINGS, ...saved });
      } catch {}
      if (document.documentElement.dataset.finderExtension) setExtVersion(document.documentElement.dataset.finderExtension);
    });
    fetch("/regal_costs.json").then((r) => r.json()).then((d) => setRegalCosts(d.costs || {})).catch(() => {});
    fetch("/regal_sheet.json").then((r) => r.json()).then((d) => setRegalSheet(d)).catch(() => {});
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const m = event.data as { source?: string; type?: string; [k: string]: unknown };
      if (!m || m.source !== "finder-ext") return;
      if (m.type === "FINDER_READY") setExtVersion(String(m.version || "1"));
      // Extension log (1.7.0+): copied to /api/ext-log so a stuck search can be traced (owner, 11 Dec 2026)
      if (m.type === "FINDER_LOG" && Array.isArray(m.lines)) {
        const lines = m.lines as Array<{ t: number; m: string }>;
        setExtLog((cur) => [...cur, ...lines.filter((l) => !cur.some((c) => c.t === l.t && c.m === l.m))].slice(-300));
        if (lines.length) {
          const last = Math.max(...lines.map((l) => l.t));
          try { window.localStorage.setItem("finder.logSince", String(last)); } catch { /* per browser */ }
          fetch("/api/ext-log", { method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ browserId: browserId(), version: String(m.version || ""), lines }) }).catch(() => {});
        }
      }
      if (m.type === "FINDER_DETAILS") {
        const done = detailWaiters.current.get(String(m.requestId));
        if (done) { detailWaiters.current.delete(String(m.requestId)); done((m.details as Record<string, ListingDetails>) || {}); }
      }
      if (m.type === "FINDER_ERROR") {
        const why = String(m.error || "error");
        setErrorMessage(/press Start again/.test(why) ? `The Chrome extension could not search: ${why}` : `The Chrome extension could not search: ${why}. Check that amazon.co.uk opens in Chrome, then press Start again.`);
        setIsRunning(false);
        setResults((current) => current.map((row) => (row.status === "pending" ? { ...row, status: "error", message: `Not searched: the Chrome extension could not search (${why.slice(0, 140)}). Use Search again.` } : row)));
      }
      if (m.type === "FINDER_RESULTS" && Array.isArray(m.results)) {
        const rows = agentResultsToRows(m.results);
        // record every product the search finished (found or not) with its result, so a later upload shows it
        // without searching Amazon again
        const finished = (m.results as Array<{ row?: number; status?: string }>).flatMap((r) => {
          const p = checkRun.current.get(Number(r.row));
          return p && (r.status === "found" || r.status === "not-found")
            ? [{ ean: p.ean, title: p.title, size: p.size, pack: p.pack, brand: p.brand, status: r.status, result: r }] : [];
        });
        const at = teamRun.current, ends = (m.results as Array<{ row?: number; status?: string }>).filter((r) => r.status === "found" || r.status === "not-found").map((r) => at.positions.get(Number(r.row)) ?? 0).filter(Boolean);
        if (finished.length) void markChecked(finished).then((err) => {
          if (err) setCheckedNote(`Could not record searched products: ${err}`);
          else if (at.file && ends.length) void tellDone(at.file, browserId(), ends); // saved: the other users can see it
        });
        setResults((current) => {
          // duplicate supplier rows share one search: copy the result to every row with the same product key
          const byKey = new Map<string, AmazonMatchRow>();
          for (const r of rows) { const src = current.find((row) => row.rowNumber === r.rowNumber); if (src) byKey.set(src.key, r); }
          return current.map((row) => {
            let r = byKey.get(row.key);
            if (r) r = applyAdded(r, addedFor(row.rowNumber));
            const added = r ? row.candidates.filter((c) => c.addedByYou && !r!.candidates.some((x) => x.asin === c.asin)) : [];
            if (r && added.length) r = { ...r, candidates: [...r.candidates, ...added], otherSizes: (r.otherSizes ?? []).filter((o) => !added.some((c) => c.asin === o.asin)) };
            return r ? { ...r, rowNumber: row.rowNumber, key: row.key, cost: row.cost, costIsUnit: row.costIsUnit, weightKg: row.weightKg, supplierSite: row.supplierSite, supplierImageFrom: row.supplierImageFrom, supplierPage: row.supplierPage, regalImageUrl: row.regalImageUrl || r.regalImageUrl, selectedCandidateKeys: row.selectedCandidateKeys, overrides: row.overrides } : row;
          });
        });
      }
      // While the extension is still starting (opening / reloading its Amazon tab, up to 45 s) its answer to the page's
      // "are you there" ping is "idle" or the last run's "done": not about this search (owner, 16 Dec 2026: Pantene
      // offer "Not searched: the search stopped" / "the Chrome extension had no search running" right after Start)
      if (m.type === "FINDER_PROGRESS" && m.statusOnly && pageStarted.current && !extAnswered.current) return;
      if (m.type === "FINDER_PROGRESS" || m.type === "FINDER_RESULTS" || m.type === "FINDER_ERROR") extAnswered.current = true;
      if (m.type === "FINDER_ERROR" && segRun.current) { const seg = segRun.current; segRun.current = null; seg.resolve("error"); }
      if (m.type === "FINDER_PROGRESS") {
        const state = String(m.state || "");
        // answer to the page's "are you there" (every 20 s): the real progress comes from the extension's polling
        if (m.statusOnly && (state === "running" || state === "stopping")) return;
        // A search this page did not start (still running in the extension from before a reload): never turns the
        // Start button into Stop; shown as a note with its own Stop link (owner, 10 Dec 2026).
        if (!pageStarted.current) {
          setOrphanRun(state === "running" || state === "stopping" ? { done: Number(m.done || 0), total: Number(m.total || 0), stopping: state === "stopping" } : null);
          return;
        }
        setLastNewsAt(Date.now());
        if (state !== "running" && state !== "stopping") lastEnd.current = state;
        if (state !== "running" && state !== "stopping" && !segRun.current) pageStarted.current = false;
        const seg = segRun.current;
        const total = seg?.total ?? Number(m.total || 0), done = Math.min(Number(m.done || 0) + (seg?.offset ?? 0), total || Infinity);
        setProgress((cur) => ({ completed: done, total, activeProducts: m.current ? [{ key: "ext", title: String(m.current), stage: "search" }]
          : state === "stopping" ? cur.activeProducts : [] }));
        const row = Number(m.currentRow || 0), requests = Number(m.requests || 0);
        if (row && row !== stepOf.current.row) stepOf.current = { row, base: requests };
        setExtActivity((cur) => state === "running" || state === "stopping"
          ? { row: row || cur?.row || 0, text: state === "stopping" ? "Stopping after the Amazon page that is loading…" : String(m.activity || cur?.text || ""),
              waitUntil: Number(m.waitUntil || 0), step: row ? Math.max(1, requests - stepOf.current.base) : cur?.step ?? 0 }
          : null);
        if (seg && state !== "running" && state !== "stopping") {
          segRun.current = null;
          seg.resolve(state);
          if (state === "done") return; // the page carries on with the next products
        }
        const where = m.deliver ? ` · deliver to ${String(m.deliver)}` : "";
        if (state === "running") { setIsRunning(true); setExtStatus(`Searching in your Chrome${where}`); }
        else if (state === "stopping") { setIsRunning(true); setExtStatus("Stopping: finishing the Amazon page that is loading…"); }
        else if (state === "done") { setIsRunning(false); setExtStatus(`Finished: ${done} products searched${where}.`); }
        else if (state === "stopped") { setIsRunning(false); setExtStatus(`Stopped: ${done} product(s) searched; the rest were not searched. Press Start search to run again.`); }
        else if (state === "idle") { setIsRunning(false); setExtStatus("Stopped: the Chrome extension had no search running."); }
        if (state !== "running" && state !== "stopping") setResults((current) => current.map((row) => (row.status === "pending" ? { ...row, status: state === "blocked" ? "blocked" : "error", message: "Not searched: the search stopped." } : row)));
        if (state === "blocked") { void release(browserId()); setMyBlock(null); setIsRunning(false); setExtStatus(""); setErrorMessage(`Amazon showed a check page, so the search stopped after ${done} products. ${String(m.error || "")} Open amazon.co.uk in Chrome, then press Start again.`); }
        else if (state === "error") {
          setIsRunning(false);
          setErrorMessage(`The search stopped: ${String(m.error || "unknown error")}`);
          if (runKind.current === "file") window.setTimeout(() => autoResume.current(), 100);
        }
      }
    };
    window.addEventListener("message", onMessage);
    window.postMessage({ source: "finder-page", type: "FINDER_PING" }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  function updateProfitSettings(patch: Partial<ProfitSettings>) {
    setProfitSettings((current) => {
      const next = { ...current, ...patch };
      try { window.localStorage.setItem("finder.profit", JSON.stringify(next)); } catch {}
      return next;
    });
  }
  const [retryingVisualRow, setRetryingVisualRow] = useState<number | null>(null);
  const [expandedCandidates, setExpandedCandidates] = useState<Set<string>>(new Set());
  const [expandedCandidateRows, setExpandedCandidateRows] = useState<Set<string>>(new Set());

  async function handleFile(file: File) {
    setErrorMessage("");
    setResults([]);
    setHasRun(false);
    setSource(null);
    setMapping(null);
    setUploadedFile(null);
    setIsParsing(true);
    try {
      // Supplier files often have a logo, dates or notes above the column names (owner, 15 Dec 2026): show the top of the
      // sheet and ask which row has them, with the row found by itself already filled in
      const parsed = await parseSpreadsheet(file, { images: offers });
      setHeaderAsk({ file, parsed, row: parsed.headerRowNumber ?? 1, noHeader: parsed.headerRowNumber === null });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "This file could not be read.");
    } finally {
      setIsParsing(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }
  const [headerAsk, setHeaderAsk] = useState<{ file: File; parsed: ParsedSource; row: number; noHeader: boolean } | null>(null);
  async function applyHeaderRow(row: number, noHeader: boolean) {
    if (!headerAsk) return;
    const { file } = headerAsk;
    setErrorMessage("");
    setIsParsing(true);
    try {
      const same = !noHeader && row === headerAsk.parsed.headerRowNumber;
      const parsed0 = same ? headerAsk.parsed : await parseSpreadsheet(file, { images: offers, headerRow: row, noHeader });
      const parsed = { ...parsed0, preview: undefined };
      setHeaderAsk(null);
      if (offers) {
        // offers: always searched fresh; the file (with what you type) is saved when the search starts. Photos in the
        // sheet are stored first so the rows carry a short link to each
        const photoUrls = parsed.images ? await storeOfferPhotos(parsed.images) : {};
        const [src, map] = await offerColumns(parsed, photoUrls);
        setSource(src); setMapping(map); setUploadedFile(file); setFileId("");
        // products searched before show their saved result at once and are not searched again (owner, 18 Dec 2026:
        // "same rule as Amazon matching"; it also saves AI credits)
        const info = saveFileInfo("offers", src).then((r) => { setFileId(r.id); setFilesTick((t) => t + 1); return r.lastSavedPos; });
        if (toChoose(map).length) void info.then((pos) => setReviewedPos(pos)); // shown as soon as the columns are chosen
        else void showSaved(src, map, info);
        return;
      }
      const map = await amazonColumns(parsed);
      setSource(parsed);
      setMapping(map);
      setUploadedFile(file);
      const info = saveFileInfo("amazon", parsed).then((r) => { setFileId(r.id); setFilesTick((t) => t + 1); return r.lastSavedPos; });
      void showSaved(parsed, map, info);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "This file could not be read.");
    } finally {
      setIsParsing(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  // Which columns a file starts with (owner, 25 Dec 2026): the ones you chose last time for a file with these column names;
  // else, on Supplier offers, only the Regal layout is picked by the app and every other file is left for you to choose
  const [columnsFrom, setColumnsFrom] = useState<"" | "remembered" | "regal">("");
  async function offerColumns(parsed: ParsedSource, photoUrls: Record<number, string> = {}): Promise<[ParsedSource, ColumnMapping]> {
    const [src, guess] = readOfferFile(parsed, photoUrls);
    const known = await loadChoice("offers", src);
    const regal = isRegalLayout(src.headers);
    setSupplierSite(siteTyped.current ? supplierSite : known?.site ?? (regal ? REGAL_SEARCH : ""));
    siteTyped.current = false;
    setSupplierName(nameTyped.current ? supplierName : known?.supplier || (regal ? "Regal Wholesale" : ""));
    nameTyped.current = false;
    photoCount.current = { found: 0, missing: 0, login: "" }; setPhotoNote(""); // the count is of this file
    if (known) {
      let s = src, m: ColumnMapping = { ...guess, ...fromChoice(src, known) } as ColumnMapping;
      m.ean ??= NOT_CHOSEN;
      m.weight ??= guess.weight; // choices saved before the weight was read from the file (26 Dec 2026)
      for (const [f] of OFFER_FIELDS) { // "typed" columns are the app's own: added again when this copy of the file has none
        const was = known.fields[f];
        if (m[f] === null && was && was !== "none" && was.h.endsWith(TYPED)) [s, m] = typeColumn(s, m, f);
      }
      setColumnsFrom("remembered");
      return [s, m];
    }
    if (regal) { setColumnsFrom("regal"); return prepareOffer(src, guess); }
    setColumnsFrom("");
    const photo = guess.image !== null && src.headers[guess.image] === "Photo (from file)" ? guess.image : null; // photos inside the sheet
    return [src, { ean: NOT_CHOSEN, title: null, brand: null, variant: null, size: null, pack: null, image: photo, cost: null, weight: null, costIs: undefined }];
  }
  async function amazonColumns(parsed: ParsedSource): Promise<ColumnMapping> {
    const auto = initialMapping(parsed), known = await loadChoice("amazon", parsed);
    if (!known) return auto;
    const m = fromChoice(parsed, known);
    return { ...auto, ...m, ean: m.ean ?? auto.ean } as ColumnMapping;
  }
  // One click for the clear ones; the price is always left to you
  function fillAllButPrice() {
    if (!source || !mapping) return;
    const [src, g] = readOfferFile(source);
    applyMapping(src, { ...mapping, title: mapping.title ?? g.title, size: mapping.size ?? g.size, pack: mapping.pack ?? g.pack, brand: mapping.brand ?? g.brand, weight: mapping.weight ?? g.weight,
      ean: mapping.ean === NOT_CHOSEN ? g.ean ?? NOT_CHOSEN : mapping.ean });
  }

  async function openSavedFile(f: SavedFile) {
    setErrorMessage("");
    setResults([]);
    setHasRun(false);
    setIsParsing(true);
    try {
      const info = await loadFileInfo(f.id);
      if (!info) { setErrorMessage("That file could not be opened."); return; }
      if (offers) {
        const [src, map] = await offerColumns(info.source);
        setSource(src); setMapping(map); setUploadedFile(null); setFileId(f.id);
        if (toChoose(map).length) { loadToken.current++; setSavedLoading(null); setSavedNote(""); setReviewedPos(info.lastSavedPos); }
        else void showSaved(src, map, Promise.resolve(info.lastSavedPos));
        return;
      }
      const parsed = info.source, map = await amazonColumns(parsed);
      setSource(parsed);
      setMapping(map);
      setUploadedFile(null);
      setFileId(f.id);
      void showSaved(parsed, map, Promise.resolve(info.lastSavedPos));
    } finally { setIsParsing(false); }
  }

  // Pick up where you left off (owner, 10 Dec 2026): as soon as a file is loaded, products searched before are shown
  // from their saved results (no need to press Start), Start carries on from the first one not searched, and the page
  // jumps to the furthest product you saved to the Google Sheet.
  const [resumeAt, setResumeAt] = useState<{ searched: number; total: number; next: number } | null>(null);
  // What is really left (owner, 1 Jan 2027: "what is this? what's the meaning?"): products that are not on the supplier's website are never
  // searched, so they are no place to carry on from and not counted as left
  const resume = React.useMemo(() => {
    if (!resumeAt) return null;
    let left = 0, next = 0, skipped = 0;
    results.forEach((r, i) => { if (wasSearched(r) && !hiddenRows.has(r.rowNumber)) return; if (hiddenRows.has(r.rowNumber)) { skipped++; return; } left++; if (!next) next = i + 1; });
    return { left, next, skipped, done: results.length - left - skipped };
  }, [resumeAt, results, hiddenRows]);
  const [reviewedPos, setReviewedPos] = useState(0);
  const [savedNote, setSavedNote] = useState("");
  const loadToken = useRef(0);
  function savedRowFor(p: MappedProduct, hit: { result: unknown; checkedAt: number }): AmazonMatchRow | null {
    try {
      const [r] = agentResultsToRows([hit.result]);
      return r ? { ...r, rowNumber: p.rowNumber, key: p.key, cost: p.cost, costIsUnit: p.costIsUnit, weightKg: p.weightKg,
        // the photo saved with a product without a real barcode may be another product's: looked up again
        regalImageUrl: p.regalImageUrl || (realEan(p.ean) ? r.regalImageUrl : ""), savedAt: hit.checkedAt } : null;
    } catch { return null; } // an unreadable saved result: search the product again
  }
  async function showSaved(src: ParsedSource, map: ColumnMapping, lastSaved: Promise<number>) {
    const token = ++loadToken.current;
    setResumeAt(null);
    setReviewedPos(0);
    const fileAll = productsOfFile(mappedProducts(src, map));
    if (!fileAll.length) return;
    photoFound.current.forEach((k) => photoTried.current.delete(k)); // the cards start again without them
    photoFound.current.clear();
    brandsAsked.current.clear(); // the listings come without their brands
    orderWanted.current = true;
    setOrderRank(null);
    // Fast Load file (owner, 24 Dec 2026: "faster file loading that never slows down the PC"): first only WHICH products
    // were searched and when (tiny), so the page shows at once; then the saved results themselves, the page you land on
    // first, the rest in the background 100 at a time. Only one page of cards is ever drawn.
    const keys = [...new Set(fileAll.map(checkedKey))];
    setSavedLoading({ done: 0, total: keys.length });
    setSavedNote("");
    const [sum, pos, added] = await Promise.all([lookupSummary(keys), lastSaved, lookupAdded(fileAll)]);
    if (token !== loadToken.current) return; // another file was loaded meanwhile
    addedRef.current = added;
    setReviewedPos(pos);
    if (!sum.found.size) {
      setSavedLoading(null);
      setSavedNote(sum.note ? `Could not load saved results (${sum.note}).` : "This file has not been searched yet: check the columns, then press Start search.");
      return;
    }
    const rows: AmazonMatchRow[] = fileAll.map((p) => {
      const at = sum.found.get(checkedKey(p));
      return at ? { ...emptyRow(p, "pending", "Loading the saved result…"), regalImageUrl: p.regalImageUrl, savedAt: at, savedLoading: true }
        : { ...emptyRow(p, "error", "Not searched yet."), regalImageUrl: p.regalImageUrl };
    });
    checkRun.current = new Map(fileAll.map((p) => [p.rowNumber, p]));
    setResults(rows);
    setHasRun(true);
    const searched = rows.filter(wasSearched).length;
    const next = rows.findIndex((r) => !wasSearched(r));
    setResumeAt({ searched, total: rows.length, next: next < 0 ? 0 : next + 1 });
    // Where you left off (owner, 14 Dec 2026): the product of the last save to the sheet, else the one searched most recently
    const target = pos > 0 ? pos : lastSearchedOf(rows, (_r, i) => i + 1);
    if (target > 1 && productOrder === "file") jumpTo(target); // another order starts at its top
    // load order: the page you land on, then outwards from it
    const home = Math.floor(Math.max(0, target - 1) / PAGE_SIZE) * PAGE_SIZE;
    const order = rows.map((r, i) => [r, i] as const).filter(([r]) => r.savedLoading)
      .sort(([, a], [, b]) => {
        const pa = a >= home && a < home + PAGE_SIZE ? -1 : Math.abs(a - home), pb = b >= home && b < home + PAGE_SIZE ? -1 : Math.abs(b - home);
        return pa - pb || a - b;
      });
    const byRow = new Map(fileAll.map((p) => [p.rowNumber, p]));
    const todoKeys = [...new Set(order.map(([r]) => checkedKey(byRow.get(r.rowNumber)!)))];
    let done = 0;
    setSavedLoading({ done: 0, total: todoKeys.length });
    const homeKeys = new Set(order.filter(([, i]) => i >= home && i < home + PAGE_SIZE).map(([r]) => checkedKey(byRow.get(r.rowNumber)!)));
    for (let i = 0; i < todoKeys.length;) {
      const size = i === 0 && homeKeys.size ? homeKeys.size : 200; // the page you are on first (small: quick), then 200 at a time
      const chunk = todoKeys.slice(i, i + size);
      i += size;
      const look = await lookupChecked(chunk, sum.found);
      if (token !== loadToken.current) return;
      setResults((cur) => cur.map((row) => {
        if (!row.savedLoading) return row;
        const p = byRow.get(row.rowNumber);
        const hit = p && look.found.get(checkedKey(p));
        if (!p || !hit) return row;
        const r = savedRowFor(p, hit);
        return r ? applyAdded(r, added.get(checkedKey(p))) : { ...row, savedLoading: false, status: "error", message: "Not searched yet." };
      }));
      done += chunk.length;
      setSavedLoading({ done, total: todoKeys.length });
      await new Promise((r) => window.setTimeout(r, 60)); // let the page breathe between batches
    }
    if (token !== loadToken.current) return;
    // anything the register no longer had: searched again later
    setResults((cur) => cur.map((row) => (row.savedLoading ? { ...row, savedLoading: false, status: "error", message: "Not searched yet." } : row)));
    setSavedLoading(null);
  }
  // A long file takes a moment to draw: try for up to 10 s until the product's card is there (owner, 14 Dec 2026: the
  // page never jumped because the card did not exist yet)
  function jumpTo(position: number, flash = false) {
    const started = Date.now();
    const target = fileProducts[position - 1]?.rowNumber;
    if (target !== undefined && hiddenRows.has(target) !== showHidden) setShowHidden(!showHidden); // one that is not on the supplier's website, or back
    if ((amazonOnly || bestOnly) && !posIndex.current.has(position)) { bestShown.current = false; setListingFilter("all"); } // not in the short list
    window.setTimeout(() => setPage(Math.floor((posIndex.current.get(position) ?? position - 1) / PAGE_SIZE)), 50);
    const go = () => {
      const el = document.getElementById(`product-${position}`);
      if (el) { el.scrollIntoView({ behavior: "smooth", block: "start" }); if (flash) { el.classList.add("pc-found"); window.setTimeout(() => el.classList.remove("pc-found"), 2500); } }
      else if (Date.now() - started < 10000) window.setTimeout(go, 250);
    };
    window.setTimeout(go, 100);
  }

  // Supplier offers: product photos from the supplier's website for rows with none in the file (owner, 15 Dec 2026: usually
  // there without a login; if the site needs one, skip and say so)
  // Kept with each supplier's column choice (owner, 25 Dec 2026: another supplier must not get Regal's links): the Regal
  // layout starts with Regal's own search, any other new file starts empty.
  const [supplierSite, setSupplierSite] = useState("");
  const siteTyped = useRef(false); // typed before a file was chosen: it is for the file chosen next
  const supplierSearch = searchTemplate(supplierSite);
  function keepSupplierSite(value: string) { // on paste, Enter or leaving the box: never while it is half typed
    const site = value.trim();
    if (site === supplierSite) return;
    setSupplierSite(site);
    photoCount.current = { found: 0, missing: 0, login: "" }; setPhotoNote("");
    if (!source) siteTyped.current = true;
    else if (mapping && !toChoose(mapping).length) saveChoice("offers", source, mapping, site, supplierName);
  }
  // Whose file it is (owner, 31 Dec 2026: "there'll be more supplier files so how we'll know which supplier"): kept like the link
  const [supplierName, setSupplierName] = useState("");
  const nameTyped = useRef(false);
  function keepSupplierName(value: string) {
    const name = value.replace(/\s+/g, " ").trim().slice(0, 80);
    if (name === supplierName) return;
    setSupplierName(name);
    if (!source) nameTyped.current = true;
    else if (mapping && !toChoose(mapping).length) saveChoice("offers", source, mapping, supplierSite.trim(), name);
  }
  const supplierCodeCol = source ? codeColumn(source.headers, mapping?.info, isRegalLayout(source.headers)) : -1;
  const supplierCodeOf = (rowNumber: number) => (supplierCodeCol >= 0 ? (source?.rows[rowNumber - 1]?.[supplierCodeCol] ?? "").trim() : "");
  const [photoNote, setPhotoNote] = useState("");
  // In the background, while the Amazon search runs (owner, 17 Dec 2026: 1,663 rows took too long when every photo was
  // fetched before the search): 4 at a time, from the top of the file. The search never waits for a photo; a photo
  // found shows on its card. Photos found are kept on the server, so a restart gets them at once; "not found" is
  // skipped and not kept.
  const photoTried = useRef<Set<string>>(new Set());
  const photoFound = useRef<Set<string>>(new Set()); // looked up again when the file is loaded again (kept on the server: quick)
  // One product's photo from the supplier's website (EAN, product code, title); a photo found shows on its card
  async function lookupPhoto(r: AmazonMatchRow): Promise<"found" | "missing" | "login" | "error"> {
    const site = supplierSite.trim(), host = siteHost(site);
    if (!host || !source) return "error";
    const code = supplierCodeOf(r.rowNumber); // the most exact on the supplier's own website; then the barcode, then the title
    const show = (image: string, page: string) => { photoFound.current.add(`${site}|${r.key}`); setResults((cur) => cur.map((row) => (row.key === r.key ? { ...row, regalImageUrl: image, supplierImageFrom: `supplier website (${host})`, supplierPage: page || undefined } : row))); };
    // Regal names its photos after the product number: the exact photo, without searching
    if (host === "regalsales.co.uk" && /^\d+$/.test(code)) {
      const url = `https://regalsales.co.uk/product/image/mediumsmall/${code}_0.jpeg`;
      if (await imageLoads(url)) { show(url, searchLink(REGAL_SEARCH, code)); return "found"; }
    }
    // Regal: by the EAN only, a title could bring another product's photo (owner, 28 Dec 2026)
    const tries = (host === "regalsales.co.uk" && realEan(r.ean) ? [realEan(r.ean)] : [realEan(r.ean), cleanSupplierText(r.title || "")]).filter(Boolean);
    try {
      const j = await fetch(`/api/supplier-photo?site=${encodeURIComponent(site)}${code ? `&code=${encodeURIComponent(code)}` : ""}${tries.map((q) => `&q=${encodeURIComponent(q)}`).join("")}`,
        { signal: AbortSignal.timeout(90_000) }).then((x) => x.json());
      if (j?.login) { photoCount.current.login = host; return "login"; }
      if (j?.ok && j.image) {
        show(j.image, String(j.page || ""));
        return "found";
      }
      return "missing";
    } catch { return "error"; }
  }
  // Weights (owner, 26 Dec 2026): typed by you, or read on the supplier's website when the file has none; kept in Neon
  const keepWeight = (key: string, w: SavedWeight | null) => {
    setWeights((cur) => { const m = new Map(cur); if (w) m.set(key, w); else m.delete(key); return m; });
    void saveWeight(key, w).then((j) => { if (!j?.ok) setCheckedNote(`Could not keep the weight: ${j?.error || "database error"}`); });
  };
  function typeWeight(r: AmazonMatchRow, kg: number | null) {
    keepWeight(weightKey(r), kg ? { kg, source: "you" } : null);
  }
  const weightsAsked = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (bgLoading || !results.length) return;
    const keys = [...new Set(results.map(weightKey))].filter((k) => !weightsAsked.current.has(k));
    if (!keys.length) return;
    keys.forEach((k) => weightsAsked.current.add(k));
    void loadWeights(keys).then((m) => { if (m.size) setWeights((cur) => new Map([...m, ...cur])); });
  }, [results, bgLoading]);
  // "Get photo now" on a card (owner, 17 Dec 2026): that product first, whatever the background is doing; its weight too
  async function photoNow(r: AmazonMatchRow): Promise<string> {
    if (!supplierSite.trim()) return "Paste the supplier's product search link in the panel first.";
    photoTried.current.add(`${supplierSite.trim()}|${r.key}`);
    const photo = r.regalImageUrl ? "found" : await lookupPhoto(r);
    return photo === "login" ? "The supplier's website needs a login to show products." : photo === "error" ? "The supplier's website did not answer: try again."
      : photo === "missing" ? "No photo there for this EAN." : "";
  }
  const photoBusy = useRef(false);
  const photoCount = useRef({ found: 0, missing: 0, login: "" });
  const [photoTick, setPhotoTick] = useState(0);
  useEffect(() => {
    const site = supplierSite.trim();
    if (!offers || !site || photoBusy.current || !source || !mapping || !results.length || bgLoading) return;
    const host = siteHost(site);
    if (!host) return;
    if (photoCount.current.login === host) return;
    const need = (r: AmazonMatchRow) => !r.regalImageUrl || /^internet/i.test(r.supplierImageFrom || "");
    // the page you view first, then the file from the top
    const first = page * PAGE_SIZE, wanted = (r: AmazonMatchRow) => need(r) && (r.ean || r.title) && !photoTried.current.has(`${site}|${r.key}`);
    const here = ordered.slice(first, first + PAGE_SIZE).filter(wanted), todo = here.length ? here : results.filter((r) => wanted(r) && !hiddenRows.has(r.rowNumber)).slice(0, 12);
    if (!todo.length) return;
    photoBusy.current = true;
    const one = async (r: AmazonMatchRow) => {
      photoTried.current.add(`${site}|${r.key}`);
      const got = await lookupPhoto(r);
      if (got === "found") photoCount.current.found++;
      else if (got === "missing" || got === "error") photoCount.current.missing++;
    };
    // 4 lookups at a time, each starting as soon as one ends (a slow one no longer holds up the other three)
    void (async () => {
      let next = 0;
      const worker = async () => { while (next < todo.length && photoCount.current.login !== host) await one(todo[next++]); };
      await Promise.all([worker(), worker(), worker(), worker()]);
    })().finally(() => {
      photoBusy.current = false;
      const c = photoCount.current, left = results.filter((r) => need(r) && !photoTried.current.has(`${site}|${r.key}`)).length;
      setPhotoNote(c.login === host ? `No photos from ${host}: the website needs a login to show products. The search carries on without them.`
        : `Photos from ${host}: ${c.found} found${c.missing ? `, ${c.missing} not on the site (skipped)` : ""}${left > todo.length ? `, ${left - todo.length} to go` : ""}.`);
      if (c.login !== host) setPhotoTick((t) => t + 1);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, offers, supplierSite, photoTick, bgLoading]);

  // Supplier offers: a value typed in the offer table (one box per row; "all rows" fills the empty ones)
  function setOfferCell(rowIndex: number, col: number, value: string) {
    setSource((cur) => cur ? { ...cur, rows: cur.rows.map((r, i) => (i === rowIndex ? r.map((c, j) => (j === col ? value : c)) : r)) } : cur);
  }
  function fillOfferColumn(col: number, value: string) {
    setSource((cur) => cur ? { ...cur, rows: cur.rows.map((r) => (r[col]?.trim() ? r : r.map((c, j) => (j === col ? value : c)))) } : cur);
  }

  function clearFile() {
    setHeaderAsk(null);
    controllerRef.current?.abort();
    setIsRunning(false);
    setSource(null);
    setMapping(null);
    setUploadedFile(null);
    setFileId("");
    setResumeAt(null);
    setReviewedPos(0);
    loadToken.current++;
    setSavedLoading(null);
    setResults([]);
    setHasRun(false);
    setErrorMessage("");
    setProgress(initialProgress);
    setRetryingVisualRow(null);
  }

  function updateMapping(field: keyof ColumnMapping, value: number | null) {
    if (!mapping || !source) return;
    if (field === "ean" && value === null) return;
    // "Not in my file" on a required column: a typed column (one box per row). The price type follows the column's name
    // only when the name says it; else you choose it.
    if (offers && value === NOT_IN_FILE && field !== "ean" && field !== "weight") { applyMapping(...typeColumn(source, mapping, field as OfferField)); return; }
    applyMapping(source, { ...mapping, [field]: value, ...(offers && field === "cost" ? { costIs: costBasis(source.headers[value ?? -1]) } : {}) });
  }
  // Extra columns in product info: only what the cards show changes, so results are neither reloaded nor searched again
  function setInfoColumns(info: InfoColumn[]) {
    if (!mapping || !source) return;
    const map = { ...mapping, info };
    setMapping(map);
    if (!offers || !toChoose(map).length) saveChoice(offers ? "offers" : "amazon", source, map, offers ? supplierSite.trim() : undefined, offers ? supplierName : undefined); // else kept with the choice once it is complete
  }
  function applyMapping(src: ParsedSource, map: ColumnMapping) {
    setSource(src); setMapping(map);
    const ready = !offers || !toChoose(map).length;
    if (ready) saveChoice(offers ? "offers" : "amazon", src, map, offers ? supplierSite.trim() : undefined, offers ? supplierName : undefined); // remembered for the next file with these column names
    setColumnsFrom("");
    setResumeAt(null);
    setResults([]);
    setHasRun(false);
    setErrorMessage("");
    // the saved results for the new columns are shown straight away, no Start needed (owner, 25 Dec 2026: the loading box
    // never ended after a column was changed, because the reload was cancelled and never started again)
    setSavedLoading(null);
    if (ready && !isRunning) void showSaved(src, map, Promise.resolve(reviewedPos));
    else loadToken.current++;
  }

  // Owner, 1 Dec 2026: searching from the server (Render, Frankfurt) times out and shows non-UK results, so the
  // search runs in the owner's own browser through Claude (agent/README.md). Set NEXT_PUBLIC_SERVER_SEARCH=1 to
  // bring the server search back.
  const serverSearch = process.env.NEXT_PUBLIC_SERVER_SEARCH === "1";

  // "Search again" on one product (owner, 5 Dec 2026): fresh Amazon results for it; the saved result is replaced.
  // While the file is being searched (owner, 9 Dec 2026): stop it, search this product first, then offer to resume.
  // Pressed again while waiting (owner, 10 Dec 2026: "clicking again and again but no response"): every product
  // pressed is queued, shown as "Queued" on its card, and all are searched together once the running search stops.
  const [againQueue, setAgainQueue] = useState<number[]>([]);
  const autoRetried = useRef<Set<number>>(new Set()); // rows searched once more by themselves after a run
  const [canResume, setCanResume] = useState(false);

  const makeRoom = useRef<{ done: number } | null>(null); // the file search pauses once more products than this are done
  const carryOn = useRef(false); // the file search was paused for "Search again": it carries on afterwards
  const lastEnd = useRef(""); // how the last search of the extension ended
  useEffect(() => {
    if (!makeRoom.current || !isRunning || stopAsked || runKind.current !== "file") return;
    if (progress.completed <= makeRoom.current.done && progress.activeProducts.length) return; // still on that product
    makeRoom.current = null;
    carryOn.current = true;
    stopSearch();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [againQueue, isRunning, stopAsked, progress]);
  function stopByHand() { void release(browserId()); setMyBlock(null); makeRoom.current = null; carryOn.current = false; setAgainQueue([]); setCanResume(runKind.current === "again" || canResume); stopSearch(); }
  function searchAgain(rowNumber: number) {
    if (serverSearch) return;
    if (isRunning) {
      setAgainQueue((q) => (q.includes(rowNumber) ? q : [...q, rowNumber]));
      // A file search makes room: it finishes the product it is on (stopping half way would search that one twice), then this
      // one is searched, then the file carries on by itself (owner, 28 Dec 2026). Another "Search again" just finishes first.
      if (runKind.current === "file" && !stopAsked && !makeRoom.current) makeRoom.current = { done: progress.completed };
      return;
    }
    runAgain([rowNumber]);
  }

  function runAgain(rowNumbers: number[]) {
    if (!extVersion) { setAgainQueue([]); setErrorMessage("Install the Product Finder Chrome extension to search, then reload this page."); return; }
    const items = rowNumbers.flatMap((n) => {
      const p = checkRun.current.get(n), row = results.find((r) => r.rowNumber === n);
      return p && row ? [{ p, row }] : [];
    });
    if (!items.length) { setAgainQueue([]); return; }
    setAgainQueue([]);
    const keys = new Set(items.map((i) => i.row.key));
    setErrorMessage("");
    setResults((cur) => cur.map((r) => (keys.has(r.key) ? { ...r, status: "pending", message: "Searching again…", savedAt: undefined } : r)));
    setIsRunning(true);
    runKind.current = "again";
    runId.current++;
    setStopAsked(false);
    gateStop.current = false;
    segRun.current = null;
    setProgress({ completed: 0, total: items.length, activeProducts: [{ key: "again", title: items[0].p.title || items[0].p.ean, stage: "search" }] });
    setExtStatus(items.length > 1 ? `Searching ${items.length} products again in your Chrome…` : "Searching again in your Chrome…");
    extAnswered.current = false;
    window.setTimeout(() => {
      if (extAnswered.current) return;
      extAnswered.current = true;
      setIsRunning(false);
      setErrorMessage("The Chrome extension did not answer. Reload this page (Ctrl+F5) and try again.");
      setResults((cur) => cur.map((r) => (r.status === "pending" ? { ...r, status: "error", message: "Not searched: the Chrome extension did not answer." } : r)));
    }, 60000);
    pageStarted.current = true;
    window.postMessage({
      source: "finder-page", type: "FINDER_START",
      products: items.map(({ p, row }) => ({ row: p.rowNumber, title: p.title, size: p.size, pack: p.pack, ean: p.ean, image: p.regalImageUrl || row.regalImageUrl, brand: p.brand, cost: p.cost ?? "" })),
    }, window.location.origin);
  }

  useEffect(() => {
    if (isRunning) return;
    makeRoom.current = null;
    if (!againQueue.length) {
      if (!carryOn.current || runKind.current !== "again") return;
      carryOn.current = false;
      if (lastEnd.current !== "done") { queueMicrotask(() => setCanResume(true)); return; } // a check page or an error: you decide
      setExtStatus("Carrying on with the file…");
      const id = runId.current;
      window.setTimeout(() => { if (runId.current === id && !runningRef.current) void startMatchingRef.current(undefined, undefined, { resume: true }); }, 300);
      return;
    }
    runAgain(againQueue);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRunning, againQueue]);

  // Stop (owner, 10 Dec 2026): the button says "Stopping…" at once. The extension stops before its next Amazon
  // request (a few seconds); if it has not said so after 15 s the page asks it, and after 45 s the page stops on
  // its own side so it is never stuck on "Stopping".
  function stopSearch() {
    controllerRef.current?.abort();
    gateStop.current = true;
    if (serverSearch) return;
    setStopAsked(true);
    const id = runId.current;
    window.postMessage({ source: "finder-page", type: "FINDER_STOP" }, window.location.origin);
    window.setTimeout(() => { if (runningRef.current && runId.current === id) window.postMessage({ source: "finder-page", type: "FINDER_STATUS" }, window.location.origin); }, 15000);
    window.setTimeout(() => {
      if (!runningRef.current || runId.current !== id) return;
      const seg = segRun.current;
      segRun.current = null;
      pageStarted.current = false;
      setIsRunning(false);
      setExtActivity(null);
      setExtStatus("Stopped on this page: the Chrome extension did not confirm the stop. If its Amazon tab is still loading pages, reload the extension in chrome://extensions.");
      setResults((cur) => cur.map((row) => (row.status === "pending" ? { ...row, status: "error", message: "Not searched: the search stopped." } : row)));
      seg?.resolve("stopped");
    }, 45000);
  }

  // While a search runs (owner, 11 Dec 2026): ask the extension every 20 s whether it is there (this also wakes its
  // worker and restarts its polling if Chrome stopped it), and copy its log every minute.
  const askLog = () => {
    let since = 0;
    try { since = Number(window.localStorage.getItem("finder.logSince")) || 0; } catch { /* per browser */ }
    window.postMessage({ source: "finder-page", type: "FINDER_LOG", since }, window.location.origin);
  };
  useEffect(() => {
    if (!isRunning || serverSearch || !versionAtLeast(extVersion, "1.7.0")) return;
    const ping = window.setInterval(() => window.postMessage({ source: "finder-page", type: "FINDER_STATUS" }, window.location.origin), 20000);
    const logT = window.setInterval(askLog, 60000);
    return () => { window.clearInterval(ping); window.clearInterval(logT); askLog(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRunning, extVersion]);
  // A file search that stopped with an error (not a check page, not Stop) carries on by itself after 30 s, 3 times
  useEffect(() => {
    startMatchingRef.current = startMatching;
    autoResume.current = () => {
      if (autoResumes.current >= 3 || !sourceState) { setCanResume(true); return; }
      autoResumes.current++;
      setCanResume(true);
      setExtStatus(`The search stopped with an error: carrying on by itself in 30 s (${autoResumes.current} of 3). Press Resume to carry on now.`);
      const id = runId.current;
      window.setTimeout(() => {
        if (runId.current !== id || runningRef.current) return; // you started or resumed it yourself
        setCanResume(false);
        void startMatchingRef.current(undefined, undefined, { resume: true });
      }, 30000);
    };
  });

  // One typed product: made into a one-row file, so it gets the same search, table, profit and sheet saving.
  function runSingleItem(item0: SingleItem) {
    // No EAN typed (owner, 14 Dec 2026: the sheet row then had no EAN, no Regal columns and no duplicate check): the
    // product is looked up in the Regal list by its description (and size), and the missing details are filled in
    const item = { ...item0 };
    if (!item.ean.trim()) {
      const hit = regalByTitle(regalSheet, item.title, item.size);
      if (hit) {
        const f = (name: string) => String(hit.row[regalSheet!.fields.indexOf(name)] ?? "");
        item.ean = hit.ean;
        item.size ||= f("Size"); item.pack ||= f("Pack"); item.cost ||= f("Sterling Price");
        setSingleNote(`EAN ${hit.ean} taken from the Regal list (${f("Description")}${f("Size") ? `, ${f("Size")}` : ""}).`);
      } else setSingleNote("No EAN, and this title is not in the Regal list: the sheet row will have no EAN, so it can't be checked for duplicates. Type the EAN to fix that.");
    } else setSingleNote("");
    const headers = ["Image URL", "Title", "EAN", "Pack", "Size", "Brand", "Sterling Price"];
    const one: ParsedSource = { fileName: "single product", fileKind: "csv", headers, rows: [[item.imageUrl, item.title, item.ean, item.pack, item.size, item.brand, item.cost]], eanColumnIndex: 2, headerRowNumber: 1 };
    const map: ColumnMapping = { ...initialMapping(one), costIs: "pack" };
    setUploadedFile(null);
    setSource(one);
    setMapping(map);
    void startMatching(one, map, { skipChecked: false }); // a typed product is always searched
  }

  const [singleNote, setSingleNote] = useState("");

  // Search options (owner, 10 Dec 2026): start at product N, search again products searched before, refresh old results.
  const [optStartRow, setOptStartRow] = useState("");
  const [optEndRow, setOptEndRow] = useState(""); // end at product N (owner, 23 Dec 2026: search a set number of products only)
  const [optForce, setOptForce] = useState(false);
  const [optRefresh, setOptRefresh] = useState(false);
  const [optRefreshDays, setOptRefreshDays] = useState("7");
  const runStartedAt = useRef(0);

  async function startMatching(srcArg?: ParsedSource, mapArg?: ColumnMapping, opts: { skipChecked?: boolean; resume?: boolean } = {}) {
    if (!serverSearch) {
      const source = srcArg ?? sourceState, mapping = mapArg ?? mappingState;
      if (!source || !mapping || isRunning) return;
      loadToken.current++; setSavedLoading(null); // a saved-results preview still loading must not replace this search
      if (!extVersion) {
        setErrorMessage("Install the Product Finder Chrome extension to search (it runs in your own Chrome with your UK address and £ prices), then reload this page.");
        return;
      }
      if (offers) {
        const open = srcArg ? [] : toChoose(mapping);
        if (open.length) { setErrorMessage(`Choose the column for: ${open.join(", ")}.`); return; }
        const missing = offerMissing(source, mapping);
        if (missing) { setErrorMessage(`Type the missing title or unit cost on ${missing} row${missing === 1 ? "" : "s"} of the offer table first.`); return; }
      }
      // the file's id says that two users have the same file; the server gives the same file the same id
      const fileInfo = !offers && fileId ? Promise.resolve(fileId) : saveFileInfo(offers ? "offers" : "amazon", source).then((r) => { if (r.id) { setFileId(r.id); if (offers) setFilesTick((t) => t + 1); } return r.id; }).catch(() => "");
      const startAt = opts.skipChecked === false ? 1 : Math.max(1, parseInt(optStartRow, 10) || 1); // a typed single product ignores it
      const endAt = opts.skipChecked === false ? 0 : parseInt(optEndRow, 10) || 0;
      const fileAll = productsOfFile(mappedProducts(source, mapping)).slice(startAt - 1, endAt >= startAt ? endAt : undefined);
      if (!opts.resume) { runStartedAt.current = Date.now(); autoRetried.current.clear(); setPage(0); }
      // "Search again products searched before": saved results count only if made in this run (so Resume carries on)
      const freshSince = optForce ? runStartedAt.current : optRefresh ? Date.now() - Math.max(0, parseFloat(optRefreshDays) || 0) * 86400000 : 0;
      let all = fileAll;
      const saved = new Map<number, AmazonMatchRow>(); // row -> result saved from an earlier search
      setSkippedBefore(0);
      setCheckedNote("");
      // Products searched in an earlier run with the same EAN, title, size, pack and brand are not searched again: their
      // saved result is shown instead (owner, 5 Dec 2026), so a dropped connection or a Stop never loses a product.
      if (opts.skipChecked !== false && fileAll.length) {
        setExtStatus("Checking which products were searched before…");
        // Results already on the page (Load file) are used as they are, so Start doesn't fetch them all again (24 Dec 2026)
        const onPage = new Map<number, AmazonMatchRow>();
        for (const r of results) {
          const q = checkRun.current.get(r.rowNumber);
          if (q && !r.savedLoading && wasSearched(r)) onPage.set(r.rowNumber, r);
        }
        const fromPage = (p: MappedProduct) => {
          const r = onPage.get(p.rowNumber), q = checkRun.current.get(p.rowNumber);
          return r && q && checkedKey(q) === checkedKey(p) && !(freshSince && (r.savedAt ?? Date.now()) < freshSince) ? r : undefined;
        };
        const need = [...new Set(fileAll.filter((p) => !fromPage(p)).map(checkedKey))];
        const [look, added] = await Promise.all([lookupChecked(need), lookupAdded(fileAll)]);
        addedRef.current = added;
        if (look.note) setCheckedNote(`Could not check earlier searches (${look.note}), so every product is searched.`);
        for (const p of fileAll) {
          const mine = fromPage(p);
          if (mine) { saved.set(p.rowNumber, mine); continue; }
          const hit = look.found.get(checkedKey(p));
          if (!hit || (freshSince && hit.checkedAt < freshSince)) continue;
          const r = savedRowFor(p, hit);
          if (r) saved.set(p.rowNumber, applyAdded(r, added.get(checkedKey(p))));
        }
        all = fileAll.filter((p) => !saved.has(p.rowNumber));
        setSkippedBefore(uniqueProducts(fileAll).length - uniqueProducts(all).length);
      }
      checkRun.current = new Map(fileAll.map((p) => [p.rowNumber, p]));
      const fileRows = fileAll.map((product) => saved.get(product.rowNumber)
        ?? { ...emptyRow(product, "pending", "Waiting in the search queue."), regalImageUrl: product.regalImageUrl });
      if (fileAll.length && !all.length) {
        setErrorMessage("");
        setResults(fileRows);
        setHasRun(true);
        setExtStatus(`All ${saved.size} products in this file were searched before: their saved results are shown, nothing new to search on Amazon.`);
        return;
      }
      const queue = uniqueProducts(all);
      if (!queue.length) { setErrorMessage("No EANs or product names were found in the mapped columns."); return; }
      if (queue.length > MAX_PRODUCTS_PER_RUN) { setErrorMessage(`This run has ${queue.length} unique products; please use files of ${MAX_PRODUCTS_PER_RUN} or fewer.`); return; }
      setErrorMessage("");
      setResults(fileRows);
      setHasRun(true);
      setIsRunning(true);
      runKind.current = "file";
      if (!opts.resume) autoResumes.current = 0;
      setResumeAt(null);
      runId.current++;
      setStopAsked(false);
      setLastNewsAt(0);
      gateStop.current = false;
      // Regal check only for a product with no photo, right before that product is searched (owner, 3 Dec 2026 15:58:
      // no checking up front). Products with a photo go to the extension in one run; the run pauses only at a product
      // with no photo, checks regalsales.co.uk for it, then carries on (or skips it if Regal does not list it).
      const total = queue.length;
      let offset = 0, searched = 0;
      // Shared search (owner, 30 Dec 2026): this browser takes the next free page of 50, and again when it is done, so several users
      // search one file together and nothing twice. Alone it is the same as before, page after page.
      const positions = new Map(productsOfFile(mappedProducts(source, mapping)).map((p, i) => [p.rowNumber, i + 1]));
      const shared = opts.skipChecked !== false, left = new Map(queue.map((p) => [positions.get(p.rowNumber) ?? 0, p]));
      const team = { file: shared ? await fileInfo : "", positions };
      teamRun.current = team;
      let firstBlock = !opts.resume, byOthers = 0;
      teamBump.current = (n) => { offset += n; byOthers += n; if (segRun.current) segRun.current.offset += n; if (makeRoom.current) makeRoom.current.done += n; setProgress((cur) => ({ ...cur, completed: Math.min(total, cur.completed + n) })); };
      const mine = runId.current, over = () => gateStop.current || runId.current !== mine;
      const nextBlock = async (): Promise<typeof queue> => {
        if (!left.size || over()) return [];
        const got = team.file ? await takeNext(team.file, browserId(), [...left].map(([pos, p]) => [pos, checkedKey(p)]), freshSince) : null;
        if (over()) { if (got?.take.length && !carryOn.current) void release(browserId()); return []; } // stopped meanwhile: the others can have them
        if (!got) { const rest = [...left.values()]; left.clear(); setMyBlock(null); return rest; } // no database or no answer: search it all here
        const block = got.take.flatMap((pos) => { const p = left.get(pos); left.delete(pos); return p ? [p] : []; });
        if (block.length) {
          const from = got.take[0], to = got.take[got.take.length - 1];
          setMyBlock({ from, to, only: new Set(got.take) });
          if (firstBlock && productOrder === "file") setPage(Math.floor((posIndex.current.get(from) ?? from - 1) / PAGE_SIZE)); // your page; later ones do not move the screen
          firstBlock = false;
        }
        return block;
      };
      const runBatch = (batch: typeof queue) => new Promise<string>((resolve) => {
        segRun.current = { offset, total, resolve };
        setExtStatus(`${offset ? "searching in your Chrome…" : "starting the search in your Chrome…"}`);
        extAnswered.current = false;
        window.setTimeout(() => {
          if (extAnswered.current || segRun.current?.resolve !== resolve) return;
          extAnswered.current = true;
          segRun.current = null;
          setIsRunning(false);
          setErrorMessage("The Chrome extension did not answer. Reload this page (Ctrl+F5) and press Start search again. If it still does not answer: in chrome://extensions check that Product Finder (1.8.0) is switched on, press its Reload button, then reload this page.");
          setResults((cur) => cur.map((row) => (row.status === "pending" ? { ...row, status: "error", message: "Not searched: the Chrome extension did not answer." } : row)));
          resolve("error");
        }, 60000); // the extension answers once its Amazon tab has loaded (it gives up itself after 45 s)
        pageStarted.current = true;
        window.postMessage({
          source: "finder-page", type: "FINDER_START",
          products: batch.map((p) => ({ row: p.rowNumber, title: p.title, size: p.size, pack: p.pack, ean: p.ean, image: p.regalImageUrl, brand: p.brand, cost: p.cost ?? "" })),
        }, window.location.origin);
      });
      const stopHere = () => {
        setIsRunning(false);
        setExtStatus(`Stopped: ${searched} product(s) searched; the rest were not searched. Press Start search to run again.`);
        setResults((cur) => cur.map((row) => (row.status === "pending" ? { ...row, status: "error", message: "Not searched: the search stopped." } : row)));
      };
      setProgress({ completed: 0, total, activeProducts: [] });
      // Regal's products (owner, 28 Dec 2026): the EAN is looked up on regalsales.co.uk first. Listed: its photo is used and the
      // product is searched. Not listed (discontinued): not searched. Regal wants 10 s between lookups and a search takes about
      // 30 s, so the lookups run ahead of the search instead of holding it up. An answer is kept, so it is asked once.
      const gated = (p: MappedProduct) => supplierGate && !!realEan(p.ean) && (offers ? siteHost(supplierSite) === "regalsales.co.uk" : !p.regalImageUrl);
      const ready: typeof queue = [];
      let checking = true, wake = () => {};
      const news = () => new Promise<void>((r) => { wake = r; window.setTimeout(r, 1000); });
      const known = new Map<string, LookupResult>();
      let inBatch = false, looking = false;
      const asks = [...new Set(queue.filter(gated).map((p) => realEan(p.ean)))];
      if (asks.length) try {
        const j = await fetch("/api/lookup/cached", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "get", eans: asks }) }).then((r) => r.json());
        for (const r of (j?.results ?? []) as LookupResult[]) known.set(r.ean, r);
      } catch { /* asked one by one */ }
      void (async () => {
        for (let block = await nextBlock(); block.length && !over(); block = await nextBlock()) {
        for (const p of block) {
          if (over()) break;
          if (!gated(p)) { ready.push(p); wake(); continue; }
          const had = known.get(realEan(p.ean));
          const site = had ? { status: had.status === "matched" ? "found" as const : "missing" as const, imageUrl: had.imageUrl, note: had.title } : (looking = true, await checkSupplierSite(realEan(p.ean), over));
          looking = false;
          if (over()) break;
          if (site.status !== "failed") noteSite([realEan(p.ean)], site.status, "sure" in site && !!site.sure);
          const url = regalSearchUrl(realEan(p.ean));
          if (site.status === "missing") {
            offset += 1;
            if (segRun.current) segRun.current.offset += 1;
            if (team.file) void tellDone(team.file, browserId(), [], [positions.get(p.rowNumber) ?? 0]);
            setResults((cur) => cur.map((row) => (row.key !== p.key ? row : { ...row, status: "not-found", message: NOT_LISTED, supplierSite: { status: "missing", url, note: site.note } })));
            continue;
          }
          // Regal's website not answering is not "not listed": the product is searched all the same
          if (site.status === "found" && site.imageUrl) {
            p.regalImageUrl = site.imageUrl;
            setResults((cur) => cur.map((row) => (row.key !== p.key ? row : { ...row, regalImageUrl: site.imageUrl, supplierImageFrom: "supplier website (regalsales.co.uk)", supplierPage: url, supplierSite: { status: "found", url, note: site.note } })));
          }
          ready.push(p); wake();
        }
        while (!over() && (ready.length || inBatch)) await new Promise((r) => window.setTimeout(r, 300)); // this page first, then the next
        }
        checking = false; wake();
      })();
      while (checking || ready.length) {
        if (gateStop.current) { stopHere(); return; }
        if (!ready.length) {
          setExtStatus(looking ? "Checking the next EAN on regalsales.co.uk (Regal asks for 10 seconds between lookups, shared by all users)…" : "Taking the next products…");
          await news();
          continue;
        }
        const batch = ready.splice(0, checking && !team.file ? 40 : EXTENSION_BATCH);
        inBatch = true;
        if (await runBatch(batch) !== "done") return; // stopped, blocked or error: the message handler already said so
        inBatch = false;
        offset += batch.length; searched += batch.length;
      }
      setIsRunning(false);
      setMyBlock(null);
      const skipped = Math.max(0, total - searched - byOthers - left.size), open = left.size - byOthers;
      setProgress({ completed: total, total, activeProducts: [] });
      setExtStatus(`Finished: ${searched} product(s) searched here${byOthers || left.size ? `, ${Math.max(byOthers, left.size)} by other users` : ""}${skipped ? `, ${skipped} skipped (not on regalsales.co.uk)` : ""}.${open > 0 ? " What the others are still searching shows here by itself." : ""}`);
      // Products the extension had to skip (the Amazon tab stopped answering on them) are searched once more by
      // themselves at the end (owner, 16 Dec 2026: "after searching why it says not searched?")
      window.setTimeout(() => setResults((cur) => {
        const retry = cur.filter((r) => r.status === "error" && /^Not searched/i.test(r.message || "") && !autoRetried.current.has(r.rowNumber)).map((r) => r.rowNumber);
        if (retry.length) {
          retry.forEach((n) => autoRetried.current.add(n));
          window.setTimeout(() => {
            setExtStatus(`Finished. ${retry.length} product${retry.length === 1 ? "" : "s"} the Amazon tab got stuck on: searching ${retry.length === 1 ? "it" : "them"} once more…`);
            setAgainQueue((q) => [...new Set([...q, ...retry])]);
          }, 0);
        }
        return cur;
      }), 1500);
      return;
    }
    if (!source || !mapping || isRunning) return;
    setErrorMessage("");
    const products = mappedProducts(source, mapping);
    const queue = uniqueProducts(products);
    if (!queue.length) {
      setErrorMessage("No EANs or product names were found in the mapped columns.");
      return;
    }
    if (queue.length > MAX_PRODUCTS_PER_RUN) {
      setErrorMessage(`This run has ${queue.length} unique products. Select a file with ${MAX_PRODUCTS_PER_RUN} or fewer unique products to keep Amazon requests paced.`);
      return;
    }

    const initialRows = products.map((product) =>
      emptyRow(product, product.ean || product.title ? "pending" : "not-found", product.ean || product.title ? "Waiting in the search queue." : "No EAN or product name in this row."),
    );
    const resultsByKey = new Map<string, AmazonMatchRow>();
    const controller = new AbortController();
    controllerRef.current = controller;
    setResults(initialRows);
    setHasRun(true);
    setIsRunning(true);
    setProgress({ completed: 0, total: queue.length, activeProducts: [] });

    try {
      const searchQueue = queue.map((product) => ({
        ...product,
        category: fallbackCategory(product.title),
      }));

      let nextIndex = 0;
      let stopAfterBlock = false;

      async function runWorker() {
        while (!controller.signal.aborted && !stopAfterBlock) {
          const index = nextIndex++;
          if (index >= searchQueue.length) return;

          const product = searchQueue[index];
          let completedProduct = false;
          setProgress((current) => ({
            ...current,
            activeProducts: [
              ...current.activeProducts,
              { key: product.key, title: product.title || product.ean, stage: product.regalImageUrl ? "label" : product.brand ? "search" : "brand" },
            ],
          }));

          try {
            const labelResult = await readImageLabelText(product, controller.signal);
            if (controller.signal.aborted) return;
            const matchProduct = { ...product, imageTerms: labelResult.imageTerms };
            setProgress((current) => ({
              ...current,
              activeProducts: current.activeProducts.map((activeProduct) =>
                activeProduct.key === product.key ? { ...activeProduct, stage: product.brand ? "search" : "brand" } : activeProduct,
              ),
            }));

            const response = await fetch("/api/amazon/match", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ean: product.ean,
                title: product.title,
                brand: product.brand,
                variant: product.variant,
                size: product.size,
                pack: product.pack,
                category: product.category,
                image_terms: matchProduct.imageTerms,
                regal_image_url: product.regalImageUrl,
              }),
              signal: controller.signal,
            });
            const payload = await response.json().catch(() => null);
            if (controller.signal.aborted) return;
            if (!response.ok || !payload || typeof payload !== "object" || !("status" in payload)) {
              throw new Error(getApiErrorMessage(payload, "The Amazon matcher did not return product results.", response.status));
            }

            const matchPayload = payload as AmazonMatchResponse;
            const discoveredBrand = typeof matchPayload.discoveredBrand === "string" ? matchPayload.discoveredBrand.trim() : "";
            const resolvedBrand = product.brand || discoveredBrand;
            const resolvedProduct = { ...matchProduct, brand: resolvedBrand };
            setProgress((current) => ({
              ...current,
              activeProducts: current.activeProducts.map((activeProduct) =>
                activeProduct.key === product.key ? { ...activeProduct, stage: "visual" } : activeProduct,
              ),
            }));
            const verifiedMatch = await verifyAmazonCandidates(resolvedProduct, matchPayload, controller.signal);
            if (controller.signal.aborted) return;
            const rowResult: AmazonMatchRow = {
              ...resolvedProduct,
              brandSource: product.brand ? "supplier" : discoveredBrand ? "amazon" : undefined,
              status: verifiedMatch.status,
              message: [verifiedMatch.message, labelResult.warning].filter(Boolean).join(" "),
              regalImageUrl: verifiedMatch.regalImageUrl || product.regalImageUrl,
              bestCandidate: verifiedMatch.bestCandidate,
              candidates: verifiedMatch.candidates ?? [],
              scannedCandidateCount: matchPayload.scannedCandidateCount ?? matchPayload.candidates.length,
              decision: null,
              option: matchPayload.option,
              searchedQueries: matchPayload.searchedQueries,
              sizeChecked: matchPayload.sizeChecked,
            };
            resultsByKey.set(product.key, rowResult);
            setResults(products.map((item) => resultsByKey.get(item.key) ?? emptyRow(item, "pending", "Waiting in the search queue.")));
            completedProduct = true;

            if (matchPayload.status === "blocked") {
              stopAfterBlock = true;
              setErrorMessage("Amazon blocked this batch. New product searches have stopped; wait before retrying or review the Amazon links manually.");
              controller.abort();
            }
          } catch (error) {
            if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
            const rowResult: AmazonMatchRow = {
              ...product,
              status: "error",
              message:
                error instanceof TypeError && error.message === "Failed to fetch"
                  ? "Could not reach the Amazon matcher. Use the Amazon UK search link on this row to check it manually."
                  : error instanceof Error
                    ? error.message
                    : "The Amazon lookup failed. Open the Amazon UK search link to review this product.",
              regalImageUrl: product.regalImageUrl,
              bestCandidate: null,
              candidates: [],
              decision: null,
            };
            resultsByKey.set(product.key, rowResult);
            setResults(products.map((item) => resultsByKey.get(item.key) ?? emptyRow(item, "pending", "Waiting in the search queue.")));
            completedProduct = true;
          } finally {
            setProgress((current) => ({
              ...current,
              completed: current.completed + (completedProduct ? 1 : 0),
              activeProducts: current.activeProducts.filter((activeProduct) => activeProduct.key !== product.key),
            }));
          }
        }
      }

      await Promise.all(
        Array.from({ length: Math.min(MAX_CONCURRENT_PRODUCTS, searchQueue.length) }, () => runWorker()),
      );
    } catch (error) {
      if (!controller.signal.aborted) {
        setErrorMessage(error instanceof Error ? error.message : "The matching run could not be completed. Try again.");
      }
    } finally {
      setIsRunning(false);
      controllerRef.current = null;
      setResults(products.map((item) => resultsByKey.get(item.key) ?? emptyRow(item, "pending", "Not searched.")));
      setProgress((current) => ({ ...current, activeProducts: [] }));
    }
  }

  async function retryVisualMatch(rowNumber: number) {
    if (retryingVisualRow !== null) return;
    const sourceProduct = results.find((result) => result.rowNumber === rowNumber);
    if (!sourceProduct?.regalImageUrl || !sourceProduct.candidates.length) return;

    setRetryingVisualRow(rowNumber);
    try {
      const response: AmazonMatchResponse = {
        status: "low",
        message: "Retrying the required visual comparison.",
        regalImageUrl: sourceProduct.regalImageUrl,
        bestCandidate: null,
        candidates: sourceProduct.candidates,
        scannedCandidateCount: sourceProduct.scannedCandidateCount,
        searchedQueries: [],
      };
      const verified = await verifyAmazonCandidates(sourceProduct, response);
      setResults((current) => current.map((result) =>
        result.key === sourceProduct.key
          ? {
              ...result,
              status: verified.status,
              message: verified.message,
              bestCandidate: verified.bestCandidate,
              candidates: verified.candidates,
              decision: null,
            }
          : result,
      ));
    } catch (error) {
      setErrorMessage(error instanceof Error ? `Image check could not be retried: ${error.message}` : "Image check could not be retried.");
    } finally {
      setRetryingVisualRow(null);
    }
  }

  async function openResultsFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const rows = agentResultsToRows(JSON.parse(await file.text()));
      setResults(rows);
      setUploadedFile(file);
      setHasRun(true);
      setErrorMessage(rows.length ? "" : "The results file has no products.");
    } catch (error) {
      setErrorMessage(`Could not read the results file: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Fill missing / broken supplier photos once per product, 4 at a time, the page you view first. A batch is never thrown
  // away because something else on the page changed meanwhile (28 Dec 2026: such photos stayed "No photo").
  const imageBusy = useRef(false);
  useEffect(() => {
    if (bgLoading || imageBusy.current) return;
    const first = page * PAGE_SIZE;
    const need = (r: AmazonMatchRow) => r.status !== "pending" && r.supplierSite?.status !== "missing" && r.supplierSite?.status !== "failed" && !imageTried.current.has(`${r.ean}|${r.regalImageUrl}`);
    const here = ordered.slice(first, first + PAGE_SIZE).filter(need).slice(0, 4);
    const todo = here.length ? here : results.filter((r) => need(r) && !hiddenRows.has(r.rowNumber)).slice(0, 4);
    if (!todo.length) return;
    todo.forEach((r) => imageTried.current.add(`${r.ean}|${r.regalImageUrl}`));
    imageBusy.current = true;
    const token = loadToken.current;
    void Promise.all(todo.map(async (r) => [r.ean, r.regalImageUrl, await findSupplierImage(r, regalCosts).catch(() => null)] as const)).then((found) => {
      imageBusy.current = false;
      const hits = token === loadToken.current ? found.filter((f) => f[2]) : [];
      if (token !== loadToken.current) todo.forEach((r) => imageTried.current.delete(`${r.ean}|${r.regalImageUrl}`)); // another file: again when it is back
      if (hits.length) setResults((cur) => cur.map((row) => {
        const hit = hits.find((f) => f[0] === row.ean && f[1] === row.regalImageUrl);
        if (!hit || !hit[2]) return row;
        imageTried.current.add(`${row.ean}|${hit[2].url}`);
        imageTried.current.delete(`${hit[0]}|${hit[1]}`); // loaded again: found again
        return { ...row, regalImageUrl: hit[2].url, supplierImageFrom: hit[2].from, supplierPage: hit[2].page };
      }));
      setImageTick((n) => n + 1);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, regalCosts, bgLoading, imageTick]);

  // Product page for a few ASINs, read by the extension in the Amazon tab: £ price, category (fee) and large photo.
  function requestDetails(asins: string[]): Promise<Record<string, ListingDetails>> {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise<Record<string, ListingDetails>>((resolve) => {
      detailWaiters.current.set(requestId, resolve);
      window.setTimeout(() => { if (detailWaiters.current.delete(requestId)) resolve({}); }, 30000 + asins.length * 8000);
      window.postMessage({ source: "finder-page", type: "FINDER_DETAILS", requestId, asins }, window.location.origin);
    });
  }

  function applySellerInfo(info: Record<string, SellerInfo>) {
    if (!Object.keys(info).length) return;
    setResults((current) => current.map((result0) => {
      const result1 = withPageSize(result0, info); // Other sizes checked on their product page
      // Other sizes keep the brand read on their page (owner, 21 Dec 2026)
      const result = (result1.otherSizes ?? []).some((o) => info[o.asin])
        ? { ...result1, otherSizes: (result1.otherSizes ?? []).map((o) => (info[o.asin] ? { ...o, brandOnPage: info[o.asin].brand, soldBy: info[o.asin].soldBy, offers: info[o.asin].offers, sellerChecked: true } : o)) }
        : result1;
      if (!result.candidates.some((c) => info[c.asin])) return result;
      const candidates = result.candidates.map((c) => {
        const d = info[c.asin];
        if (!d) return c;
        const price = !c.price && d.price && /^£/.test(d.price) ? { price: d.price, priceSource: "product page" } : {};
        // "30 x 20cm": count or measurement? The product page's number of items decides (owner, 14 Dec 2026). Same for any
        // title the title reader is not sure about (owner, 15 Dec 2026), then the "About this item" bullets
        const title = c.amazonTitle || c.title, tr = titleReadOf(result, c);
        const unsure = !c.countFrom && !c.addedByYou && (lengthPair(title) || !tr.sure);
        let count: Partial<AmazonSearchCandidate> = {};
        // "Number of items: 1" on a multipack page is common: a 1 does not overrule a title that names a count
        if (unsure && d.hasSize && d.units && !(d.units === 1 && tr.counted)) {
          const u = unitsForItems(d.units, result.size || "");
          count = { packCount: u, amazonPackCount: u, countFrom: `product page: ${d.units} item${d.units === 1 ? "" : "s"}` };
        } else if (unsure && d.bullets) {
          const b = readTitle(d.bullets, result.size || "");
          if (b.sure && b.counted) count = { packCount: b.units, amazonPackCount: b.units, countFrom: `product page, About this item: ${b.why}`.slice(0, 160) };
        }
        return { ...c, ...price, ...count, brandOnPage: d.brand, soldBy: d.soldBy, offers: d.offers, sellerChecked: true, sellerError: undefined,
          ...(d.path ? { path: d.path, category: d.category || c.category, categorySource: "product page" } : {}),
          pageBullets: d.bullets ?? c.pageBullets };
      });
      return { ...result, candidates };
    }));
  }

  function saveSellerInfo(details: Record<string, ListingDetails>) {
    // Why a brand could not be read, shown on the listing (owner, 9 Dec 2026: "brand name must be there")
    const failed = Object.fromEntries(Object.entries(details).filter(([, d]) => d && !d.sellerChecked)
      .map(([asin, d]) => [asin, d.error ? d.error : `the extension did not return it (v${extVersion}: install 1.8.0)`]));
    if (Object.keys(failed).length) {
      setResults((current) => current.map((r) => (r.candidates.some((c) => failed[c.asin])
        ? { ...r, candidates: r.candidates.map((c) => (failed[c.asin] ? { ...c, sellerError: String(failed[c.asin]).slice(0, 120) } : c)) } : r)));
    }
    const items = Object.entries(details).filter(([, d]) => d && d.sellerChecked)
      .map(([asin, d]) => ({ asin, brand: d.brand || "", soldBy: d.soldBy || "", offers: d.offers || 0,
        ...(typeof d.sizeText === "string" ? { hasSize: true, sizeText: d.sizeText, units: d.units || 0, price: /^£/.test(d.price || "") ? d.price : "" } : {}),
        ...(typeof d.bullets === "string" ? { bullets: d.bullets } : {}), ...(d.breadcrumb?.includes(">") ? { category: d.category || "", path: d.breadcrumb } : {}) }));
    seenOnAmazon(Object.fromEntries(Object.entries(details).filter(([, d]) => d?.sellerChecked && typeof d.bought === "string").map(([a, d]) => [a, d.bought!])));
    if (!items.length) return;
    applySellerInfo(Object.fromEntries(items.map(({ asin, ...i }) => [asin, i])));
    void dropResults(items.map((i) => `seller:${i.asin}`)); // asked for again next time, joined with what was known
    fetch("/api/seller-checks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "put", items }) }).catch(() => {});
  }

  // Saved brand checks, up to 1,000 listings a request (the server's limit). Before 26 Dec 2026 only the first 1,000 of a
  // file were asked for: the rest were read from Amazon again or showed "Brand not checked yet".
  async function savedSellerInfo(asins: string[]): Promise<Record<string, SellerInfo>> {
    // kept in this browser for 7 days (28 Dec 2026: 1.5 MB on every load of the Regal list); only checked listings are kept
    const parts: string[][] = [], out: Record<string, SellerInfo> = {}, since = Date.now() - 7 * 86400000;
    for (const [k, v] of await cachedResults(asins.map((a) => `seller:${a}`))) if (v.checkedAt > since) out[k.slice(7)] = v.result as SellerInfo;
    asins = asins.filter((a) => !out[a]);
    for (let i = 0; i < asins.length; i += 1000) parts.push(asins.slice(i, i + 1000));
    for (let i = 0; i < parts.length; i += 4) {
      await Promise.all(parts.slice(i, i + 4).map(async (part) => {
        try {
          const j = await fetch("/api/seller-checks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "get", asins: part }) }).then((r) => r.json());
          if (j && j.ok) { Object.assign(out, j.checks || {}); void keepResults(new Map(Object.entries((j.checks || {}) as Record<string, SellerInfo>).map(([a, v]) => [`seller:${a}`, { result: v, checkedAt: Date.now() }]))); }
        } catch { /* no database: the pages are read */ }
      }));
    }
    return out;
  }
  // As soon as a file is loaded, the brands checked before are put on ALL its listings, Other sizes and Other variants too,
  // with or without the extension (owner, 26 Dec 2026: "reloaded and again asking for a brand check"). Nothing is read
  // from Amazon until this is done.
  const brandsAsked = useRef<Set<string>>(new Set());
  const brandsLoading = useRef(false);
  const [brandsTick, setBrandsTick] = useState(0);
  useEffect(() => {
    if (bgLoading || brandsLoading.current) return;
    const ask = new Set<string>();
    for (const r of results) {
      if (r.status === "pending" || r.savedLoading) continue;
      for (const x of [...r.candidates, ...(r.otherSizes ?? [])]) if (x.asin && !x.sellerChecked && !brandsAsked.current.has(x.asin)) ask.add(x.asin);
    }
    if (!ask.size) return;
    if (!brandsAsked.current.size) orderWanted.current = true; // a file just loaded: ordered once its brands are in
    brandsLoading.current = true;
    ask.forEach((a) => brandsAsked.current.add(a));
    const token = loadToken.current;
    void savedSellerInfo([...ask]).then((info) => { if (token === loadToken.current) applySellerInfo(info); else ask.forEach((a) => brandsAsked.current.delete(a)); })
      .finally(() => { brandsLoading.current = false; setBrandsTick((t) => t + 1); });
  }, [results, bgLoading, brandsTick]);

  // Private label (owner, 8 Dec 2026): after a search, the product page of every listing that makes money (profitable
  // or low profit) is read once for its brand and sellers; private-label listings are then left out. Saved in Neon.
  useEffect(() => { runningRef.current = isRunning; }, [isRunning]);
  useEffect(() => {
    if (isRunning || !extVersion || sellerBusy.current || !dictionaryReady() || bgLoading || brandsLoading.current) return;
    // Brand / seller reading needs extension 1.6.8 or newer (owner, 9 Dec 2026)
    if (!versionAtLeast(extVersion, "1.6.8")) return; // too old to read brands: see oldExtension below
    const todo: string[] = [], laterOthers: string[] = [], matchAsins = new Set<string>();
    for (const r of results) {
      if (r.status === "pending" || hiddenRows.has(r.rowNumber)) continue;
      const sup = supplierCostFor(r, regalCosts, profitSettings);
      for (const c of brandAndSizeMatches(r)) {
        // keyed apart from Other sizes: a listing read as an Other size and then added as a match is still checked
        if (!c.asin || sellerTried.current.has(`m:${c.asin}`)) continue;
        if (!c.sellerChecked) matchAsins.add(c.asin);
        const countUnknown = !c.countFrom && !c.addedByYou && !c.ai && (lengthPair(c.amazonTitle || c.title) || !titleReadOf(r, c).sure) && versionAtLeast(extVersion, "1.8.4");
        // read before: again only to get the "About this item" bullets (extension 1.8.8) for an unclear pack count
        if (c.sellerChecked && !(countUnknown && versionAtLeast(extVersion, "1.8.8") && c.pageBullets === undefined)) continue;
        if (countUnknown) { needSize.current.add(c.asin); todo.unshift(c.asin); continue; } // pack count not clear from the title: first
        // Every match gets its brand read (owner, 9 Dec 2026): the ones that make money first
        const k = listingProfit(r, c, sup, profitSettings);
        if (k.calc && k.calc.net > 0) todo.unshift(c.asin); else todo.push(c.asin);
      }
      // Other sizes with a close title but no size in it: their product page tells (extension 1.8.0+, owner 11 Dec 2026)
      if (versionAtLeast(extVersion, "1.8.0")) for (const o of r.otherSizes ?? []) {
        if (sellerTried.current.has(o.asin) || o.sellerChecked) continue;
        if (needsPageSize(r, o)) { todo.push(o.asin); needSize.current.add(o.asin); }
        // close Other sizes get their brand read too, after the matches (owner, 21 Dec 2026)
        else if ((o.titleHit ?? 0) >= CLOSE_HIT) laterOthers.push(o.asin);
      }
    }
    const asins = [...new Set([...todo, ...laterOthers])];
    if (!asins.length) return;
    sellerBusy.current = true;
    asins.forEach((a) => { sellerTried.current.add(a); if (matchAsins.has(a)) sellerTried.current.add(`m:${a}`); });
    const untry = (a: string) => { sellerTried.current.delete(a); sellerTried.current.delete(`m:${a}`); }; // read it again later
    void (async () => {
      let stopped = "";
      try {
        const saved = await savedSellerInfo(asins);
        applySellerInfo(saved);
        const bulletsToo = versionAtLeast(extVersion, "1.8.8");
        const rest = asins.filter((a) => !saved[a] || (needSize.current.has(a) && (!saved[a].hasSize || (bulletsToo && saved[a].bullets === undefined))));
        for (let i = 0; i < rest.length; i += 5) {
          if (runningRef.current) { stopped = "Seller check paused while searching; it continues afterwards."; rest.slice(i).forEach((a) => untry(a)); break; }
          setSellerNote(`Reading Amazon product pages for brand, seller and pack count: ${Math.min(i + 5, rest.length)} of ${rest.length} (a few seconds each)`);
          const chunk = rest.slice(i, i + 5);
          const details = await requestDetails(chunk);
          saveSellerInfo(details);
          // Not read (page failed, time-out): try again later instead of leaving the listing unchecked for good.
          for (const a of chunk) {
            const n = (sellerAttempts.current.get(a) ?? 0) + 1;
            sellerAttempts.current.set(a, n);
            if (n < 3 && (!details[a] || (!details[a].sellerChecked && !/check page/i.test(details[a].error || "")))) untry(a);
          }
          if (chunk.every((a) => details[a] && !details[a].sellerChecked && !details[a].error)) {
            stopped = "The Chrome extension did not return the brand: install the latest extension (1.8.0), reload it, then reload this page.";
            break;
          }
          if (Object.values(details).some((d) => d && d.error && /check page/i.test(d.error))) {
            stopped = "Amazon showed a check page, so the seller check stopped. Open amazon.co.uk in Chrome, then reload this page to continue.";
            rest.slice(i).forEach((a) => untry(a));
            break;
          }
        }
      } finally {
        sellerBusy.current = false;
        setSellerNote(stopped);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, isRunning, extVersion, regalCosts, profitSettings, titleTick, bgLoading, brandsTick, hiddenRows]);

  // "Read product pages" on Other sizes (owner, 11 Dec 2026): size, number of items and price from each product page,
  // 5 at a time; saved in Neon so each listing is read once
  // "Check now" on a listing whose pack count is unclear (owner, 15 Dec 2026: one click): its product page is read now
  // (Number of items, About this item); the AI reader then picks it up if the page doesn't settle it
  async function checkPacks(asins: string[]) {
    if (!versionAtLeast(extVersion, "1.8.4")) { setErrorMessage("Reading pack counts from product pages needs the Chrome extension 1.8.8: install it, reload it in chrome://extensions, then reload this page."); return; }
    asins.forEach((a) => { needSize.current.add(a); sellerTried.current.add(a); });
    const details = await requestDetails(asins);
    saveSellerInfo(details);
    if (Object.values(details).some((d) => d && d.error && /check page/i.test(d.error))) setErrorMessage("Amazon showed a check page, so the product page could not be read. Open amazon.co.uk in Chrome, then try again.");
    else if (asins.every((a) => !details[a])) setErrorMessage("The Chrome extension did not answer: make sure the Amazon tab is open, then try again.");
  }

  // "Check brand" on Other sizes / Other variants (owner, 26 Dec 2026: adding a listing first and then finding out it is a
  // private label wasted time). Brands read before come from Neon at once; the rest from the product pages, 5 at a time.
  async function checkBrands(asins: string[]): Promise<Record<string, string>> {
    const all = (why: string) => Object.fromEntries(asins.map((a) => [a, why]));
    if (!versionAtLeast(extVersion, "1.6.8")) return all("install the latest Chrome extension");
    const saved = await savedSellerInfo(asins);
    applySellerInfo(saved);
    const rest = asins.filter((a) => !saved[a]), errors: Record<string, string> = {};
    for (let i = 0; i < rest.length; i += 5) {
      const chunk = rest.slice(i, i + 5), left = rest.slice(i);
      // at once, also while a search runs (owner, 28 Dec 2026: "search that on priority"): the page is read next to the search,
      // which carries on
      chunk.forEach((a) => sellerTried.current.add(a));
      const details = await requestDetails(chunk);
      saveSellerInfo(details);
      if (Object.values(details).some((d) => d && d.error && /check page/i.test(d.error))) {
        left.filter((a) => !details[a]?.sellerChecked).forEach((a) => { errors[a] = "Amazon showed a check page"; });
        setErrorMessage("Amazon showed a check page, so the brand check stopped. Open amazon.co.uk in Chrome, then try again."); break;
      }
      chunk.filter((a) => !details[a]?.sellerChecked).forEach((a) => { errors[a] = (details[a]?.error || "the extension did not answer").slice(0, 80); });
    }
    return errors;
  }

  async function readOtherPages(asins: string[]) {
    if (!versionAtLeast(extVersion, "1.8.0")) { setErrorMessage("Reading sizes from product pages needs the Chrome extension 1.8.0: install it, reload it in chrome://extensions, then reload this page."); return; }
    const saved = await savedSellerInfo(asins);
    applySellerInfo(saved);
    const rest = asins.filter((a) => !saved[a]?.hasSize);
    for (let i = 0; i < rest.length; i += 5) {
      const details = await requestDetails(rest.slice(i, i + 5));
      saveSellerInfo(details);
      if (Object.values(details).some((d) => d && d.error && /check page/i.test(d.error))) { setErrorMessage("Amazon showed a check page, so reading product pages stopped."); break; }
    }
  }

  // Product page for a few ASINs, read by the extension in the Amazon tab: £ price, category (fee) and large photo.
  async function fetchListingDetails(asins: string[]) {
    const details = await requestDetails(asins);
    saveSellerInfo(details);
    setResults((current) => current.map((result) => {
      if (!result.candidates.some((c) => details[c.asin])) return result;
      const candidates = result.candidates.map((c) => {
        const d = details[c.asin];
        if (!d) return c;
        if (d.error) return { ...c, priceSource: c.price ? c.priceSource : `product page failed: ${d.error}` };
        const page = /^£/.test(d.price || "") ? d.price! : "";
        return { ...c, price: page || c.price, priceSource: page ? (d.priceFrom || "product page") : c.price ? c.priceSource : "no £ price on the product page",
          category: d.category || c.category, categorySource: d.category ? "product page" : c.categorySource, path: d.breadcrumb?.includes(">") ? d.breadcrumb : c.path, imageLarge: d.image || c.imageLarge };
      });
      return { ...result, candidates, bestCandidate: candidates[0] ?? result.bestCandidate };
    }));
  }

  function setListingOverride(rowNumber: number, key: string, patch: { price?: number; units?: number; preset?: FeePreset; feePct?: number; sizeText?: string }) {
    const result = results.find((r) => r.rowNumber === rowNumber);
    setResults((current) => current.map((result) => {
      if (result.rowNumber !== rowNumber) return result;
      const overrides = { ...(result.overrides ?? {}) };
      overrides[key] = { ...(overrides[key] ?? {}), ...patch };
      return { ...result, overrides };
    }));
    // Pack count and price are kept per EAN + ASIN for next time (owner, 23 Dec 2026); typed digits are saved once you pause
    const c = result?.candidates.find((x) => candidateKeyOf(x) === key);
    if (!result || !c?.asin || !("units" in patch || "price" in patch || "sizeText" in patch || "preset" in patch || "feePct" in patch)) return;
    saveMark(result, c.asin, { ...("units" in patch ? { units: patch.units } : {}), ...("price" in patch ? { price: patch.price } : {}), ...("sizeText" in patch ? { sizeText: patch.sizeText } : {}), ...("preset" in patch ? { preset: patch.preset } : {}), ...("feePct" in patch ? { feePct: patch.feePct } : {}) }, 700);
  }
  function saveMark(result: AmazonMatchRow, asin: string, patch: SavedOverride, wait = 0) {
    if (!asin || !eanDigits(result.ean)) return;
    const mk = `${eanDigits(result.ean)}|${asin}`;
    const next: SavedOverride = { ...(packMarks.get(mk) ?? {}), ...patch };
    setPackMarks((cur) => { const m = new Map(cur); if (next.units || next.price || next.moved || next.sizeText || next.preset || next.feePct) m.set(mk, next); else m.delete(mk); return m; });
    window.clearTimeout(overrideTimers.current.get(mk));
    overrideTimers.current.set(mk, window.setTimeout(() => {
      fetch("/api/listing-overrides", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ean: result.ean, asin, units: next.units ?? null, price: next.price ?? null, moved: next.moved ?? null, sizeText: next.sizeText ?? null, preset: next.preset ?? null, feePct: next.feePct ?? null }) })
        .then((r) => r.json()).then((j) => { if (!j?.ok) setCheckedNote(`Could not keep your change to ${asin}: ${j?.error || "database error"}`); }).catch(() => {});
    }, wait));
  }
  // Move a listing to Other sizes / Other variants / not this product, or back (owner, 24 Dec 2026), kept per EAN + ASIN
  // sizeText: a typed size that is not the supplier's sent it to Other sizes; the undo takes that size away again
  function moveListing(rowNumber: number, asin: string, moved: Moved | undefined, sizeText?: string) {
    const result = results.find((r) => r.rowNumber === rowNumber);
    if (!result) return;
    const was = savedOverrides.get(`${eanDigits(result.ean)}|${asin}`)?.sizeText;
    const drop = !moved && !!was && wholeUnits(unitsFromSize(was, result.size || "")) == null;
    if (sizeText) setResults((cur) => cur.map((r) => (r.rowNumber === rowNumber && r.overrides?.[asin] ? { ...r, overrides: { ...r.overrides, [asin]: { ...r.overrides[asin], sizeText: undefined, units: undefined } } } : r)));
    saveMark(result, asin, { moved, ...(sizeText ? { sizeText, units: undefined } : drop ? { sizeText: undefined } : {}) });
  }

  // "Other sizes" / "Other variants" listing checked by eye and added to the matches (owner, 8 Dec 2026); kept in Neon so
  // it is back in place on the next load of the file (owner, 10 Dec 2026)
  function addOtherAsMatch(rowNumber: number, o: OtherSizeListing, units: number, price: number, fee: OwnFee) {
    setResults((current) => current.map((result) => (result.rowNumber === rowNumber ? withAdded(result, o, units, price) : result)));
    const moved = results.find((r) => r.rowNumber === rowNumber);
    const back = !!moved && !!movedOf(moved, o.asin); // added back: no longer moved
    if (moved && (back || fee.preset || fee.feePct)) saveMark(moved, o.asin, { ...(back ? { moved: undefined } : {}), ...(fee.preset ? { preset: fee.preset } : {}), ...(fee.feePct ? { feePct: fee.feePct } : {}) });
    const p = checkRun.current.get(rowNumber);
    if (!p) return;
    const k = checkedKey(p), m: AddedMatch = { asin: o.asin, units, price, listing: o };
    addedRef.current.set(k, [...(addedRef.current.get(k) ?? []).filter((x) => x.asin !== o.asin), m]);
    saveAdded(p, m);
  }

  function removeAddedMatch(rowNumber: number, asin: string) {
    const p = checkRun.current.get(rowNumber);
    if (p) {
      const k = checkedKey(p);
      addedRef.current.set(k, (addedRef.current.get(k) ?? []).filter((x) => x.asin !== asin));
      removeAdded(p, asin);
    }
    setResults((current) => current.map((result) => {
      if (result.rowNumber !== rowNumber) return result;
      const c = result.candidates.find((x) => x.asin === asin && x.addedByYou);
      if (!c) return result;
      const back: OtherSizeListing = { asin, title: c.title, url: c.productUrl, image: c.imageUrl, price: c.price, titleHit: c.titleHit ?? 0, bought: c.bought };
      return {
        ...result,
        candidates: result.candidates.filter((x) => x !== c),
        otherSizes: [back, ...(result.otherSizes ?? [])],
        selectedCandidateKeys: (result.selectedCandidateKeys ?? []).filter((k) => k !== candidateKeyOf(c)),
      };
    }));
  }

  function toggleSelected(rowNumber: number, key: string) {
    setResults((current) =>
      current.map((result) => {
        if (result.rowNumber !== rowNumber) return result;
        const keys = new Set(result.selectedCandidateKeys ?? []);
        if (keys.has(key)) keys.delete(key);
        else keys.add(key);
        return { ...result, selectedCandidateKeys: [...keys] };
      }),
    );
  }

  function untick(keys: string[]) { // by EAN + ASIN, as on the sheet
    const done = new Set(keys);
    setResults((cur) => cur.map((r) => {
      const left = r.selectedCandidateKeys?.filter((k) => !done.has(sheetKey({ EAN: r.ean, "Ref. ASIN": k })));
      return left && left.length !== r.selectedCandidateKeys!.length ? { ...r, selectedCandidateKeys: left } : r;
    }));
  }

  // "Clear ticks" (owner, 26 Dec 2026): every tick of the file, also on pages not shown; the undo brings them back
  function clearTicks(): () => void {
    const before = new Map(results.filter((r) => r.selectedCandidateKeys?.length).map((r) => [r.rowNumber, r.selectedCandidateKeys!]));
    const token = loadToken.current;
    setResults((cur) => cur.map((r) => (r.selectedCandidateKeys?.length ? { ...r, selectedCandidateKeys: [] } : r)));
    return () => { if (token === loadToken.current) setResults((cur) => cur.map((r) => (before.has(r.rowNumber) ? { ...r, selectedCandidateKeys: [...new Set([...before.get(r.rowNumber)!, ...(r.selectedCandidateKeys ?? [])])] } : r))); };
  }

  function setSelected(rowNumber: number, keys: string[], select: boolean) {
    setResults((current) =>
      current.map((result) => {
        if (result.rowNumber !== rowNumber) return result;
        const next = new Set(result.selectedCandidateKeys ?? []);
        for (const key of keys) {
          if (select) next.add(key);
          else next.delete(key);
        }
        return { ...result, selectedCandidateKeys: [...next] };
      }),
    );
  }

  function updateDecision(rowNumber: number, decision: "confirmed" | "rejected") {
    setResults((current) =>
      current.map((result) => (result.rowNumber === rowNumber ? { ...result, decision } : result)),
    );
  }

  function updateCandidate(rowNumber: number, candidate: NonNullable<AmazonMatchRow["bestCandidate"]>) {
    const candidateKey = candidate.asin || candidate.productUrl || candidate.title;
    setResults((current) =>
      current.map((result) =>
        result.rowNumber === rowNumber
          ? { ...result, status: candidate.tier, message: candidate.reason, bestCandidate: candidate, decision: null, selectedCandidateKey: candidateKey }
          : result,
      ),
    );
  }

  function updateCandidateDetails(rowNumber: number, candidate: AmazonSearchCandidate) {
    setResults((current) =>
      current.map((result) => {
        if (result.rowNumber !== rowNumber) return result;
        const matches = (existing: AmazonSearchCandidate) => sameAmazonListing(existing, candidate);
        const updatesBestCandidate = result.bestCandidate !== null && matches(result.bestCandidate);
        const candidateKey = candidate.asin || candidate.productUrl || candidate.title;
        return {
          ...result,
          status: updatesBestCandidate ? candidate.tier : result.status,
          message: updatesBestCandidate ? candidate.reason : result.message,
          candidates: result.candidates.map((existing) => (matches(existing) ? candidate : existing)),
          bestCandidate: updatesBestCandidate ? candidate : result.bestCandidate,
          selectedCandidateKey: updatesBestCandidate ? candidateKey : result.selectedCandidateKey,
        };
      }),
    );
  }

  const products = React.useMemo(() => (source && mapping ? mappedProducts(source, mapping) : []), [source, mapping]);
  const queueSize = React.useMemo(() => uniqueProducts(products).length, [products]);
  // Size column values the app can't read (owner, 24 Dec 2026: every unit read from the supplier's sheet)
  const unknownSizes = React.useMemo(() => [...new Set(products.map((p) => p.size.trim()).filter((z) => z && !sizeUnderstood(z)))], [products]);
  // Shared lookups the cards read: a new object when any of them changes, so the cards draw again (see ProductCard)
  const cardGlobals = React.useMemo(() => ({}), // eslint-disable-next-line react-hooks/exhaustive-deps
    [vIndex, priceMarks, packMarks, brandReviews, brandsKey, titleTick, savedKeys]);
  matchGlobals = cardGlobals;
  onSheet = savedKeys;
  const selectedTotal = results.reduce((sum, result) => sum + selectedListings(result).length, 0);
  // worked out once per result object; only new or changed results cost anything (24 Dec 2026: background loading)
  const profitCache = React.useMemo(() => new WeakMap<AmazonMatchRow, ProductRank>(), // eslint-disable-next-line react-hooks/exhaustive-deps
    [regalCosts, profitSettings, cardGlobals]);
  // filled in the browser's idle time, a few products at a time, so a big file never blocks the page (24 Dec 2026)
  const [profitTick, setProfitTick] = useState(0);
  // A new weight changes only its own product (26 Dec 2026: every weight found started all 1,663 products again, so the
  // order never came). While an order is waiting, bigger steps are taken instead of the browser's idle moments.
  const [sorting, setSorting] = useState(false);
  const [salesHere, setSalesHere] = useState(false); // the saved sales are read: only then can "profit a month" be an order
  // One worker that goes on with the newest list: a photo, a price or a weight coming in never starts it again
  const rankNow = { results, regalCosts, profitSettings, profitCache, sorting };
  const rankLive = useRef(rankNow);
  useLayoutEffect(() => { rankLive.current = rankNow; });
  const rankRunning = useRef(false);
  useEffect(() => {
    if (rankRunning.current) return;
    const nextStale = (from: number) => {
      const L = rankLive.current;
      for (let i = from; i < L.results.length; i++) {
        const r = L.results[i];
        if (r.status === "pending") continue;
        const sup = supplierCostFor(r, L.regalCosts, L.profitSettings), k = L.profitCache.get(r);
        if (!k || k.kg !== sup.unitKg || k.fees !== feesOf(r)) return { i, r, sup };
      }
      return null;
    };
    if (!nextStale(0)) return;
    rankRunning.current = true;
    let at = 0;
    const later = (cb: () => void) => (!rankLive.current.sorting && typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(cb, { timeout: 500 }) : window.setTimeout(cb, rankLive.current.sorting ? 0 : 16));
    const step = () => {
      const until = performance.now() + (rankLive.current.sorting ? 45 : 12);
      do {
        const n = nextStale(at) ?? nextStale(0); // to the end, then once more from the top for what changed meanwhile
        if (!n) { rankRunning.current = false; setProfitTick((t) => t + 1); return; }
        const L = rankLive.current;
        L.profitCache.set(n.r, productRank(n.r, n.sup, L.profitSettings));
        at = n.i + 1;
      } while (performance.now() < until);
      later(step);
    };
    later(step);
  }, [results, regalCosts, profitSettings, profitCache, weights, feeVersion]);
  useEffect(() => {
    if (orderPicked.current && orderPicked.current !== productOrder) return; // you just picked another order: this run is of the old one
    if (productOrder === "file" || !orderWanted.current || !results.length || bgLoading || brandsLoading.current) return;
    // still being worked out: go on faster; a few that changed meanwhile (a photo, a weight) are done here
    const open = results.filter((r) => r.status !== "pending" && !profitCache.has(r));
    if (open.length > 60) { if (!sorting) window.setTimeout(() => setSorting(true), 0); return; }
    open.forEach((r) => profitCache.set(r, productRank(r, supplierCostFor(r, regalCosts, profitSettings), profitSettings)));
    const rank = (r: AmazonMatchRow) => profitCache.get(r) ?? { group: 4, best: -Infinity }; // not searched yet: last
    if (productOrder === "month" && !salesHere) { if (!sorting) window.setTimeout(() => setSorting(true), 0); return; }
    const months = new Map<AmazonMatchRow, number>(); // how the case earns most a month (see sell-case.ts); not known: after the others
    const month = (r: AmazonMatchRow, group: number) => { let v = months.get(r); if (v === undefined) months.set(r, (v = group > 1 ? -1 : bestMonth(r, supplierCostFor(r, regalCosts, profitSettings), profitSettings) ?? -1)); return v; };
    const list = results.map((r, i) => ({ r, i, k: wasSearched(r) ? rank(r) : { group: 4, best: -Infinity } }))
      .sort((a, b) => a.k.group - b.k.group || (productOrder === "highest" && a.k.best !== b.k.best ? b.k.best - a.k.best : 0) || (productOrder === "month" ? month(b.r, b.k.group) - month(a.r, a.k.group) : 0) || a.i - b.i);
    orderWanted.current = false;
    const next = new Map(list.map(({ r }, n) => [r.rowNumber, n]));
    window.setTimeout(() => { if (orderPicked.current && orderPicked.current !== productOrder) return; setOrderRank(next); setPage(0); setSorting(false); }, 0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productOrder, orderAsk, results, profitTick, profitCache, bgLoading, brandsTick, salesHere]);
  const changeOrder = (v: ProductOrder) => { orderPicked.current = v; orderWanted.current = true; setProductOrder(v); setOrderAsk((n) => n + 1); if (v === "file") { setOrderRank(null); setPage(0); setSorting(false); } try { localStorage.setItem("finder.productOrder", v); } catch { /* ignore */ } };
  const profitableFlags = React.useMemo(() => results.map((r) => !hiddenRows.has(r.rowNumber) && (r.status === "pending" || profitCache.get(r)?.group === 0)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [results, profitCache, profitTick, hiddenRows]);
  // Monthly sales from Keepa (owner, 29 Dec 2026), in the order of keepaTurn; in each group the page you look at comes first
  const [salesList, setSalesList] = useState<string[]>([]);
  useEffect(() => {
    if (bgLoading) return;
    const t = window.setTimeout(() => {
      const here = new Set(ordered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)), groups: string[][] = Array.from({ length: 8 }, () => []), every: string[] = [], best: Array<[number, number, number]> = [], siteFirst: number[][] = Array.from({ length: 8 }, () => []), paths: Array<{ asin: string; path?: string; sure: boolean }> = [];
      for (const r of results) {
        if (r.status === "pending" || hiddenRows.has(r.rowNumber)) continue;
        const unsure = siteUnknown(r); // not looked up on the supplier's website yet: no token before that
        for (const o of [...(r.otherSizes ?? []), ...r.candidates]) if (o.asin) every.push(o.asin);
        const sup = supplierCostFor(r, regalCosts, profitSettings);
        let top: [number, number, number] | null = null;
        for (const c of brandAndSizeMatches(r)) {
          if (!c.asin) continue;
          paths.push({ asin: c.asin, path: c.path, sure: !unsure });
          const k = listingProfit(r, c, sup, profitSettings), rule = ruleOf(r, c, k, profitSettings);
          if (rule.is === "best" && (!top || rule.sales > top[1])) top = [r.rowNumber, rule.sales, k.calc?.net ?? 0];
          const turn = keepaTurn(r, c, k, profitSettings);
          if (turn !== null) (unsure ? siteFirst[turn + (here.has(r) ? 0 : 3)] : groups[turn + (here.has(r) ? 0 : 3)]).push((unsure ? r.rowNumber : c.asin) as never);
        }
        if (top) best.push(top);
      }
      // One listing of every sub-category nothing is known about, last in the row (owner, 31 Dec 2026): its fee then serves the others
      learnFees(paths);
      const askedPaths = new Set(paths.filter((x) => keepaFeeAsked(x.asin)).map((x) => pathKeyOf(x.path)));
      if (feesLoaded()) for (const x of paths) { const key = pathKeyOf(x.path); if (x.sure && key && !savedFeesOf(x.path).length && !askedPaths.has(key)) { askedPaths.add(key); groups[7].push(x.asin); } }
      else void loadSavedFees();
      const ask = [...new Set(groups.flat())], rows = best.sort((a, b) => b[1] - a[1] || b[2] - a[2]).map(([x]) => x);
      setSalesList((cur) => (cur.length === ask.length && ask.every((a, i) => cur[i] === a) ? cur : ask));
      // while the Best list is on the screen no card moves or leaves: new ones come at the end, sorted again when you press Best
      bestSorted.current = rows;
      setBestRows((cur) => { const next = bestShown.current && cur.length ? [...cur, ...rows.filter((x) => !cur.includes(x))] : rows; return next.length === cur.length && next.every((x, i) => cur[i] === x) ? cur : next; });
      siteTurn.current = siteFirst.flat();
      void knownSales([...new Set(every)]).then(() => setSalesHere(true));
    }, 1200);
    return () => window.clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, page, listingFilter, productOrder, orderRank, bgLoading, profitSettings, regalCosts, brandsTick, profitTick, salesVersion, titleTick, hiddenRows, siteKnown]);
  // The same matches as in the cards' "Sold by Amazon" tab
  useEffect(() => {
    const t = window.setTimeout(() => {
      const next = new Set(results.filter((r) => !hiddenRows.has(r.rowNumber) && r.candidates.some(soldByAmazon) && brandAndSizeMatches(r).some(soldByAmazon)).map((r) => r.rowNumber));
      setAmazonRows((cur) => (cur.size === next.size && [...next].every((x) => cur.has(x)) ? cur : next));
    }, 300);
    return () => window.clearTimeout(t);
  }, [results, profitCache, profitTick, brandsTick, hiddenRows]);
  const changeListingFilter = (f: ListingFilter) => { if (showHidden) { setShowHidden(false); setPage(0); } if ([f, listingFilter].some((x) => x === "amazon" || x === "best") && f !== listingFilter) setPage(0); bestShown.current = f === "best"; if (f === "best") setBestRows(bestSorted.current); setListingFilter(f); };
  // The global filter sets which matches every product shows (owner, 3 Dec 2026 14:00); only "Sold by Amazon" lists just the
  // products that have one (owner, 29 Dec 2026).
  // Position in the whole file (so "Start at product 400" still shows 400 of 813)
  const fileProducts = React.useMemo(() => productsOfFile(products), [products]);
  // Photos to show as soon as the file is loaded: found on an earlier day (asked for once for the whole file), else Regal's
  // own address for the product code. The background still checks every photo and finds the missing ones.
  const [knownPhotos, setKnownPhotos] = useState<{ of: unknown; found: Map<string, ReadyPhoto> }>({ of: null, found: new Map() });
  const photoHost = offers ? siteHost(supplierSite) : "";
  useEffect(() => {
    if (!photoHost || !fileProducts.length) return;
    let live = true;
    void (async () => {
      const found = new Map<string, ReadyPhoto>();
      for (let i = 0; i < fileProducts.length && live; i += 1000) {
        const part = fileProducts.slice(i, i + 1000);
        try {
          const j = await fetch("/api/supplier-photo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ site: supplierSite.trim(),
            items: part.map((p) => ({ code: supplierCodeOf(p.rowNumber), q: [realEan(p.ean), cleanSupplierText(p.title || "")] })) }) }).then((r) => r.json());
          if (!j?.ok) break;
          (j.photos as Array<{ image: string; page: string } | null>).forEach((x, k) => { if (x && part[k]) found.set(part[k].key, { image: x.image, from: `supplier website (${photoHost})`, page: x.page || undefined }); });
        } catch { break; } // shown when the background finds them
      }
      if (live && found.size) setKnownPhotos({ of: fileProducts, found });
    })();
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileProducts, photoHost]);
  const photosReady = React.useMemo(() => {
    const m = new Map<string, ReadyPhoto>(), known = knownPhotos.of === fileProducts ? knownPhotos.found : null;
    for (const p of fileProducts) {
      const k = known?.get(p.key), ean = realEan(p.ean).replace(/^0+/, "");
      if (k) { m.set(p.key, k); continue; }
      const own = photoHost === "regalsales.co.uk" ? supplierCodeOf(p.rowNumber) : "", code = /^\d+$/.test(own) ? own : (ean && regalCosts[ean]?.[1]) || "";
      if (code) m.set(p.key, { image: `https://regalsales.co.uk/product/image/mediumsmall/${code}_0.jpeg`, from: `supplier (Regal photo for code ${code})`, page: searchLink(REGAL_SEARCH, String(code)) });
    }
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileProducts, photoHost, regalCosts, knownPhotos]);
  setReadyPhotos(photosReady);
  const infoColumns = mapping?.info;
  const infoByRow = React.useMemo(() => productInfo(source, infoColumns, products), [source, infoColumns, products]);
  const repeatedRows = React.useMemo(() => products.filter((p) => p.title || p.ean).length, [products]) - fileProducts.length;
  const rangeStart = Math.min(Math.max(1, parseInt(optStartRow, 10) || 1), Math.max(1, fileProducts.length));
  const rangeEnd = Math.min(parseInt(optEndRow, 10) || fileProducts.length, fileProducts.length);
  const filePosition = new Map(fileProducts.length ? fileProducts.map((p, i) => [p.rowNumber, i + 1]) : results.map((r, i) => [r.rowNumber, i + 1]));
  // Which products are on the supplier's website (Regal: by EAN). What is known comes in one request; the rest is looked up in the
  // background, 10 seconds each as Regal asks, those without a photo first, then the ones Keepa is waiting for, then the page.
  const siteGateOn = supplierGate && (offers ? siteHost(supplierSite) === "regalsales.co.uk" : true);
  const gateEans = React.useMemo(() => new Map(siteGateOn ? fileProducts.filter((p) => realEan(p.ean) && (offers || !p.regalImageUrl)).map((p) => [p.rowNumber, realEan(p.ean)] as const) : []), [fileProducts, siteGateOn, offers]);
  gateEansRef.current = gateEans;
  useEffect(() => {
    const eans = [...new Set(gateEans.values())].filter((e) => !siteAsked.current.has(e));
    if (!eans.length) return;
    eans.forEach((e) => siteAsked.current.add(e));
    void (async () => {
      for (let i = 0; i < eans.length; i += 5000) {
        const part = eans.slice(i, i + 5000);
        const d = await fetch("/api/lookup/cached", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "listed", eans: part }) }).then((r) => r.json()).catch(() => null);
        if (!d?.ok) { part.forEach((e) => siteAsked.current.delete(e)); continue; }
        for (const e of (d.old ?? []) as string[]) siteOld.current.add(e);
        noteSite((d.found ?? []) as string[], "found"); noteSite((d.old ?? []) as string[], "missing"); noteSite((d.missing ?? []) as string[], "missing", true);
      }
      setSiteRead(true);
    })();
  }, [gateEans]);
  useEffect(() => {
    const next = new Set(results.filter((r) => r.supplierSite?.status === "missing" || siteKnown.get(gateEans.get(r.rowNumber) ?? "") === "missing").map((r) => r.rowNumber));
    const t = window.setTimeout(() => setHiddenRows((cur) => (cur.size === next.size && [...next].every((x) => cur.has(x)) ? cur : next)), 0);
    return () => window.clearTimeout(t);
  }, [results, siteKnown, gateEans]);
  // The Amazon results fetched for them earlier are removed (owner, 30 Dec 2026: "remove the results that have been fetched, it'll
  // confuse further"): in the database, in this browser and on the page. The server checks that Regal really said so.
  useEffect(() => {
    if (bgLoading || !hiddenRows.size) return;
    const byRow = new Map(fileProducts.map((p) => [p.rowNumber, p]));
    const old = results.filter((r) => hiddenRows.has(r.rowNumber) && siteSure.current.has(gateEans.get(r.rowNumber) ?? "") && (r.candidates.length || r.otherSizes?.length) && byRow.has(r.rowNumber));
    if (!old.length) return;
    const items = old.slice(0, 500).map((r) => ({ key: checkedKey(byRow.get(r.rowNumber)!), ean: gateEans.get(r.rowNumber)! }));
    let live = true;
    const t = window.setTimeout(() => void (async () => {
      const d = await fetch("/api/checked", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "forget", items }) }).then((r) => r.json()).catch(() => null);
      if (!d?.ok || !d.keys?.length) return;
      const gone = new Set(d.keys as string[]);
      void dropResults([...gone]);
      if (live) setResults((cur) => cur.map((r) => { const p = byRow.get(r.rowNumber); return p && hiddenRows.has(r.rowNumber) && gone.has(checkedKey(p)) ? { ...emptyRow(p, "not-found", NOT_LISTED), supplierSite: { status: "missing" as const, url: regalSearchUrl(realEan(p.ean)), note: "" } } : r; }));
    })(), 500);
    return () => { live = false; window.clearTimeout(t); };
  }, [results, hiddenRows, gateEans, fileProducts, bgLoading]);
  const siteLeft = siteRead ? [...new Set(gateEans.values())].filter((e) => !siteKnown.has(e) && !siteFailed.has(e)).length : 0;
  const siteLoop = useRef({ ordered, page, results }); // what is on the screen now, for the loop below
  useLayoutEffect(() => { siteLoop.current = { ordered, page, results }; });
  const siteBusy = siteRead && !bgLoading && (siteLeft > 0 || siteOld.current.size > 0);
  useEffect(() => {
    if (!siteBusy) return;
    let live = true, bad = 0;
    void (async () => {
      while (live) {
        const at = gateEansRef.current, now = siteLoop.current, open = (row: number) => { const e = at.get(row); return !!e && !siteKnownRef.current.has(e) && !siteFailedRef.current.has(e); };
        const noPhoto = now.results.find((r) => !r.regalImageUrl && open(r.rowNumber) && photoTried.current.has(`${supplierSite.trim()}|${r.key}`))?.rowNumber;
        const row = noPhoto ?? siteTurn.current.find(open) ?? now.ordered.slice(now.page * PAGE_SIZE, (now.page + 1) * PAGE_SIZE).find((r) => open(r.rowNumber))?.rowNumber
          ?? now.results.find((r) => wasSearched(r) && open(r.rowNumber))?.rowNumber ?? [...at.keys()].find(open);
        // at the end: the ones not found more than 14 days ago, in case Regal lists them again
        const again = row === undefined ? [...siteOld.current].find((e) => !siteFailedRef.current.has(e) && [...at.values()].includes(e)) : undefined;
        if (row === undefined && !again) return;
        const ean = again ?? at.get(row!)!, got = await checkSupplierSite(ean, () => !live, !!again, true); // searches go first
        if (!live) return;
        if (got.status === "failed") {
          // Regal's website not answering is not "not listed": left as it is, asked again when the page is loaded again
          siteFailedRef.current.add(ean); setSiteFailed(new Set(siteFailedRef.current));
          if (++bad >= 3) await new Promise((r) => window.setTimeout(r, 600_000));
        } else { bad = 0; siteOld.current.delete(ean); noteSite([ean], got.status, !!got.sure); }
      }
    })();
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteBusy]);
  // Other users searching the same file (owner, 30 Dec 2026): asked every 15 seconds while someone works on it, else once a minute.
  // Their finished products are fetched and shown, whether you search yourself or only look.
  const teamLook = useRef({ fileProducts, applyFeed: async (feed: Array<[number, 0 | 1]>) => { void feed; } });
  useLayoutEffect(() => {
    teamLook.current = { fileProducts, applyFeed: async (feed) => {
      if (!hasRun) { if (source && mapping && !toChoose(mapping).length) void showSaved(source, mapping, Promise.resolve(0)); return; } // you only opened the file: the first results are in now
      const at = (pos: number) => fileProducts[pos - 1];
      const gone = feed.filter(([, skip]) => skip).map(([pos]) => at(pos)).filter(Boolean);
      noteSite(gone.map((p) => realEan(p.ean)).filter(Boolean), "missing");
      const items = feed.filter(([, skip]) => !skip).map(([pos]) => at(pos)).filter(Boolean);
      if (items.length) {
        const look = await lookupChecked([...new Set(items.map(checkedKey))]);
        const rows = new Map(items.flatMap((p) => { const hit = look.found.get(checkedKey(p)), r = hit && savedRowFor(p, hit); if (r) checkRun.current.set(p.rowNumber, p); return r ? [[p.key, r] as const] : []; }));
        setResults((cur) => cur.map((row) => { const r = rows.get(row.key); return r ? { ...applyAdded(r, addedFor(row.rowNumber)), rowNumber: row.rowNumber, key: row.key, supplierSite: row.supplierSite,
          regalImageUrl: row.regalImageUrl || r.regalImageUrl, supplierImageFrom: row.supplierImageFrom ?? r.supplierImageFrom, supplierPage: row.supplierPage ?? r.supplierPage, selectedCandidateKeys: row.selectedCandidateKeys } : row; }));
      }
      if (runningRef.current && runKind.current === "file") teamBump.current(feed.length);
    } };
  });
  const teamOn = !!fileId && !!source && !bgLoading && !serverSearch;
  useEffect(() => {
    if (!teamOn) return;
    let live = true, timer = 0, after = 0, busyAt = Date.now();
    const look = async () => {
      let others = false;
      const working = runningRef.current;
      if (document.visibilityState === "visible" || working) {
        const d = await teamState(fileId, browserId(), after, working);
        if (!live) return;
        if (d.ok) {
          const people = d.people ?? [];
          others = people.some((x) => !x.me);
          setTeam((cur) => (JSON.stringify(cur) === JSON.stringify(people) ? cur : people));
          after = after ? d.now ?? after : (d.now ?? 0) - 60_000; // the first time: also what was finished while the file was loading
          if (d.feed?.length) await teamLook.current.applyFeed(d.feed);
        }
      }
      if (others || working) busyAt = Date.now();
      if (live) timer = window.setTimeout(() => void look(), Date.now() - busyAt < 120_000 ? 15_000 : 60_000); // two minutes longer: the last ones
    };
    void look();
    return () => { live = false; window.clearTimeout(timer); setTeam([]); };
  }, [teamOn, fileId, isRunning]);
  const teammates = team.filter((x) => !x.me);
  /** For a product not searched yet: who has it */
  const teamNoteFor = (r: AmazonMatchRow) => {
    if (r.savedLoading || (r.status !== "pending" && wasSearched(r))) return "";
    const pos = filePosition.get(r.rowNumber) ?? 0, who = teammates.find((x) => pos >= x.from && pos <= x.to);
    if (myBlock?.only.has(pos)) return "";
    return who ? `${who.name} is searching products ${who.from}–${who.to}` : isRunning && myBlock ? "Waiting: the next free user takes it" : "";
  };
  // Jump to a product (owner, 26 Dec 2026): its number, EAN, title words, supplier code or the ASIN of a listing found
  const [focusListing, setFocusListing] = useState<{ row: number; asin: string; at: number } | null>(null);
  function findProducts(text: string): JumpHit[] {
    const q = text.trim(), up = q.toUpperCase(), digits = q.replace(/[\s-]/g, ""), out: JumpHit[] = [];
    if (!q) return out;
    const list: Array<{ rowNumber: number; title: string; ean: string; size?: string }> = fileProducts.length ? fileProducts : results;
    const add = (i: number, why: string, asin?: string) => { if (out.length < 8 && !out.some((h) => h.pos === i + 1 && h.asin === asin)) out.push({ pos: i + 1, row: list[i].rowNumber, title: list[i].title, why, asin }); };
    if (/^#?\d{1,6}$/.test(q) && +q.replace("#", "") >= 1 && +q.replace("#", "") <= list.length) add(+q.replace("#", "") - 1, "product number");
    if (/^[a-z0-9./-]{3,20}$/i.test(q) && supplierCodeCol >= 0) list.forEach((p, i) => { if (supplierCodeOf(p.rowNumber).toUpperCase() === up) add(i, `supplier code ${q}`); });
    if (/^\d{6,14}$/.test(digits)) { const e = digits.replace(/^0+/, ""); list.forEach((p, i) => { const own = String(p.ean || "").replace(/\D/g, "").replace(/^0+/, ""); if (own && e && (own === e || (e.length >= 6 && own.startsWith(e)))) add(i, `EAN ${p.ean}`); }); }
    if (/^[A-Z0-9]{5,10}$/.test(up) && /\d/.test(up) && /[A-Z]/.test(up)) {
      const at = new Map(list.map((p, i) => [p.rowNumber, i]));
      for (const r of results) for (const c of [...r.candidates, ...(r.otherSizes ?? [])]) if (c.asin?.startsWith(up) && at.has(r.rowNumber)) add(at.get(r.rowNumber)!, `ASIN ${c.asin}`, c.asin);
    }
    const words = up.split(/\s+/).filter(Boolean);
    if (/[A-Z]/.test(up)) {
      const hits = list.map((p, i) => [`${p.title} ${p.size ?? ""}`.toUpperCase(), i] as const).filter(([t]) => words.every((w) => t.includes(w)));
      hits.sort((a, b) => +b[0].startsWith(up) - +a[0].startsWith(up) || a[1] - b[1]).forEach(([, i]) => add(i, "title"));
    }
    return out;
  }
  const changeSort = (v: ListingSort) => { setSortBy(v); try { localStorage.setItem("finder.sortBy", v); } catch { /* ignore */ } };
  // Pages of products (owner, 23 Dec 2026: the page must stay fast with 1,600+ products): only one page of cards is drawn
  const pageCount = Math.max(1, Math.ceil(ordered.length / PAGE_SIZE));
  const pageNow = Math.min(page, pageCount - 1);
  const visibleResults = ordered.slice(pageNow * PAGE_SIZE, pageNow * PAGE_SIZE + PAGE_SIZE);
  const posIndex = useRef(new Map<number, number>());
  useLayoutEffect(() => { posIndex.current = new Map(ordered.map((r, i) => [filePosition.get(r.rowNumber) ?? i + 1, i])); });
  const handlers = { fetchListingDetails, toggleSelected, setSelected, setListingOverride, addOtherAsMatch, changeSort, reviewBrand, saveSellerInfo,
    removeAddedMatch, searchAgain, markPrice, readOtherPages, checkBrands, checkPacks, photoNow, typeWeight, setResults, moveListing, removeShort };
  const live = useRef(handlers);
  useLayoutEffect(() => { live.current = handlers; });
  const goPage = (n: number, scroll = true) => {
    setPage(Math.max(0, Math.min(pageCount - 1, n)));
    if (scroll) window.setTimeout(() => document.querySelector(".finder-main-head")?.scrollIntoView({ block: "start" }), 0);
  };
  const pager = pageCount > 1 ? (
    <div className="pc-pager" role="navigation" aria-label="Pages of products">
      <button type="button" className="pc-small-btn" disabled={pageNow === 0} onClick={() => goPage(pageNow - 1)}>‹ Previous</button>
      <span>Products {pageNow * PAGE_SIZE + 1}–{Math.min(ordered.length, (pageNow + 1) * PAGE_SIZE)} of {ordered.length}{amazonOnly ? " sold by Amazon" : bestOnly ? " best" : ""}</span>
      <select aria-label="Page" value={pageNow} onChange={(e) => goPage(+e.target.value)}>
        {Array.from({ length: pageCount }, (_, i) => <option key={i} value={i}>Page {i + 1} of {pageCount}</option>)}
      </select>
      <button type="button" className="pc-small-btn" disabled={pageNow >= pageCount - 1} onClick={() => goPage(pageNow + 1)}>Next ›</button>
    </div>
  ) : null;
  // Where you left off: the furthest product saved to the Google Sheet, kept with the file in the database
  function noteReviewed(keys: string[]) {
    const eans = new Set(keys.map((k) => k.split("|")[0]).filter(Boolean));
    let pos = 0;
    for (const r of results) {
      if (!eans.has(String(r.ean || "").replace(/\D/g, "").replace(/^0+/, ""))) continue;
      pos = Math.max(pos, filePosition.get(r.rowNumber) ?? 0);
    }
    if (!pos || !fileId) return;
    // the latest save, not the furthest (owner, 24 Dec 2026: one save of the last product kept the jump there for good)
    setReviewedPos(pos);
    void reportReviewed(fileId, pos);
  }
  // The product searched most recently (owner, 24 Dec 2026: "jump to last searched" went to product 1,663 because an old
  // search of the whole list had results there): by search time, products searched since the page loaded count as newest
  const lastSearchedPos = lastSearchedOf(results, (r, i) => filePosition.get(r.rowNumber) ?? i + 1);
  // Queue: pending products in search order (file order); the one being searched is extActivity.row
  const queueAheadOf = new Map<number, number>();
  {
    let ahead = 0;
    for (const r of results) if (r.status === "pending" && r.rowNumber !== extActivity?.row && (!myBlock || myBlock.only.has(filePosition.get(r.rowNumber) ?? 0))) queueAheadOf.set(r.rowNumber, ahead++);
  }
  const highCount = results.filter((result) => result.status === "high").length;
  const reviewCount = results.filter((result) => result.status === "medium" || result.status === "low").length;
  const notFoundCount = results.filter((result) => result.status === "not-found" && !hiddenRows.has(result.rowNumber)).length;
  const activeLabelCount = progress.activeProducts.filter((product) => product.stage === "label").length;
  const activeBrandCount = progress.activeProducts.filter((product) => product.stage === "brand").length;
  const activeSearchCount = progress.activeProducts.filter((product) => product.stage === "search").length;
  const activeVisualCount = progress.activeProducts.filter((product) => product.stage === "visual").length;
  const activeProgressLabel = [
    activeLabelCount ? `Reading labels for ${activeLabelCount}` : "",
    activeBrandCount ? `Checking product brands on Amazon for ${activeBrandCount}` : "",
    activeSearchCount ? `Searching Amazon for ${activeSearchCount}` : "",
    activeVisualCount ? `Comparing images for ${activeVisualCount}` : "",
  ].filter(Boolean).join(" · ");

  return (
    <main className={`finder-app${sideOpen ? "" : " side-closed"}`}>
      <header className="topbar finder-topbar" ref={topbarRef}>
        <button type="button" className="finder-toggle" onClick={() => toggleSide()} aria-expanded={sideOpen} aria-controls="finder-side" title={sideOpen ? "Hide the panel" : "Show the panel"}>
          {sideOpen ? <PanelLeftClose size={18} aria-hidden="true" /> : <PanelLeftOpen size={18} aria-hidden="true" />}
          <span>{sideOpen ? "Hide panel" : "Panel"}</span>
        </button>
        <Link className="brand" href="/" aria-label="FinderApp home">
          <span className="brand-mark" aria-hidden="true"><Sparkles size={18} strokeWidth={2.3} /></span>
          <span className="brand-name">finder<span>app</span></span>
        </Link>
        <ToolNavigation active={offers ? "offers" : "amazon"} buildVersion={buildVersion} />
        <button type="button" className="finder-toggle" onClick={() => setSettingsOpen(true)} title="Google Sheet link, profit settings, search options">
          <Settings size={17} aria-hidden="true" /><span>Settings</span>
        </button>
      </header>
      {settingsOpen ? (
        <SettingsPopup onClose={() => setSettingsOpen(false)} cfg={sheetCfg} onCfg={setSheetCfg} profit={profitSettings} onProfit={updateProfitSettings}
          supplierGate={supplierGate} onSupplierGate={setSupplierGate} running={isRunning} />
      ) : null}

      <div className="finder-shell">
        {/* Everything except the results lives in this panel (owner, 3 Dec 2026): it can be hidden for more room. */}
        <aside id="finder-side" className="finder-side" aria-label="Search and saving" hidden={!sideOpen}>
          {/* Used every time: file + Start, the matches filter, Google Sheet, download. Less used: behind "More". One-time
              setup: the Settings popup (owner, 3 Dec 2026 15:14). */}
          <section className="side-section side-static">
            <div className="side-title">
              <strong>{offers ? "Supplier offer file" : "Supplier file"}</strong>
              <span className={`side-dot ${extVersion || serverSearch ? "ok" : "warn"}`} title={extVersion ? `Chrome extension v${extVersion} connected` : "Chrome extension not found"}>
                {extVersion ? `extension v${extVersion}` : serverSearch ? "server" : "no extension"}
              </span>
            </div>
          {source ? (
                <div className="source-card amazon-source-card">
                  <div className="source-file-icon" aria-hidden="true">
                    {source.fileKind === "xlsx" ? <FileSpreadsheet size={19} /> : <FileText size={19} />}
                  </div>
                  <div className="source-file-copy">
                    <strong title={source.fileName}>{source.fileName}</strong>
                    <span>{source.rows.length} data {source.rows.length === 1 ? "row" : "rows"} · header on row {source.headerRowNumber ?? "not detected"}</span>
                  </div>
                  <span className="ready-check" aria-label="File ready"><Check size={15} /></span>
                  <button type="button" className="icon-button remove-file" onClick={clearFile} disabled={isRunning} aria-label="Remove uploaded file" title="Remove file">
                    <X size={17} />
                  </button>
                </div>
              ) : (
                <div
                  className={`upload-dropzone${isDragging ? " is-dragging" : ""}${isParsing || isRunning ? " is-disabled" : ""}`}
                  onDragEnter={(event) => {
                    event.preventDefault();
                    if (!isParsing && !isRunning) setIsDragging(true);
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    setIsDragging(false);
                    if (!isParsing && !isRunning) {
                      const file = event.dataTransfer.files.item(0);
                      if (file) void handleFile(file);
                    }
                  }}
                >
                  <input
                    ref={inputRef}
                    id="amazon-spreadsheet-file"
                    className="visually-hidden"
                    type="file"
                    accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.item(0);
                      if (file) void handleFile(file);
                    }}
                    disabled={isParsing || isRunning}
                  />
                  <span className="upload-icon" aria-hidden="true">{isParsing ? <span className="spinner" /> : <Upload size={20} />}</span>
                  <div className="upload-copy">
                    <p className="upload-title">{isParsing ? "Reading your file…" : "Drop your file here"}</p>
                    <p className="upload-description">or <label htmlFor="amazon-spreadsheet-file">browse to upload</label></p>
                  </div>
                  <span className="upload-format-note">.xlsx or .csv · up to 5 MB</span>
                </div>
              )}
            {offers ? (
              <label className="side-sub offer-site">
                <span title="Shown on the Shortlisted page and in its Supplier filter">Supplier&apos;s name</span>
                <input type="text" id="supplier-name" key={`n:${supplierName}`} placeholder="e.g. Regal Wholesale" maxLength={80} defaultValue={supplierName}
                  onBlur={(e) => keepSupplierName(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") keepSupplierName(e.currentTarget.value); }} />
                {supplierName ? <small className="ok-text">✔ Shown on the Shortlisted page. Remembered for this supplier&apos;s files.</small> : source ? <small className="warn-text">Needed before you can shortlist: whose file is this?</small> : null}
              </label>
            ) : null}
            {offers ? (
              <label className="side-sub offer-site">
                <span title="Products without a photo are looked up there (supplier code, EAN, then title), 4 at a time, while you work. Photos found are kept. Sites that need a login are skipped.">Supplier&apos;s product search link</span>
                <input type="url" key={supplierSite} placeholder="https://www.supplier.co.uk/search?q=soap" defaultValue={supplierSite} disabled={isRunning}
                  onBlur={(e) => keepSupplierSite(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") keepSupplierSite(e.currentTarget.value); }}
                  onPaste={(e) => { const box = e.currentTarget; window.setTimeout(() => keepSupplierSite(box.value), 0); }} />
                {supplierSearch ? (
                  <small className="ok-text">✔ Product links and missing photos use {siteHost(supplierSite)}. Remembered for this supplier&apos;s files.</small>
                ) : supplierSite.trim() ? (
                  <small className="warn-text">{siteHost(supplierSite) ? "This is not a search address, so products get no link to this website. " : "This is not a web address. "}Search any product on the supplier&apos;s website, then copy the address from the top of the browser and paste it here.</small>
                ) : (
                  <small>Search any product on the supplier&apos;s website, then paste that page&apos;s address here: every product gets a link to the website, and missing photos are taken from it.</small>
                )}
                {photoNote ? <small className={/^No photos/.test(photoNote) ? "warn-text" : ""} role="status">{photoNote}</small> : null}
              </label>
            ) : null}
            <SavedFiles page={offers ? "offers" : "amazon"} refreshKey={filesTick} activeId={fileId} onOpen={(f) => void openSavedFile(f)} disabled={isRunning || isParsing} />
            {repeatedRows > 0 ? (
              <p className="side-muted" title="Rows with the same EAN, title, size, pack, brand and cost are shown as one product with all its listings">{fileProducts.length} products: {repeatedRows} repeated row{repeatedRows === 1 ? "" : "s"} joined.</p>
            ) : null}
            {unknownSizes.length ? (
              <p className="side-muted warn-text" title={unknownSizes.join(" · ")}>Size not understood on {unknownSizes.length} kind{unknownSizes.length === 1 ? "" : "s"} of row ({unknownSizes.slice(0, 4).join(", ")}{unknownSizes.length > 4 ? "…" : ""}): those products are matched by title and brand only.</p>
            ) : null}
            {source && mapping && !offers ? (
              <details className="side-sub">
                <summary>Columns ({source.rows.length} rows)</summary>
            <div className="amazon-column-grid">
              <ColumnSelect field="ean" label="EAN / barcode" required={!offers} source={source} value={mapping.ean} onChange={updateMapping} />
              <ColumnSelect field="title" label="Product title" required={offers} source={source} value={mapping.title} onChange={updateMapping} />
              <ColumnSelect field="brand" label="Brand" source={source} value={mapping.brand} onChange={updateMapping} />
              <ColumnSelect field="variant" label="Variant" source={source} value={mapping.variant} onChange={updateMapping} />
              <ColumnSelect field="size" label="Size" required={offers} source={source} value={mapping.size} onChange={updateMapping} />
              <ColumnSelect field="pack" label="Pack" required={offers} source={source} value={mapping.pack} onChange={updateMapping} />
              <ColumnSelect field="image" label="Regal/source image" source={source} value={mapping.image} onChange={updateMapping} />
              <ColumnSelect field="cost" label={offers ? "Price" : "Unit cost (optional)"} required={offers} source={source} value={mapping.cost ?? null} onChange={updateMapping} />
              {offers ? (
                <label className="amazon-column-field">
                  <span>The price is *</span>
                  <select value={mapping.costIs ?? "pack"} onChange={(e) => setMapping({ ...mapping, costIs: e.target.value === "unit" ? "unit" : "pack" })}>
                    <option value="unit">per unit (one item)</option>
                    <option value="pack">per case (the whole Pack)</option>
                  </select>
                </label>
              ) : null}
            </div>
                <InfoColumns source={source} info={mapping.info ?? []} onChange={setInfoColumns} />
              </details>
            ) : null}
            {isRunning ? (
              <button type="button" className="secondary-button side-wide" onClick={stopByHand} disabled={stopAsked}>{stopAsked ? "Stopping…" : "Stop"}</button>
            ) : (
              <>
              {source && !canResume ? (
                <details className="side-sub search-options" open={!!(optStartRow || optEndRow || optForce || optRefresh)}>
                  <summary>Search options{optStartRow || optEndRow || optForce || optRefresh ? " (on)" : ""}</summary>
                  <div className="search-range">
                    <label>From product <input type="number" min={1} max={fileProducts.length || undefined} placeholder="1" value={optStartRow} onChange={(e) => setOptStartRow(e.target.value)} /></label>
                    <label>to <input type="number" min={1} max={fileProducts.length || undefined} placeholder={String(fileProducts.length || "last")} value={optEndRow} onChange={(e) => setOptEndRow(e.target.value)} /></label>
                  </div>
                  {rangeEnd < rangeStart ? <small className="warn-text">The end is before the start: the search goes to the last product.</small> : null}
                  <label><input type="checkbox" checked={optForce} onChange={(e) => setOptForce(e.target.checked)} /> Search again products searched before (fresh prices)</label>
                  <label><input type="checkbox" checked={optRefresh} disabled={optForce} onChange={(e) => setOptRefresh(e.target.checked)} /> Refresh results older than
                    <input type="number" min={0} value={optRefreshDays} disabled={optForce || !optRefresh} onChange={(e) => setOptRefreshDays(e.target.value)} /> days</label>
                </details>
              ) : null}
              <button type="button" className="primary-button start-button side-wide" onClick={() => { const resume = canResume; setCanResume(false); void startMatching(undefined, undefined, { resume }); }} disabled={!source || isParsing || !!savedLoading || (offers && !!mapping && toChoose(mapping).length > 0) || (queueSize === 0 && !offers)}
                title={canResume ? "Carry on with the file: products already searched are shown from the saved results, only the rest are searched" : undefined}>
                {canResume ? `Resume search (${results.filter((r) => !hiddenRows.has(r.rowNumber) && (r.status === "pending" || /not searched/i.test(r.message || ""))).length} left)`
                  : resume && !resume.left && !optStartRow && !optEndRow && !optForce && !optRefresh ? "Start search · nothing left to search"
                  : resume?.next && !optStartRow && !optEndRow && !optForce && !optRefresh ? `Start search · ${resume.left.toLocaleString("en-GB")} left`
                  : `Start search${source && queueSize > 0 ? ` · products ${rangeStart}–${rangeEnd >= rangeStart ? rangeEnd : fileProducts.length}${optForce ? " · all fresh" : optRefresh ? ` · refresh > ${optRefreshDays || 0} days` : ""}` : ""}`} <ArrowRight size={17} />
              </button>
              </>
            )}
            {teammates.length || (isRunning && myBlock) ? (
              <div className="team-box" role="status">
                <b>Searching this file now</b>
                {isRunning && myBlock ? <span><i className="is-me" />You: products {myBlock.from}–{myBlock.to}</span> : null}
                {teammates.map((x) => <span key={`${x.name}-${x.from}`}><i />{x.name}: products {x.from}–{x.to} · {x.done} of {x.total} done</span>)}
                {teammates.length ? <small>{isRunning ? "Everyone gets other products. Their results show here after about 15 seconds." : "Press Start search to help: you get the next free products."}</small> : null}
              </div>
            ) : null}
            {!extVersion && !serverSearch ? <p className="side-muted warn-text">Install the Product Finder Chrome extension, then reload this page.</p> : null}
            {orphanRun && !isRunning ? (
              <p className="side-muted warn-text" role="status">
                The Chrome extension is still running a search started before this page was reloaded ({orphanRun.done} of {orphanRun.total}).{" "}
                {orphanRun.stopping ? "Stopping…" : <button type="button" className="pc-linkbtn" onClick={() => window.postMessage({ source: "finder-page", type: "FINDER_STOP" }, window.location.origin)}>Stop it</button>}
              </p>
            ) : null}
            {savedLoading && hasRun ? <p className="side-line" role="status" title="Saved results load in the background, the page you are on first; Start is ready when they are in">Loading saved results · {savedLoading.done} of {savedLoading.total}</p> : null}
            {savedNote && !isRunning && !hasRun ? <p className="side-muted resume-note" role="status">{savedNote}</p> : null}
            {resume && !isRunning ? (
              <p className="side-muted resume-note" role="status">
                <b>{resume.done.toLocaleString("en-GB")} products searched already</b>, their results are shown.{" "}
                {resume.left ? <><b>{resume.left.toLocaleString("en-GB")} not searched yet</b>: Start search does only these, from product {resume.next}.</> : "Nothing is left to search."}
                {resume.skipped ? <> {resume.skipped.toLocaleString("en-GB")} {resume.skipped === 1 ? "is" : "are"} not on the supplier&apos;s website: skipped.</> : null}
              </p>
            ) : null}
            {errorMessage ? <p className="inline-error" role="alert">{errorMessage}</p> : null}
            {!serverSearch && !isRunning && extStatus ? <p className="side-muted" role="status"><b>{extStatus}</b></p> : null}
            {!serverSearch && skippedBefore ? <p className="side-muted">{skippedBefore} product(s) searched before with the same EAN, title, size, pack and brand: saved results shown, not searched again. Use Search again on a product for fresh prices.</p> : null}
            {checkedNote ? <p className="side-muted warn-text">{checkedNote}</p> : null}
            {extVersion && versionAtLeast(extVersion, "1.8.9") && !versionAtLeast(extVersion, "1.8.10") ? <p className="side-muted warn-text">New Chrome extension 1.8.10: it also reads the monthly sales on Amazon&apos;s product pages, free, so Keepa has fewer listings to fill. Unzip it over the old folder, press Reload in chrome://extensions, then reload this page.</p> : null}
            {extVersion && versionAtLeast(extVersion, "1.8.8") && !versionAtLeast(extVersion, "1.8.9") ? <p className="side-muted warn-text" role="alert">Update the Chrome extension to 1.8.10: Start now stops a search still running in the Amazon tab from before (it was mixing its products into the new search: &quot;147 of 101&quot;). Unzip the new Product Finder over the old folder, press Reload in chrome://extensions, then reload this page.</p> : null}
            {extVersion && versionAtLeast(extVersion, "1.6.8") && !versionAtLeast(extVersion, "1.8.8") ? <p className="side-muted warn-text" role="alert">Update the Chrome extension to 1.8.10: it reads the pack count from the product page (Number of items and “About this item”) when a title doesn’t make it clear, restarts a stuck search by itself and reads sizes from product pages when a title has none. Install the new Product Finder zip, press Reload in chrome://extensions, then reload this page.</p> : null}
            {extVersion && !versionAtLeast(extVersion, "1.6.8") ? <p className="side-muted warn-text" role="alert">Brands can&apos;t be checked: the Chrome extension is v{extVersion}. Install the latest Product Finder extension (1.8.0), reload it in chrome://extensions, then reload this page. Until then no listing is counted as profitable.</p> : null}
          </section>

          {hasRun ? (
            <section className="side-section side-static">
              <strong className="side-label">Matches in every product</strong>
              <div className="pc-seg pc-seg-full" role="group" aria-label="Matches shown in every product">
                <button type="button" aria-pressed={bestOnly} onClick={() => changeListingFilter("best")} title="Lists only the products with a listing that passes all the rules, highest sales first">Best ({bestRows.length})</button>
                <button type="button" aria-pressed={listingFilter === "profitable"} onClick={() => changeListingFilter("profitable")}>Profitable</button>
                <button type="button" aria-pressed={listingFilter === "all"} onClick={() => changeListingFilter("all")}>All</button>
                <button type="button" aria-pressed={amazonOnly} onClick={() => changeListingFilter("amazon")} title="Lists only the products with a match that Amazon itself sells">Sold by Amazon ({amazonRows.size})</button>
              </div>
              <span className="side-muted">{results.filter((r, i) => r.status !== "pending" && profitableFlags[i]).length} of {results.length} products have a profitable match ({gbp(minProfitOf(profitSettings))}+ gross profit)</span>
              {hiddenRows.size || siteLeft ? (
                <p className="side-muted" role="status"><b>{siteHost(supplierSite) || "regalsales.co.uk"}:</b> {hiddenRows.size} product{hiddenRows.size === 1 ? " is" : "s are"} not on the website: skipped and not in the list.{" "}
                  {hiddenRows.size ? <button type="button" className="pc-linkbtn" onClick={() => { setShowHidden(!showHidden); setPage(0); }}>{showHidden ? "Back to the list" : "Show them"}</button> : null}
                  {siteLeft ? ` ${siteLeft} EAN${siteLeft === 1 ? "" : "s"} still to check, about ${siteLeft * 10 < 5400 ? `${Math.max(1, Math.round(siteLeft / 6))} min` : `${Math.round(siteLeft / 360)} hours`} (10 seconds each) while this page is open.` : ""}</p>
              ) : null}
              <strong className="side-label">Rules for Best and Good</strong>
              <RuleLimits s={profitSettings} onChange={updateProfitSettings} />
              <SalesStatus asins={salesList} />
              <strong className="side-label">Shortlist</strong>
              <SheetSaver needSupplier={offers && !supplierName} entries={() => shortlistEntries(results, source, profitSettings, regalCosts, regalSheet, uploadedFile?.name || source?.fileName || "", offers, offers ? siteHost(supplierSite) : "", offers ? supplierName : "", supplierCodeOf, (row) => filePosition.get(row) ?? row)}
                marks={shortMarks} onShortlisted={loadShortMarks} savedKeys={savedKeys} onSaved={(keys) => { markSaved(keys); noteReviewed(keys); }}
                anyTicked={results.some((r) => !!r.selectedCandidateKeys?.length)} onClearTicks={clearTicks} onDone={untick}
                onRemoved={unmarkSaved} scriptOld={sheetScriptOld} updateReady={sheetUpdateReady}
                cfg={sheetCfg} onOpenSettings={() => setSettingsOpen(true)} />
              <button type="button" className="secondary-button export-button side-wide" onClick={() => downloadSelected(results, uploadedFile?.name ?? source?.fileName ?? "amazon-matches", profitSettings, regalCosts)} disabled={!selectedTotal}>
                <Download size={15} aria-hidden="true" /> Download ticked ({selectedTotal})
              </button>
            </section>
          ) : null}

          <details className="side-section side-more">
            <summary>More</summary>
            <button type="button" className="text-button side-linkbtn" onClick={() => setSingleOpen((v) => !v)} aria-expanded={singleOpen}>
              {singleOpen ? "Hide: search one product" : "Search one product"}
            </button>
            {singleOpen ? <AmazonSingleItemTest onRun={runSingleItem} disabled={isRunning} extensionReady={!!extVersion || serverSearch} /> : null}
            {singleOpen && singleNote ? <p className={`side-muted${/No EAN/.test(singleNote) ? " warn-text" : ""}`} role="status">{singleNote}</p> : null}
            {hasRun ? (
              <>
                <button type="button" className="text-button side-linkbtn" onClick={() => downloadResults(results, uploadedFile?.name ?? source?.fileName ?? "amazon-matches")} disabled={!results.length}>
                  Download all results (CSV)
                </button>
                <button type="button" className="text-button side-linkbtn" onClick={() => downloadSupplierPhotos(results, uploadedFile?.name ?? source?.fileName ?? "supplier")}>
                  Supplier file with photos ({results.filter((r) => r.supplierImageFrom).length} found)
                </button>
              </>
            ) : null}
            {versionAtLeast(extVersion, "1.7.0") ? (
              <details className="ext-log" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) { setExtLog([]); window.postMessage({ source: "finder-page", type: "FINDER_LOG", since: Date.now() - 86400000 }, window.location.origin); } }}>
                <summary>Extension log (last 24 h)</summary>
                <pre>{extLog.length ? extLog.map((l) => `${new Date(l.t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" })}  ${l.m}`).join("\n") : "Nothing logged."}</pre>
              </details>
            ) : null}
            <label className="side-link">
              <Upload size={13} aria-hidden="true" /> Open a results file (.json)
              <input type="file" accept=".json,application/json" style={{ display: "none" }} onChange={openResultsFile} disabled={isRunning} />
            </label>
          </details>
          {/* AI status at the end of the panel, one line each (owner, 23 Dec 2026: the panel must not grow and shrink while the
              AI works, so the Google Sheet button stays put); the full text is in the tooltip */}
          {aiNote || aiOn?.enabled || aiOn?.today.length || sellerNote ? (
            <section className="side-section side-static side-ai">
              {sellerNote ? <p className="side-line" role="status" title={sellerNote}>{sellerNote.replace(/^Reading Amazon product pages for brand, seller and pack count: (\d+) of (\d+).*/, "Reading product pages · $1 of $2")}</p> : null}
              {aiNote && !aiPaused ? <p className={`side-line${/^AI (title reader: (?!last read)|paused)/.test(aiNote) ? " warn-text" : ""}`} role="status" title={aiNote}>{aiShort(aiNote)}</p> : null}
              {aiOn?.enabled ? <p className="side-line" role="status" title="The AI reads titles whose pack count is not clear, only on the page you look at. Paused: the title rules work alone, and no AI is used in this browser."><b>AI title reader:</b> {aiPaused ? "paused by you." : "on."} <button type="button" className="pc-linkbtn" onClick={() => pauseAi(!aiPaused)}>{aiPaused ? "Carry on" : "Pause"}</button></p> : null}
              {aiOn?.today.length ? <p className="side-line side-muted" title={`AI requests today (counted on the server, all users): ${aiOn.today.map((u) => `${u.provider} ${u.listings} titles in ${u.requests} requests (${Math.round((u.input + u.output) / 1000)}k tokens)`).join(" · ")}`}>AI today: {aiOn.today.map((u) => `${u.provider} ${u.listings}`).join(" · ")} titles</p> : null}
            </section>
          ) : null}
        </aside>

        <section className="finder-main" aria-label="Search results">
          {savedLoading && !hasRun ? (
            <div className="saved-loading" role="status">
              <span className="spinner" aria-hidden="true" />
              <div><strong>Loading the saved search results…</strong>
                <span>Checking which of {savedLoading.total} products were searched before. Nothing is searched on Amazon.</span></div>
            </div>
          ) : null}
          {headerAsk ? (
            <HeaderRowStep fileName={headerAsk.file.name} preview={headerAsk.parsed.preview ?? []} detected={headerAsk.parsed.headerRowNumber}
              busy={isParsing} onUse={(row, noHeader) => void applyHeaderRow(row, noHeader)} onCancel={() => setHeaderAsk(null)} />
          ) : null}
          {offers && source && mapping ? (
            // folded away once results are shown or loading (owner, 24 Dec 2026: Load file should show the results, not the setup)
            <details className="offer-columns-fold" open={!hasRun && !savedLoading}>
            <summary>Match your columns</summary>
            <section className="offer-columns" aria-label="Match your columns">
              <div className="offer-columns-head">
                {toChoose(mapping).length ? (
                  <span className="columns-todo" role="status">Still to choose: <b>{toChoose(mapping).join(", ")}</b>. Results of products searched before then show by themselves.{" "}
                    {mapping.title === null || mapping.size === null || mapping.pack === null || mapping.ean === NOT_CHOSEN ? (
                      <button type="button" className="pc-small-btn" onClick={fillAllButPrice} title="Fills title, size, pack, EAN and brand from the column names. Check them. The cost is always yours to choose.">Fill all but the price</button>
                    ) : null}</span>
                ) : <span className="columns-ok">{columnsFrom === "remembered" ? "✔ Your columns from last time (a file with the same column names)." : columnsFrom === "regal" ? "✔ Regal layout: columns picked for you." : "✔ Columns chosen and remembered for this file."} Change any of them here.</span>}
                <span>For each field, pick the column of <b>{uploadedFile?.name || source.fileName}</b> that holds it. * = required; a required field your file doesn&apos;t have can be typed in the table below.</span>
              </div>
              <div className="amazon-column-grid offer-column-grid">
                <ColumnSelect ask field="title" label="Product title" required source={source} value={mapping.title} onChange={updateMapping} noneLabel="Not in my file (type it below)" />
                <ColumnSelect ask field="cost" label="Cost price" required source={source} value={mapping.cost ?? null} onChange={updateMapping} noneLabel="Not in my file (type it below)" />
                <label className="amazon-column-field">
                  <span>The cost is *</span>
                  <select className={mapping.cost !== null && !mapping.costIs ? "column-open" : undefined} value={mapping.costIs ?? ""} onChange={(e) => { if (e.target.value) applyMapping(source, { ...mapping, costIs: e.target.value === "pack" ? "pack" : "unit" }); }}>
                    <option value="">Choose…</option>
                    <option value="unit">per unit (one item)</option>
                    <option value="pack">per case (the whole Pack)</option>
                  </select>
                </label>
                <ColumnSelect ask field="size" label="Size" required source={source} value={mapping.size} onChange={updateMapping} noneLabel="Not in my file (type it below)" />
                <ColumnSelect ask field="pack" label="Pack (case qty)" required source={source} value={mapping.pack} onChange={updateMapping} noneLabel="Not in my file (type it below)" />
                <ColumnSelect ask field="ean" label="EAN / barcode" required source={source} value={mapping.ean} onChange={updateMapping} />
                <ColumnSelect field="brand" label="Brand (else read from the title)" source={source} value={mapping.brand} onChange={updateMapping} />
                <ColumnSelect field="image" label="Photo" source={source} value={mapping.image} onChange={updateMapping} />
                <ColumnSelect field="weight" label="Weight of the whole pack (kg)" source={source} value={mapping.weight === NOT_IN_FILE ? null : mapping.weight ?? null} onChange={(f, v) => updateMapping(f, v ?? NOT_IN_FILE)} />
              </div>
              <InfoColumns source={source} info={mapping.info ?? []} onChange={setInfoColumns} />
            </section>
            </details>
          ) : null}
          {offers && source && mapping && !toChoose(mapping).length ? (
            <OfferTable source={source} mapping={mapping} open={(!hasRun && !savedLoading) || offerMissing(source, mapping) > 0} disabled={isRunning}
              onCell={setOfferCell} onFillAll={fillOfferColumn} />
          ) : null}
          {isRunning ? (
            <div className="finder-progress" role="status" aria-live="polite">
              <Clock3 size={15} aria-hidden="true" />
              <strong>{stopAsked ? "Stopping…" : progress.completed < progress.total ? `Product ${progress.completed + 1} of ${progress.total}` : `${progress.completed} of ${progress.total}`}</strong>
              <span className="finder-progress-text">{progress.completed} done · {Math.max(0, progress.total - progress.completed)} left{skippedBefore ? ` · ${skippedBefore} from earlier searches` : ""}{againQueue.length ? ` · ${againQueue.length} to search again after this product` : ""}</span>
              <span className="finder-progress-text">{!serverSearch ? (progress.activeProducts[0]?.title ? `Now: ${progress.activeProducts[0].title}${extActivity?.step ? ` · step ${extActivity.step}` : ""}${extActivity?.text ? ` · ${extActivity.text}` : ""}` : extStatus) : (activeProgressLabel || "Preparing")}</span>
              {!serverSearch ? <Heartbeat at={lastNewsAt} stopping={stopAsked} /> : null}
              <span className="finder-progress-track" title={`${progress.completed} of ${progress.total} products searched; the striped part is the product being searched now`}>
                <span style={{ width: `${progress.total ? (progress.completed / progress.total) * 100 : 0}%` }} />
                {progress.completed < progress.total && !stopAsked ? <span className="finder-progress-now" style={{ width: `${Math.max(4, 100 / Math.max(1, progress.total))}%` }} /> : null}
              </span>
              <button type="button" className="pc-small-btn" onClick={stopByHand} disabled={stopAsked}>{stopAsked ? "Stopping…" : "Stop"}</button>
            </div>
          ) : null}
          {hasRun ? (
            <>
              <div className="finder-main-head">
                <h1>Results</h1>
                <span>{results.length} {results.length === 1 ? "product" : "products"}{uploadedFile ? ` · ${uploadedFile.name}` : source ? ` · ${source.fileName}` : ""}</span>
                <span>{results.filter((r) => wasSearched(r) && !hiddenRows.has(r.rowNumber)).length} searched · {notFoundCount} without a match · {selectedTotal} ticked</span>
                {lastSearchedPos > 1 && lastSearchedPos !== reviewedPos ? (
                  <button type="button" className="pc-small-btn" onClick={() => jumpTo(lastSearchedPos)} title="The product searched most recently">
                    Jump to last searched (product {lastSearchedPos})
                  </button>
                ) : null}
                {reviewedPos ? (
                  <button type="button" className="pc-small-btn" onClick={() => jumpTo(reviewedPos)} title="The product of your last save to the Google Sheet from this file">
                    Jump to last saved to sheet (product {reviewedPos})
                  </button>
                ) : null}
                <JumpBox find={findProducts} onGo={(h) => { jumpTo(h.pos, !h.asin); if (h.asin) setFocusListing({ row: h.row, asin: h.asin, at: Date.now() }); }} />
                <label className="pc-order" title="Which products come first. Their numbers stay the numbers in your file.">Order
                  <select value={productOrder} onChange={(e) => changeOrder(e.target.value as ProductOrder)}>
                    <option value="file">As in the file</option>
                    <option value="profitable">Profitable first, then the others</option>
                    <option value="highest">Highest profit first</option>
                    <option value="month">Highest profit a month first</option>
                  </select>
                  {sorting ? <small role="status">Sorting…</small> : null}
                  {productOrder !== "file" && orderRank && !sorting ? <button type="button" className="pc-small-btn" title="Order the products again with the prices, brands and packs as they are now" onClick={() => changeOrder(productOrder)}>Sort again</button> : null}
                </label>
              </div>
              {pager}
              {showHidden ? <p className="pc-only-note" role="status">Only the {hiddenRows.size} product{hiddenRows.size === 1 ? "" : "s"} not on the supplier&apos;s website. They are skipped everywhere else. <button type="button" className="pc-linkbtn" onClick={() => { setShowHidden(false); setPage(0); }}>Back to the list</button></p> : null}
              {bestOnly && !showHidden ? <p className="pc-only-note" role="status">{bestRows.length ? `Only the ${bestRows.length} product${bestRows.length === 1 ? "" : "s"} with a listing that passes all the rules, highest sales first.` : "No listing passes all the rules yet. Sales may still be coming in."} <button type="button" className="pc-linkbtn" onClick={() => changeListingFilter("all")}>Show all {results.length}</button></p> : null}
              {amazonOnly && !showHidden ? <p className="pc-only-note" role="status">{amazonRows.size ? `Only the ${amazonRows.size} product${amazonRows.size === 1 ? "" : "s"} with a match that Amazon itself sells.` : "No product here has a match that Amazon itself sells. Only listings whose Amazon page was read can be counted."} <button type="button" className="pc-linkbtn" onClick={() => changeListingFilter("all")}>Show all {results.length}</button></p> : null}
              <div className="amazon-results-list">
              {visibleResults.map((result, i) => {
                const resultIndex = pageNow * PAGE_SIZE + i;
                const row = result.rowNumber;
                return (
                <ProductCard
                  key={`${result.key}-${result.rowNumber}-${listingFilter}`}
                  globals={cardGlobals}
                  result={result}
                  info={infoByRow.get(row)} earlyPhoto={photosReady.get(result.key)} shortMarks={shortMarks}
                  focusAsin={focusListing?.row === row ? focusListing.asin : undefined} focusAt={focusListing?.row === row ? focusListing.at : undefined}
                  onWeight={(kg) => live.current.typeWeight(result, kg)}
                  supplierSearch={offers ? supplierSearch : ""} supplierCode={supplierCodeOf(row)}
                  profit={profitSettings}
                  sup={supplierCostFor(result, regalCosts, profitSettings)}
                  defaultFilter={listingFilter}
                  extensionReady={!!extVersion}
                  onFetchDetails={(a) => live.current.fetchListingDetails(a)}
                  onToggle={(key) => live.current.toggleSelected(row, key)}
                  onToggleAll={(keys, select) => live.current.setSelected(row, keys, select)}
                  onOverride={(key, patch) => live.current.setListingOverride(row, key, patch)}
                  onAddOther={(o, units, price, fee) => live.current.addOtherAsMatch(row, o, units, price, fee)}
                  listingSort={sortBy} onListingSort={(v) => live.current.changeSort(v)}
                  onKeepListing={(b) => live.current.reviewBrand(b, brandOf(result), "allow")}
                  onConfirmBrand={(asin) => live.current.saveSellerInfo({ [asin]: { sellerChecked: true, brand: brandOf(result), soldBy: "", offers: 0 } })}
                  onRemoveAdded={(asin) => live.current.removeAddedMatch(row, asin)}
                  onMove={(asin, to, sizeText) => live.current.moveListing(row, asin, to, sizeText)}
                  savedKeys={savedKeys}
                  onSearchAgain={() => live.current.searchAgain(row)}
                  busy={isRunning}
                  position={filePosition.get(result.rowNumber) ?? resultIndex + 1}
                  total={fileProducts.length || results.length}
                  activity={isRunning && result.status === "pending" && extActivity && extActivity.row === result.rowNumber ? extActivity : undefined}
                  queueAhead={queueAheadOf.get(result.rowNumber)} teamNote={teamNoteFor(result)}
                  queued={againQueue.includes(result.rowNumber)}
                  onPriceOk={(asin, ok) => live.current.markPrice(result, asin, ok)}
                  onRemoveShort={(id) => live.current.removeShort(id)}
                  onCheckBrands={(a) => live.current.checkBrands(a)}
                  onReadPages={(a) => live.current.readOtherPages(a)} onCheckPack={(a) => live.current.checkPacks(a)}
                  onPhotoNow={offers && supplierSite.trim() ? () => live.current.photoNow(result) : undefined}
                  onSetImage={(url) => live.current.setResults((cur) => cur.map((r) => ((realEan(result.ean) ? r.ean === result.ean : r.key === result.key) && !r.regalImageUrl ? { ...r, regalImageUrl: url, supplierImageFrom: "link you pasted" } : r)))}
                />
                );
              })}
              </div>
              <div className="pc-bottom-bar">
                {pager}
                <button type="button" className="pc-small-btn" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>↑ Jump to top</button>
              </div>
            </>
          ) : (
            <div className="finder-empty">
              <span className="empty-icon"><ExternalLink size={18} /></span>
              <div>
                <strong>{offers ? "Your offer check will appear here" : "Your Amazon comparison will appear here"}</strong>
                <p>{offers ? "Add the supplier's offer file (.xlsx or .csv) in the panel and choose its columns. Products searched before show at once; Start search looks up the rest."
                  : "Add a supplier file in the panel and press Start search. To search one product, open More in the panel."}</p>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
