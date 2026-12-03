"use client";

import { useEffect, useRef, useState } from "react";
import React from "react";
import Link from "next/link";
import { ToolNavigation } from "@/components/tool-navigation";
import {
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
import { calculateProfit, DEFAULT_PROFIT_SETTINGS, parcelCosts, parcelWeight, parseCost, parsePounds, presetFor, PRESETS, type FeePreset, type ParcelWeight, type ProfitSettings } from "@/lib/profit";

import { AmazonSingleItemTest, type SingleItem } from "@/components/amazon-single-item-test";
import type {
  AmazonMatchResponse,
  AmazonMatchRow,
  AmazonMatchStatus,
  AmazonProductInput,
  AmazonSearchCandidate,
  AmazonOfferDetailsResponse,
} from "@/lib/amazon-types";
import type { ParsedSource } from "@/lib/types";
import { fallbackCategory } from "@/lib/amazon-categories";
import { getApiErrorMessage } from "@/lib/amazon-api-errors";
import { verifyAmazonCandidates, updateAmazonTitleMatch } from "@/lib/amazon-visual-matching";
import { normalizeEan, parseSpreadsheet } from "@/lib/spreadsheet";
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

const MAX_PRODUCTS_PER_RUN = 1000; // owner, 1 Dec 2026: 500 to 1,000+ products per run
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

function cell(row: string[], index: number | null): string {
  return index === null ? "" : (row[index] ?? "").trim();
}

function cleanSupplierText(value: string): string {
  return value.replace(/\^+/g, "").replace(/\s+/g, " ").trim();
}

function mappedProducts(source: ParsedSource, mapping: ColumnMapping): MappedProduct[] {
  return source.rows.map((row, index) => {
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
      weightKg: cell(row, mapping.weight ?? null).slice(0, 20),
      costIsUnit: mapping.cost !== null && /unit|piece/i.test(source.headers[mapping.cost] ?? ""),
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
}

function uniqueProducts(products: MappedProduct[]): MappedProduct[] {
  const unique = new Map<string, MappedProduct>();
  for (const product of products) {
    if (!product.ean && !product.title) continue;
    if (!unique.has(product.key)) unique.set(product.key, product);
  }
  return Array.from(unique.values());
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
      <span className="amazon-image-label" style={{ fontSize: "10px", color: "#64748b", marginTop: "4px", display: "block", textAlign: "center" }}>{hasImageError ? "Image unavailable" : label}</span>
    </div>
  );
}

type AgentCandidate = { asin: string; title: string; url: string; image: string; price: string; priceSource?: string;
  titleHit?: number; packCount?: number; searchedBy: string; fromMoreResults?: boolean; sponsored?: boolean;
  category?: string; categorySource?: string; imageLarge?: string; buyBox?: string };
type AgentResult = { row: number; title: string; size: string; pack: string; ean: string; image: string; brand: string;
  status: string; message: string; sizeChecked?: boolean; candidates: AgentCandidate[];
  searches: Array<{ stage: string; query: string; pages: number; amazonNoResults: boolean; listings: number; brandAndSizeMatches: number }> };

// Results of agent/amazon_search_runner (run by Claude in the user's own browser) -> the same table.
function agentResultsToRows(data: unknown): AmazonMatchRow[] {
  const list = (Array.isArray(data) ? data : (data as { results?: unknown[] })?.results) as AgentResult[] | undefined;
  if (!Array.isArray(list)) throw new Error("expected a list of products");
  return list.map((r, index) => {
    const candidates: AmazonSearchCandidate[] = (r.candidates ?? []).map((c) => ({
      asin: c.asin, title: c.title, amazonTitle: c.title, imageUrl: c.image, productUrl: c.url, price: c.price,
      tier: (c.titleHit ?? 0) >= 0.66 ? "high" : "low", reason: "", titleScore: c.titleHit ?? 0, eanMatch: false,
      brandMatch: true, sizeMatch: true, amazonPackCount: c.packCount, searchedBy: `agent:${c.searchedBy}`,
      fromMoreResults: c.fromMoreResults, titleHit: c.titleHit, priceSource: c.priceSource, packCount: c.packCount,
      category: c.category, categorySource: c.categorySource, imageLarge: c.imageLarge, buyBox: c.buyBox,
    }));
    const used = (r.searches ?? []).filter((s) => s.brandAndSizeMatches > 0).map((s) => `agent:${s.stage}`);
    return {
      ean: r.ean ?? "", title: r.title ?? "", brand: r.brand ?? "", variant: "", size: r.size ?? "", pack: String(r.pack ?? ""),
      regalImageUrl: r.image ?? "", rowNumber: r.row ?? index + 2, key: `agent-${r.row ?? index}`, cost: (r as { cost?: string }).cost ?? "",
      status: candidates.length ? (candidates.some((c) => c.tier === "high") ? "high" : "low") : r.status === "blocked" ? "blocked" : "not-found",
      message: r.message ?? "", bestCandidate: candidates[0] ?? null, candidates, decision: null,
      scannedCandidateCount: (r.searches ?? []).reduce((sum, s) => sum + (s.listings ?? 0), 0),
      option: used.join(" + "), searchedQueries: r.searches, sizeChecked: r.sizeChecked,
    };
  });
}

const candidateKeyOf = (candidate: AmazonSearchCandidate) => candidate.asin || candidate.productUrl || candidate.title;

// Only listings whose title has the supplier brand AND size (owner, 1 Dec 2026). Pack differences stay.
function brandAndSizeMatches(result: AmazonMatchRow): AmazonSearchCandidate[] {
  const options = result.candidates.length ? result.candidates : result.bestCandidate ? [result.bestCandidate] : [];
  return options.filter((option) => option.brandMatch === true && option.sizeMatch === true);
}

function selectedListings(result: AmazonMatchRow): AmazonSearchCandidate[] {
  const keys = new Set(result.selectedCandidateKeys ?? []);
  return brandAndSizeMatches(result).filter((candidate) => keys.has(candidateKeyOf(candidate)));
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


// Missing or broken supplier photo (owner, 2 Dec 2026 14:08-14:10): first try the supplier again (Regal photo URL built
// from the Regal product code found by EAN), then the internet by EAN (Open Food / Beauty / Products / Pet Food Facts).
function imageLoads(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new window.Image();
    const timer = window.setTimeout(() => resolve(false), 15000);
    img.onload = () => { window.clearTimeout(timer); resolve(img.naturalWidth > 20); };
    img.onerror = () => { window.clearTimeout(timer); resolve(false); };
    img.src = imageSource(src);
  });
}

const OPEN_FACTS = ["world.openbeautyfacts.org", "world.openfoodfacts.org", "world.openproductsfacts.org", "world.openpetfoodfacts.org"];

async function findSupplierImage(result: AmazonMatchRow, regal: RegalCosts): Promise<{ url: string; from: string } | null> {
  if (result.regalImageUrl && (await imageLoads(result.regalImageUrl))) return null; // the file's own photo works
  const digits = String(result.ean || "").replace(/\D/g, "");
  const code = regal[digits.replace(/^0+/, "")]?.[1];
  if (code) {
    for (const n of [0, 1]) {
      const url = `https://regalsales.co.uk/product/image/mediumsmall/${code}_${n}.jpeg`;
      if (await imageLoads(url)) return { url, from: `supplier (Regal photo for code ${code})` };
    }
  }
  if (digits.length >= 8) {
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
const regalSearchUrl = (ean: string) => `https://regalsales.co.uk/search?q=${encodeURIComponent(ean)}`;

async function checkSupplierSite(ean: string, stopped: () => boolean): Promise<{ status: "found" | "missing" | "failed"; imageUrl: string; note: string }> {
  let failures = 0;
  while (!stopped()) {
    try {
      const r = await fetch("/api/lookup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ean }) });
      const d = (await r.json().catch(() => ({}))) as { result?: { status?: string; imageUrl?: string; title?: string }; error?: string; retryAfterSeconds?: number };
      if (r.status === 429) { await new Promise((res) => setTimeout(res, Math.max(1, d.retryAfterSeconds ?? 10) * 1000)); continue; }
      if (r.ok && d.result?.status === "matched") return { status: "found", imageUrl: d.result.imageUrl ?? "", note: d.result.title ?? "" };
      if (r.ok && d.result?.status === "not-found") return { status: "missing", imageUrl: "", note: "" };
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
interface SupplierCost { packPrice: number; pack: number; unit: number; source: string; unitKg?: number }

function supplierCostFor(result: AmazonMatchRow, regal: RegalCosts, s: ProfitSettings): SupplierCost {
  const filePack = parseInt(String(result.pack || "").replace(/\D/g, ""), 10) || 0;
  const own = parseCost(result.cost);
  // Weight of ONE piece: the file's Weight column holds the weight of the supplier pack (Regal: 9 x 0.17 kg = 1.53 kg),
  // so it is divided by the pack; else the Regal list's weight per piece.
  const fileKg = parseCost(result.weightKg);
  const regalKg = (Number.isFinite(fileKg) && fileKg > 0 ? fileKg / (filePack || 1) : 0) || regal[String(result.ean || "").replace(/\D/g, "").replace(/^0+/, "")]?.[4] || undefined;
  if (Number.isFinite(own) && own > 0) {
    const pack = filePack || 1;
    return (result.costIsUnit ?? s.costIs === "unit")
      ? { packPrice: own * pack, pack, unit: own, source: "your file (unit cost)", unitKg: regalKg }
      : { packPrice: own, pack, unit: own / pack, source: "your file (pack price)", unitKg: regalKg };
  }
  const hit = regal[String(result.ean || "").replace(/\D/g, "").replace(/^0+/, "")];
  if (hit) {
    const regalPack = hit[2] || 1;
    const casePrice = hit[3] || hit[0] * regalPack;
    const pack = filePack || regalPack;
    const unit = casePrice / regalPack;
    return { packPrice: pack === regalPack ? casePrice : unit * pack, pack, unit, source: `Regal ${hit[1]}`, unitKg: regalKg };
  }
  return { packPrice: NaN, pack: filePack || 1, unit: NaN, source: "no cost found" };
}

type ProfitCalc = ReturnType<typeof calculateProfit>;
interface ListingProfit {
  ok: boolean; calc: ProfitCalc | null; amazonPack: number; mode: "same" | "unit"; modeText: string;
  preset: FeePreset; presetFrom: string; listingPrice: number; weight: ParcelWeight;
}

function listingProfit(result: AmazonMatchRow, candidate: AmazonSearchCandidate, sup: SupplierCost, s: ProfitSettings): ListingProfit {
  const o = result.overrides?.[candidateKeyOf(candidate)] ?? {};
  const amazonPack = o.units && o.units > 0 ? o.units : candidate.packCount && candidate.packCount > 0 ? candidate.packCount : 1;
  const preset = (o.preset as FeePreset | undefined) ?? (candidate.category ? presetFor(candidate.category) : s.preset);
  const presetFrom = o.preset ? "chosen by you" : candidate.category ? `Amazon category: ${candidate.category}` : "default (no category read yet)";
  const listingPrice = o.price && o.price > 0 ? o.price : parsePounds(candidate.price);
  const same = amazonPack === sup.pack;
  const mode = same ? "same" : "unit";
  const modeText = same ? `Same pack (${amazonPack}): supplier pack price` : `Per unit: Amazon pack ${amazonPack}, supplier pack ${sup.pack}`;
  // Shipping and packaging at the FULL slab rate for the parcel's weight (owner, 3 Dec 2026 09:46): same pack = weight
  // of the pieces in the listing (0.1 kg x 6 = 0.6 kg); per unit = everything for ONE unit, so one unit's weight and
  // the slab rate for it (e.g. £2.07 + £0.12), never a parcel cost divided by the pack.
  const weight = parcelWeight(candidate.amazonTitle || candidate.title, result.title + " " + (result.size || ""), same ? amazonPack : 1, sup.unitKg);
  const st: ProfitSettings = { ...s, ...parcelCosts(weight.slot, s) };
  const base = { amazonPack, mode, modeText, preset, presetFrom, listingPrice, weight } as const;
  if (!Number.isFinite(listingPrice) || !Number.isFinite(sup.packPrice)) return { ok: false, calc: null, ...base };
  const calc = same
    ? calculateProfit(listingPrice, sup.packPrice, st, preset)
    : calculateProfit(listingPrice / amazonPack, sup.unit, st, preset);
  return { ok: true, calc, ...base };
}

const gbp = (x: number | undefined) => (typeof x === "number" && Number.isFinite(x) ? `${x < 0 ? "-" : ""}£${Math.abs(x).toFixed(2)}` : "—");
const pc = (x: number | undefined) => (typeof x === "number" && Number.isFinite(x) ? `${x.toFixed(1)}%` : "—");
const feeShort = (p: FeePreset) => PRESETS[p].name.replace(/ \d.*$/, "").replace(/ 1\d%$/, "");
// Amazon image URLs carry their size (…_AC_UL320_.jpg); the same photo at 1000 px is …_AC_SL1000_.jpg.
const largeAmazonImage = (c: AmazonSearchCandidate) => c.imageLarge || (c.imageUrl || "").replace(/\._[^/]*?_\.(jpg|jpeg|png|webp)$/i, "._AC_SL1000_.$1");

function downloadSelected(results: AmazonMatchRow[], fileName: string, s: ProfitSettings, regal: RegalCosts): void {
  const headers = [
    "Row", "EAN", "Brand", "Supplier title", "Size", "Supplier pack", "Supplier pack price", "Supplier unit cost", "Cost source", "Supplier image", "Supplier image from",
    "Amazon ASIN", "Amazon URL", "Amazon title", "Amazon price", "Amazon pack", "Costed as", "Selling price used", "Product cost used",
    "Fee category", "Category from", "Referral %", "Amazon fee", "VAT", "Shipping", "Packaging", "Parcel weight", "Net profit", "Margin %", "ROI %", "Break-even",
    "Amazon image", "Found by", "From more results",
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
        Number.isFinite(k.listingPrice) ? k.listingPrice.toFixed(2) : candidate.price, String(k.amazonPack), k.modeText, f(c?.price), f(c?.cog),
        PRESETS[k.preset].name, k.presetFrom, c ? String(c.refPct) : "", f(c?.fees), f(c?.vat), f(c?.ship), f(c?.misc), k.weight.kg != null ? `${k.weight.kg} kg (${k.weight.slot})` : "assumed small", f(c?.net), c ? c.margin.toFixed(1) : "", c ? c.roi.toFixed(1) : "", f(c?.breakEven),
        largeAmazonImage(candidate), optionLabels[candidate.searchedBy] ?? candidate.searchedBy, candidate.fromMoreResults ? "yes" : "",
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
const SUPPLIER_FIELDS = ["New", "Category", "No", "Description", "Size", "Pack", "Layer", "Pallet", "Sterling Price", "Sterling Unit", "Free Stock",
  "PO", "Due Date", "EAN", "Case Barcode", "Origin", "Weight (kg)", "Width (m)", "Length (m)", "Height (m)", "Languages", "First Addresses"];
type SheetRow = Record<string, string | number>;

function sheetRowsFor(results: AmazonMatchRow[], source: ParsedSource | null, s: ProfitSettings, regal: RegalCosts, regalSheet: RegalSheet | null): SheetRow[] {
  const today = new Date().toLocaleDateString("en-GB");
  const seen = new Set<string>();
  return results.flatMap((result) => {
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
    if (Number.isFinite(sup.packPrice)) supplier["Sterling Price"] ||= sup.packPrice;
    if (Number.isFinite(sup.unit)) supplier["Sterling Unit"] ||= sup.unit;
    return selectedListings(result).flatMap((candidate) => {
      const dupKey = `${result.ean}|${candidate.asin}`;
      if (seen.has(dupKey)) return []; // the same product on two rows of the file: saved once
      seen.add(dupKey);
      const k = listingProfit(result, candidate, sup, s);
      const c = k.calc;
      const notes = [
        `Finder ${today}`, k.modeText, `fee ${PRESETS[k.preset].name}${candidate.category ? ` (${candidate.category})` : ""}`,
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

// Fixed panel (owner, 3 Dec 2026): always visible at the left (bottom bar on narrower screens). Tick listings, press the
// button: they are added to Sheet3. A listing saved once (same EAN + ASIN) is never sent again from this browser.
const sheetKey = (row: SheetRow) => `${String(row["EAN"] ?? "").replace(/\D/g, "").replace(/^0+/, "")}|${String(row["Ref. ASIN"] ?? "")}`;

function SheetSaver({ rows, savedKeys, onSaved }: { rows: () => SheetRow[]; savedKeys: Set<string>; onSaved: (keys: string[]) => void }) {
  const envUrl = process.env.NEXT_PUBLIC_SHEET_URL || "";
  const [cfg, setCfg] = useState<{ url: string; pin: string }>(() => {
    try { return { url: envUrl, pin: "", ...JSON.parse(window.localStorage.getItem("finder.sheet") || "{}") }; } catch { return { url: envUrl, pin: "" }; }
  });
  const [state, setState] = useState<{ step: "idle" | "checking" | "confirm" | "saving" | "done" | "error"; text: string; rows?: SheetRow[]; dups?: number[][] }>({ step: "idle", text: "" });
  const save = (next: { url: string; pin: string }) => { setCfg(next); try { window.localStorage.setItem("finder.sheet", JSON.stringify(next)); } catch { /* per browser only */ } };
  const ready = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(cfg.url.trim()) && cfg.pin.trim().length > 0;
  const [showSetup, setShowSetup] = useState(!ready);
  const all = rows();
  const pending = all.filter((r) => !savedKeys.has(sheetKey(r)));
  const alreadySaved = all.length - pending.length;
  async function call(action: "check" | "append", list: SheetRow[]) {
    const r = await fetch(cfg.url.trim(), { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ pin: cfg.pin.trim(), action, rows: list }) });
    const d = await r.json();
    if (!d.ok) throw new Error(d.error || "The sheet did not accept the rows.");
    return d as { duplicates?: number[][]; added?: number; firstRow?: number; lastRow?: number; highlighted?: number[]; sheet?: string };
  }
  async function append(list: SheetRow[]) {
    setState({ step: "saving", text: `Adding ${list.length} row(s)…` });
    try {
      const d = await call("append", list);
      onSaved(list.map(sheetKey));
      setState({ step: "done", text: `Added ${d.added} row(s) to ${d.sheet ?? "Sheet3"} (rows ${d.firstRow}–${d.lastRow}).${d.highlighted?.length ? ` ${d.highlighted.length} were already on the sheet: highlighted yellow.` : ""}` });
    } catch (e) { setState({ step: "error", text: e instanceof Error ? e.message : String(e) }); }
  }
  async function start() {
    if (!pending.length) { setState({ step: "error", text: all.length ? "The ticked listings are already saved." : "Tick at least one Amazon listing first." }); return; }
    setState({ step: "checking", text: `Checking the sheet for ${pending.length} row(s)…` });
    try {
      const d = await call("check", pending);
      const dups = d.duplicates ?? [];
      if (dups.some((x) => x.length)) setState({ step: "confirm", text: "", rows: pending, dups });
      else await append(pending);
    } catch (e) { setState({ step: "error", text: e instanceof Error ? e.message : String(e) }); }
  }
  const dupList = (state.dups ?? []).map((d, i) => (d.length ? `${state.rows?.[i]["Description"]} (${state.rows?.[i]["Ref. ASIN"]}): row ${d.join(", ")}` : "")).filter(Boolean);
  const input: React.CSSProperties = { padding: "5px 7px", border: "1px solid #cbd5e1", borderRadius: "6px", fontSize: "12px", width: "100%", boxSizing: "border-box" };
  const busy = state.step === "checking" || state.step === "saving";
  return (
    <aside className="sheet-dock" aria-label="Save to Google Sheet">
      <strong style={{ fontSize: "13px" }}>Google Sheet (Sheet3)</strong>
      <span style={{ fontSize: "12px", color: "#475569" }}>
        {pending.length} ticked to add{alreadySaved ? ` · ${alreadySaved} already saved` : ""}
      </span>
      <button type="button" className="primary-button" disabled={!ready || busy || !pending.length} onClick={start} style={{ width: "100%", justifyContent: "center" }}>
        {busy ? "Saving…" : `Add ${pending.length || ""} to Google Sheet`}
      </button>
      {state.step === "confirm" ? (
        <div role="alertdialog" style={{ padding: "8px", background: "#fffbeb", border: "1px solid #f59e0b", borderRadius: "8px", fontSize: "12px" }}>
          <p style={{ margin: "0 0 4px", color: "#b45309", fontWeight: 600 }}>{dupList.length} already on the sheet (same EAN and ASIN). Add anyway? They will be highlighted yellow with the old row(s):</p>
          <ul style={{ margin: "0 0 6px 16px", padding: 0, maxHeight: "120px", overflowY: "auto" }}>{dupList.map((t) => <li key={t}>{t}</li>)}</ul>
          <button type="button" className="primary-button" onClick={() => state.rows && append(state.rows)}>Add {state.rows?.length}</button>{" "}
          <button type="button" className="text-button" onClick={() => setState({ step: "idle", text: "" })}>Cancel</button>
        </div>
      ) : state.text ? <p role="status" style={{ margin: 0, fontSize: "12px", color: state.step === "error" ? "#b42318" : state.step === "done" ? "#0f7a3d" : "#475569" }}>{state.text}</p> : null}
      <button type="button" className="text-button" style={{ fontSize: "12px", padding: 0 }} onClick={() => setShowSetup((v) => !v)}>{showSetup ? "Hide sheet link" : ready ? "Sheet link and PIN" : "Set sheet link and PIN"}</button>
      {showSetup ? (
        <>
          <input aria-label="Sheet web app link" placeholder="Apps Script web app link (…/exec)" value={cfg.url} onChange={(e) => save({ ...cfg, url: e.target.value })} style={input} />
          <input aria-label="Sheet PIN" placeholder="PIN" type="password" value={cfg.pin} onChange={(e) => save({ ...cfg, pin: e.target.value })} style={input} />
          {!ready ? <span style={{ fontSize: "11px", color: "#64748b" }}>Paste once; kept in this browser.</span> : null}
        </>
      ) : null}
    </aside>
  );
}

function ProfitSettingsBar({ s, onChange }: { s: ProfitSettings; onChange: (patch: Partial<ProfitSettings>) => void }) {
  const field = (key: "ship" | "misc" | "vatPct" | "dsfPct" | "targetRoi", label: string, step: string) => (
    <label style={{ display: "grid", gap: "3px", fontSize: "12px", color: "#64748b" }}>
      {label}
      <input type="number" step={step} min="0" value={s[key]} onChange={(e) => onChange({ [key]: parseFloat(e.target.value) || 0 })}
        style={{ width: "110px", padding: "5px 7px", border: "1px solid #cbd5e1", borderRadius: "6px", fontSize: "14px" }} />
    </label>
  );
  const extra = (key: "shipMed" | "shipHeavy" | "miscMed", label: string, dflt: number) => (
    <label style={{ display: "grid", gap: "3px", fontSize: "12px", color: "#64748b" }}>
      {label}
      <input type="number" step="0.01" min="0" value={s[key] ?? dflt} onChange={(e) => onChange({ [key]: parseFloat(e.target.value) || 0 })}
        style={{ width: "110px", padding: "5px 7px", border: "1px solid #cbd5e1", borderRadius: "6px", fontSize: "14px" }} />
    </label>
  );
  return (
    <details style={{ margin: "8px 0 16px", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "10px 14px", background: "#fff" }}>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>Profit settings (ProfitPeek method, FBM, Pro seller) · shipping {gbp(s.ship)} / {gbp(s.shipMed ?? 2.7)} and packaging {gbp(s.misc)} / {gbp(s.miscMed ?? 0.35)} per parcel by weight (under 2 kg / 2–15 kg) · fee category automatic</summary>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", marginTop: "10px" }}>
        {field("ship", "Shipping under 2 kg £", "0.01")}
        {extra("shipMed", "Shipping 2–15 kg £", 2.7)}
        {extra("shipHeavy", "Shipping over 15 kg £", 4.59)}
        {field("misc", "Packaging under 2 kg £", "0.01")}
        {extra("miscMed", "Packaging 2 kg and over £", 0.35)}
        {field("vatPct", "VAT %", "0.1")}
        <label style={{ display: "grid", gap: "3px", fontSize: "12px", color: "#64748b" }}>
          <span><input type="checkbox" checked={s.dsfOn !== false} onChange={(e) => onChange({ dsfOn: e.target.checked })} /> Digital services fee %</span>
          <input type="number" step="0.1" min="0" value={s.dsfPct} disabled={s.dsfOn === false} onChange={(e) => onChange({ dsfPct: parseFloat(e.target.value) || 0 })}
            style={{ width: "110px", padding: "5px 7px", border: "1px solid #cbd5e1", borderRadius: "6px", fontSize: "14px" }} />
        </label>
        {field("targetRoi", "Target ROI % (max buy)", "1")}
        <label style={{ display: "grid", gap: "3px", fontSize: "12px", color: "#64748b" }}>
          Fee category when Amazon shows none
          <select value={s.preset} onChange={(e) => onChange({ preset: e.target.value as FeePreset })} style={{ padding: "5px 7px", fontSize: "14px" }}>
            {Object.entries(PRESETS).map(([key, p]) => <option key={key} value={key}>{p.name}</option>)}
          </select>
        </label>
        <label style={{ display: "grid", gap: "3px", fontSize: "12px", color: "#64748b" }}>
          Cost column in your file is
          <select value={s.costIs ?? "pack"} onChange={(e) => onChange({ costIs: e.target.value as "pack" | "unit" })} style={{ padding: "5px 7px", fontSize: "14px" }}>
            <option value="pack">the pack (sterling) price</option>
            <option value="unit">the unit price</option>
          </select>
        </label>
      </div>
      <p style={{ margin: "8px 0 0", fontSize: "12px", color: "#64748b" }}>
        Shipping and packaging are per parcel, by the weight of the whole Amazon pack. Same pack on Amazon and supplier: listing price against the supplier pack price. Different pack: Amazon price ÷ Amazon pack against supplier pack price ÷ supplier pack, with one unit&apos;s full slab shipping and packaging.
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
    <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }} onClick={(e) => e.stopPropagation()}>
      <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: "14px", fontWeight: 700, color: "#0f172a", background: "#fef3c7", border: "1px solid #f59e0b", borderRadius: "6px", padding: "2px 8px", userSelect: "all", letterSpacing: "0.5px" }}>{asin}</span>
      <button type="button" onClick={copy} title="Copy ASIN" style={{ display: "inline-flex", alignItems: "center", gap: "3px", fontSize: "12px", padding: "2px 8px", border: "1px solid #cbd5e1", borderRadius: "6px", background: copied ? "#dcfce7" : "#fff", cursor: "pointer" }}>
        {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}{copied ? "Copied" : "Copy"}
      </button>
      <a href={url} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: "3px", fontSize: "12px", color: "#2563eb" }}>
        Product page <ExternalLink size={11} aria-hidden="true" />
      </a>
    </span>
  );
}

function BigImage({ src, label }: { src: string; label: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <figure style={{ margin: 0, display: "grid", gap: "6px", justifyItems: "center" }}>
      <figcaption style={{ fontSize: "12px", fontWeight: 600, color: "#475569" }}>{label}</figcaption>
      <div style={{ width: "min(380px, 42vw)", aspectRatio: "1", background: "#fff", border: "1px solid #e2e8f0", borderRadius: "10px", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        {src && !failed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageSource(src)} alt={label} onError={() => setFailed(true)} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
        ) : <span style={{ color: "#94a3b8", fontSize: "13px" }}>{src ? "Image unavailable" : "No image"}</span>}
      </div>
    </figure>
  );
}

// Listings per product before the table scrolls inside its box (~6 rows of 64 px photos + header).
const SCROLL_AFTER = 6;
const SCROLL_HEIGHT = 640;

type ListingDetails = { price?: string; category?: string; image?: string; error?: string };

function MatchResultsTable({
  result, profit, sup, onToggle, onToggleAll, onOverride, onFetchDetails, extensionReady, savedKeys,
}: {
  savedKeys?: Set<string>;
  result: AmazonMatchRow;
  profit: ProfitSettings;
  sup: SupplierCost;
  onToggle: (key: string) => void;
  onToggleAll: (keys: string[], select: boolean) => void;
  onOverride: (key: string, patch: { price?: number; units?: number; preset?: FeePreset }) => void;
  onFetchDetails: (asins: string[]) => Promise<void>;
  extensionReady: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [fetching, setFetching] = useState<Set<string>>(new Set());
  const matches = brandAndSizeMatches(result);
  const selected = new Set(result.selectedCandidateKeys ?? []);
  const keys = matches.map(candidateKeyOf);
  const allSelected = keys.length > 0 && keys.every((key) => selected.has(key));
  const pending = result.status === "pending";
  const cell: React.CSSProperties = { padding: "8px 6px", verticalAlign: "middle", borderBottom: "1px solid #eef2f6" };
  const num: React.CSSProperties = { ...cell, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
  // Header stays visible while the listings scroll inside their box (owner, 3 Dec 2026).
  const head: React.CSSProperties = { padding: "8px 6px", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "#64748b", whiteSpace: "nowrap", position: "sticky", top: 0, zIndex: 2, background: "#f8fafc", boxShadow: "inset 0 -1px 0 #e2e8f0" };
  const headN: React.CSSProperties = { ...head, textAlign: "right" };
  const profits = matches.map((c) => listingProfit(result, c, sup, profit));
  const nets = profits.filter((k) => k.ok && k.calc).map((k) => k.calc!.net);
  const bestNet = nets.length ? Math.max(...nets) : NaN;
  const category = matches.find((c) => c.category)?.category;

  async function fetchDetails(asins: string[]) {
    setFetching((f) => new Set([...f, ...asins]));
    try { await onFetchDetails(asins); } finally { setFetching((f) => { const n = new Set(f); asins.forEach((a) => n.delete(a)); return n; }); }
  }
  const noPrice = matches.filter((c, i) => c.asin && !Number.isFinite(profits[i].listingPrice)).map((c) => c.asin);

  return (
    <div style={{ padding: "0 16px 16px" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", alignItems: "baseline", fontSize: "12px", color: "#475569", marginBottom: "8px" }}>
        <strong style={{ color: "#1e293b", fontSize: "13px" }}>
          {pending ? "Searching…" : `${matches.length} Amazon listing${matches.length === 1 ? "" : "s"} with the same brand and size`}
        </strong>
        {result.option ? <span>Found by {result.option.split(" + ").map((o) => optionLabels[o] ?? o).join(", ")}</span> : null}
        <span>Supplier: pack {sup.pack} at {gbp(sup.packPrice)} · unit {gbp(sup.unit)} ({sup.source})</span>
        <span>Fee category: {category ? `${feeShort(presetFor(category))} (from Amazon: ${category.split(" > ").slice(0, 2).join(" > ")})` : `${feeShort(profit.preset)} (default: no Amazon category yet)`}</span>
        {Number.isFinite(bestNet) ? <span style={{ color: bestNet > 0 ? "#0f7a3d" : "#b42318" }}>Best net {gbp(bestNet)}</span> : null}
        {matches.length ? <span>{keys.filter((key) => selected.has(key)).length} selected</span> : null}
        {matches.length > SCROLL_AFTER ? (
          <button type="button" onClick={() => setShowAll((v) => !v)}
            style={{ fontSize: "12px", padding: "2px 8px", border: "1px solid #cbd5e1", borderRadius: "6px", background: "#fff", cursor: "pointer" }}>
            {showAll ? "Scroll in a box" : `Show all ${matches.length}`}
          </button>
        ) : null}
        {noPrice.length && extensionReady ? (
          <button type="button" disabled={noPrice.every((a) => fetching.has(a))} onClick={() => fetchDetails(noPrice)}
            style={{ fontSize: "12px", padding: "2px 8px", border: "1px solid #cbd5e1", borderRadius: "6px", background: "#fff", cursor: "pointer" }}>
            Get missing prices ({noPrice.length})
          </button>
        ) : null}
        {result.sizeChecked === false && result.size ? <span style={{ color: "#b45309" }}>Size “{result.size}” not checked automatically: check by eye</span> : null}
      </div>
      {!pending && !matches.length ? (
        <p style={{ margin: 0, fontSize: "13px", color: "#64748b" }}>
          {result.message || "No listing with the same brand and size was found."}{" "}
          <a href={amazonSearchUrl(result)} target="_blank" rel="noreferrer" style={{ color: "#3b82f6" }}>Search Amazon UK <ExternalLink size={12} aria-hidden="true" /></a>
        </p>
      ) : null}
      {matches.length ? (
        <div
          style={{ overflowX: "auto", ...(matches.length > SCROLL_AFTER && !showAll ? { maxHeight: `${SCROLL_HEIGHT}px`, overflowY: "auto", border: "1px solid #e2e8f0", borderRadius: "8px" } : {}) }}
          aria-label={`Amazon listings for ${result.title}`}
          tabIndex={matches.length > SCROLL_AFTER && !showAll ? 0 : undefined}
        >
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px", minWidth: "1040px" }}>
            <thead>
              <tr style={{ backgroundColor: "#f8fafc" }}>
                <th style={{ ...head, width: "36px" }}>
                  <input type="checkbox" aria-label="Select all listings for this product" checked={allSelected} onChange={() => onToggleAll(keys, !allSelected)} />
                </th>
                <th style={{ ...head, width: "76px" }}>Photo</th>
                <th style={head}>Amazon listing</th>
                <th style={headN}>Price</th>
                <th style={headN}>Pack</th>
                <th style={headN}>Product cost</th>
                <th style={headN}>Amazon fee</th>
                <th style={headN}>VAT</th>
                <th style={headN}>Net profit</th>
                <th style={headN}>Margin</th>
                <th style={headN}>ROI</th>
              </tr>
            </thead>
            <tbody>
              {matches.map((candidate, i) => {
                const key = candidateKeyOf(candidate);
                const isSelected = selected.has(key);
                const title = candidate.amazonTitle || candidate.title;
                const k = profits[i];
                const c = k.calc;
                const color = c ? (c.net > 0 ? "#0f7a3d" : "#b42318") : undefined;
                const o = result.overrides?.[key] ?? {};
                const url = candidate.asin ? `https://www.amazon.co.uk/dp/${candidate.asin}` : candidate.productUrl;
                const hasPrice = Number.isFinite(k.listingPrice);
                return (
                  <React.Fragment key={key}>
                    <tr style={{ backgroundColor: isSelected ? "#eff6ff" : "#fff", cursor: "pointer" }} onClick={() => setOpen(open === key ? null : key)}>
                      <td style={cell} onClick={(event) => event.stopPropagation()}>
                        <input type="checkbox" aria-label={`Select ${title}`} checked={isSelected} onChange={() => onToggle(key)} />
                        {savedKeys?.has(`${String(result.ean || "").replace(/\D/g, "").replace(/^0+/, "")}|${candidate.asin}`) ? (
                          <div title="Already added to the Google Sheet from this browser" style={{ fontSize: "10px", color: "#0f7a3d", fontWeight: 600, marginTop: "2px" }}>Saved</div>
                        ) : null}
                      </td>
                      <td style={cell}>
                        <ImageFrame src={candidate.imageUrl} alt={`Amazon photo: ${title}`} label="click to enlarge" width={64} height={64} />
                      </td>
                      <td style={cell}>
                        <div style={{ marginBottom: "4px" }}><AsinChip asin={candidate.asin} url={url} /></div>
                        <div style={{ color: "#1e293b", fontWeight: 500 }}>{title}</div>
                        <div style={{ fontSize: "11px", color: "#64748b", marginTop: "3px" }}>
                          {typeof candidate.titleHit === "number" ? `title words ${Math.round(candidate.titleHit * 100)}%` : ""}
                          {candidate.fromMoreResults ? " · from Amazon's more results" : ""}
                          {candidate.priceSource ? ` · price: ${candidate.priceSource}` : ""}
                          {` · fee: ${feeShort(k.preset)}`}
                          {k.weight.slot !== "small" ? ` · ${k.weight.slot === "medium" ? "medium box" : "over 15 kg: check"}` : ""}
                          {" · click row for photos and breakdown"}
                        </div>
                      </td>
                      <td style={num} onClick={(event) => event.stopPropagation()}>
                        {candidate.price && !o.price ? (
                          <>
                            {candidate.price}
                            {candidate.buyBox && candidate.buyBox !== candidate.price ? <div style={{ fontSize: "10px", color: "#64748b" }} title="Selling price used = lowest new offer (as sellerassistant.app)">Buy Box {candidate.buyBox}</div> : null}
                          </>
                        ) : (
                          <div style={{ display: "grid", gap: "4px", justifyItems: "end" }}>
                            <input type="number" step="0.01" min="0" placeholder="£ price" aria-label={`Price for ${candidate.asin}`} defaultValue={o.price ?? ""}
                              onChange={(e) => onOverride(key, { price: parseFloat(e.target.value) || undefined })}
                              style={{ width: "78px", padding: "3px 5px", fontSize: "13px", textAlign: "right", border: "1px solid #cbd5e1", borderRadius: "5px" }} />
                            {candidate.asin && extensionReady ? (
                              <button type="button" disabled={fetching.has(candidate.asin)} onClick={() => fetchDetails([candidate.asin])}
                                style={{ fontSize: "11px", padding: "2px 6px", border: "1px solid #cbd5e1", borderRadius: "5px", background: "#fff", cursor: "pointer" }}>
                                {fetching.has(candidate.asin) ? "Fetching…" : "Get price"}
                              </button>
                            ) : null}
                            {candidate.priceSource && /no £|failed|check page/i.test(candidate.priceSource) ? <span style={{ fontSize: "10px", color: "#b45309" }}>{candidate.priceSource}</span> : null}
                          </div>
                        )}
                      </td>
                      <td style={num} title={k.modeText}>
                        {k.amazonPack}
                        <div style={{ fontSize: "10px", color: k.mode === "same" ? "#0f7a3d" : "#b45309" }}>{k.mode === "same" ? "same pack" : `per unit (supp. ${sup.pack})`}</div>
                      </td>
                      <td style={num}>{c ? gbp(c.cog) : "—"}</td>
                      <td style={num}>{c ? gbp(c.fees) : "—"}</td>
                      <td style={num}>{c ? gbp(c.vat) : "—"}</td>
                      <td style={{ ...num, color, fontWeight: 600 }}>{c ? gbp(c.net) : "—"}</td>
                      <td style={{ ...num, color }}>{c ? pc(c.margin) : "—"}</td>
                      <td style={num}>{c ? pc(c.roi) : "—"}</td>
                    </tr>
                    {open === key ? (
                      <tr style={{ backgroundColor: "#f8fafc" }}>
                        <td colSpan={11} style={{ padding: "14px 16px", borderBottom: "1px solid #e2e8f0" }}>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", justifyContent: "center", marginBottom: "14px" }}>
                            <BigImage src={result.regalImageUrl} label={result.supplierImageFrom ? `Supplier (found: ${result.supplierImageFrom})` : "Supplier"} />
                            <BigImage src={largeAmazonImage(candidate)} label={`Amazon ${candidate.asin}`} />
                          </div>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "24px" }}>
                            <div style={{ display: "grid", gap: "8px", alignContent: "start" }}>
                              <AsinChip asin={candidate.asin} url={url} />
                              <label style={{ fontSize: "12px", color: "#64748b", display: "grid", gap: "3px" }}>Selling price £ (listing)
                                <input type="number" step="0.01" min="0" defaultValue={o.price ?? (Number.isFinite(parsePounds(candidate.price)) ? parsePounds(candidate.price) : "")}
                                  onChange={(e) => onOverride(key, { price: parseFloat(e.target.value) || undefined })} style={{ width: "120px", padding: "5px 7px", fontSize: "14px" }} />
                              </label>
                              <label style={{ fontSize: "12px", color: "#64748b", display: "grid", gap: "3px" }}>Pieces in this Amazon listing
                                <input type="number" step="1" min="1" defaultValue={k.amazonPack} onChange={(e) => onOverride(key, { units: parseInt(e.target.value, 10) || undefined })} style={{ width: "120px", padding: "5px 7px", fontSize: "14px" }} />
                              </label>
                              <label style={{ fontSize: "12px", color: "#64748b", display: "grid", gap: "3px" }}>Fee category
                                <select value={k.preset} onChange={(e) => onOverride(key, { preset: e.target.value as FeePreset })} style={{ padding: "5px 7px", fontSize: "14px" }}>
                                  {Object.entries(PRESETS).map(([pk, p]) => <option key={pk} value={pk}>{p.name}</option>)}
                                </select>
                              </label>
                              <span style={{ fontSize: "11px", color: "#64748b", maxWidth: "260px" }}>{k.presetFrom}</span>
                              {candidate.asin && extensionReady ? (
                                <button type="button" disabled={fetching.has(candidate.asin)} onClick={() => fetchDetails([candidate.asin])}
                                  style={{ fontSize: "12px", padding: "4px 8px", border: "1px solid #cbd5e1", borderRadius: "6px", background: "#fff", cursor: "pointer", justifySelf: "start" }}>
                                  {fetching.has(candidate.asin) ? "Reading product page…" : "Refresh price & category from product page"}
                                </button>
                              ) : null}
                            </div>
                            {c ? (
                              <table style={{ fontSize: "13px", borderCollapse: "collapse", minWidth: "320px" }}>
                                <tbody>
                                  {[
                                    ["Costed as", k.modeText],
                                    [k.mode === "same" ? "Selling price (inc VAT)" : `Unit price ${gbp(k.listingPrice)} ÷ ${k.amazonPack}`, gbp(c.price)],
                                    [`Referral fee ${c.refPct}%${c.referralMin ? " (minimum)" : ""} · ${feeShort(k.preset)}`, gbp(c.referral)],
                                    [profit.dsfOn === false ? "Digital services fee (off)" : `Digital services fee ${profit.dsfPct}% of the referral`, gbp(c.dsf)],
                                    ["VAT on the sale", gbp(c.vat)],
                                    [k.mode === "same" ? `Product cost (supplier pack of ${sup.pack})` : `Unit cost ${gbp(sup.packPrice)} ÷ ${sup.pack}`, gbp(c.cog)],
                                    [`Shipping (${k.mode === "same" ? "parcel" : "one unit"} ${k.weight.slot === "small" ? "under 2 kg" : k.weight.slot === "medium" ? "2–15 kg" : "over 15 kg"}, slab rate)`, gbp(c.ship)],
                                    [`Packaging (${k.weight.slot === "small" ? "under 2 kg" : k.weight.slot === "medium" ? "medium box" : "over 15 kg: check"}${k.weight.kg != null ? `, about ${k.weight.kg} kg` : ""})`, gbp(c.misc)],
                                    ["Weight from", k.weight.why],
                                    ["Total cost", gbp(c.totalCost)],
                                    ["Net profit", gbp(c.net)],
                                    ["Margin / ROI", `${pc(c.margin)} / ${pc(c.roi)}`],
                                    ["Break-even price", gbp(c.breakEven)],
                                    [`Max buy for ${profit.targetRoi}% ROI`, gbp(c.maxBuy)],
                                  ].map(([label, value]) => (
                                    <tr key={label}><td style={{ padding: "3px 16px 3px 0", color: label === "Net profit" ? "#1e293b" : "#475569", fontWeight: label === "Net profit" ? 700 : 400 }}>{label}</td><td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: label === "Net profit" ? 700 : 400 }}>{value}</td></tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : <p style={{ fontSize: "13px", color: "#64748b" }}>Needs a £ price (type it or use Get price) and a supplier cost.</p>}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}


function SourceProductReference({ result, onSetImage }: { result: AmazonMatchRow; onSetImage?: (url: string) => void }) {
  const [pasted, setPasted] = useState("");
  const sourceDetails = [
    result.brand && `Brand: ${result.brand}`,
    result.variant && `Variant: ${result.variant}`,
    result.pack && `Pack: ${result.pack}`,
    result.ean && `EAN: ${result.ean}`,
  ].filter(Boolean);

  return (
    <div className="amazon-source-reference" style={{ display: "flex", gap: "20px", padding: "16px", backgroundColor: "#f8fafc", borderRadius: "12px", border: "1px solid #e2e8f0", marginBottom: "16px" }}>
      <div className="amazon-source-reference-image" style={{ flexShrink: 0 }}>
        <p className="amazon-compare-label" style={{ fontSize: "11px", fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "8px" }}>SUPPLIER PRODUCT</p>
        <ImageFrame
          src={result.regalImageUrl}
          alt={`Supplier product image for ${result.title || result.ean}`}
          label={result.supplierImageFrom ? `Found: ${result.supplierImageFrom}` : result.regalImageUrl ? "Supplier image" : "Image unavailable"}
          width={140}
          height={140}
        />
      </div>
      <div className="amazon-source-reference-copy" style={{ flex: 1, minWidth: 0 }}>
        <p className="amazon-compare-label" style={{ fontSize: "11px", fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "8px" }}>TITLE + ITEM SIZE TO MATCH</p>
        <h4 style={{ margin: "0 0 12px 0", fontSize: "16px", fontWeight: 600, color: "#1e293b" }}>{titleWithSize(result.title || "No supplier title provided", result.size)}</h4>

        {sourceDetails.length ? <p className="amazon-compare-detail" style={{ color: "#475569", fontSize: "13px", margin: "0 0 8px 0" }}>{sourceDetails.join(" · ")}</p> : null}
        {result.brandSource === "amazon" && result.brand ? (
          <p className="amazon-label-text" style={{ color: "#059669", fontSize: "13px", margin: "0 0 8px 0" }}><strong>Brand found:</strong> {result.brand} (read automatically)</p>
        ) : null}
        {result.imageTerms ? <p className="amazon-label-text" style={{ color: "#0369a1", fontSize: "13px", margin: "0" }}><strong>Label read:</strong> {result.imageTerms}</p> : null}
        {result.supplierImageFrom ? (
          <p style={{ color: "#b45309", fontSize: "13px", margin: "8px 0 0 0" }}>Supplier photo was missing: found {result.supplierImageFrom}. Check it is the same product.</p>
        ) : null}
        {result.supplierSite && result.supplierSite.status !== "found" ? (
          <p role="status" style={{ color: "#b42318", fontSize: "14px", fontWeight: 600, margin: "8px 0 0 0" }}>
            {result.supplierSite.status === "missing" ? "REGALSALES.CO.UK has no data for this EAN" : "Could not check REGALSALES.CO.UK for this EAN"}: not searched on Amazon.{" "}
            <a href={result.supplierSite.url} target="_blank" rel="noreferrer" style={{ color: "#2563eb", fontWeight: 400 }}>{result.supplierSite.url.replace("https://", "")} <ExternalLink size={11} aria-hidden="true" /></a>
          </p>
        ) : !result.regalImageUrl ? (
          <div style={{ margin: "8px 0 0 0", fontSize: "13px" }}>
            <p className="amazon-source-image-warning" role="status" style={{ color: "#dc2626", margin: 0 }}>
              No supplier photo: not in your file, not on the supplier&apos;s site, not in the open product databases by EAN.
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", marginTop: "6px" }}>
              {result.ean ? <a href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(String(result.ean).replace(/\D/g, ""))}`} target="_blank" rel="noreferrer" style={{ color: "#2563eb" }}>Find photo by EAN <ExternalLink size={11} aria-hidden="true" /></a> : null}
              <a href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(titleWithSize(result.title, result.size).replace(/\(.*?\)|CO:\w+/g, " "))}`} target="_blank" rel="noreferrer" style={{ color: "#2563eb" }}>Find photo by title <ExternalLink size={11} aria-hidden="true" /></a>
              {onSetImage ? (
                <span style={{ display: "inline-flex", gap: "4px" }}>
                  <input type="url" placeholder="Paste photo link (https://…)" value={pasted} onChange={(e) => setPasted(e.target.value)}
                    style={{ width: "220px", padding: "3px 6px", fontSize: "12px", border: "1px solid #cbd5e1", borderRadius: "5px" }} />
                  <button type="button" disabled={!/^https:\/\/\S+$/.test(pasted.trim())} onClick={() => onSetImage(pasted.trim())}
                    style={{ fontSize: "12px", padding: "3px 8px", border: "1px solid #cbd5e1", borderRadius: "5px", background: "#fff", cursor: "pointer" }}>Use photo</button>
                </span>
              ) : null}
            </div>
          </div>
        ) : null}
        <a className="amazon-product-link" href={amazonSearchUrl(result)} target="_blank" rel="noreferrer" style={{ marginTop: "10px", fontSize: "12px", color: "#3b82f6", display: "inline-flex", alignItems: "center", gap: "4px" }}>
          Open this Amazon UK search <ExternalLink size={12} aria-hidden="true" />
        </a>
      </div>
    </div>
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
          unknown: { bg: "#fef3c7", color: "#92400e", iconColor: "#d97706" },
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
      <span style={{ fontSize: "11px", color: "#64748b", textTransform: "uppercase", letterSpacing: "0.3px" }}>{label}</span>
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
    medium: { bg: "#fef3c7", color: "#92400e", border: "#fde68a" },
    low: { bg: "#fef3c7", color: "#92400e", border: "#fde68a" },
  };
  const tierColor = tierColors[candidate.tier as keyof typeof tierColors] || tierColors.medium;

  const visualVerdictColors = {
    strong: { bg: "#dcfce7", color: "#166534" },
    possible: { bg: "#fef3c7", color: "#92400e" },
    different: { bg: "#fee2e2", color: "#991b1b" },
    uncertain: { bg: "#f1f5f9", color: "#64748b" },
    unavailable: { bg: "#f1f5f9", color: "#64748b" },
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
              <p className="amazon-candidate-title" title={displayTitle} style={{ margin: "0 0 6px 0", fontSize: "14px", fontWeight: 500, color: "#1e293b", lineHeight: 1.3, overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{displayTitle}</p>

              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                <span style={{ display: "inline-flex", alignItems: "center", padding: "3px 8px", borderRadius: "4px", fontSize: "11px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.3px", backgroundColor: tierColor.bg, color: tierColor.color, border: `1px solid ${tierColor.border}` }}>
                  {candidate.tier.toUpperCase()}
                </span>
                {candidate.visualVerdict && (
                  <span style={{ display: "inline-flex", alignItems: "center", padding: "3px 8px", borderRadius: "4px", fontSize: "11px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.3px", backgroundColor: visualColor.bg, color: visualColor.color }}>
                    {visualLabels[candidate.visualVerdict]}
                  </span>
                )}
                <span style={{ fontSize: "11px", color: "#64748b", backgroundColor: "#f1f5f9", padding: "3px 8px", borderRadius: "4px" }}>
                  {stageLabels[candidate.searchedBy] || candidate.searchedBy}
                </span>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", fontSize: "12px", color: "#475569", marginBottom: "8px" }}>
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
                <p className="amazon-compare-label" style={{ margin: 0, fontSize: "11px", fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.5px" }}>AMAZON LISTING DETAILS</p>
                {isSelected && <span className="amazon-top-match-label" style={{ fontSize: "11px", fontWeight: 600, color: "#3b82f6", backgroundColor: "#dbeafe", padding: "3px 8px", borderRadius: "4px" }}>Selected Match</span>}
              </div>
              <p className="amazon-candidate-title-full" style={{ margin: "0 0 8px 0", fontSize: "15px", fontWeight: 600, color: "#1e293b" }}>{displayTitle}</p>
              {candidate.amazonTitle && candidate.amazonTitle !== candidate.title ? (
                <p className="amazon-candidate-search-title" style={{ margin: "0 0 12px 0", fontSize: "13px", color: "#64748b" }}>Search result label: {candidate.title}</p>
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
                  <small style={{ color: "#64748b" }}>Estimated from the listing price and pack count in the title (assumed one item when omitted).</small>
                </div>
              ) : null}
              <AttributeMatchSummary result={result} candidate={candidate} />
              {candidate.visualReason ? <p className="amazon-candidate-visual-reason" style={{ margin: "12px 0 0 0", fontSize: "13px", color: "#475569", padding: "10px", backgroundColor: "#f8fafc", borderRadius: "6px" }}>{candidate.visualReason}</p> : null}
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

function ColumnSelect({
  field,
  label,
  required,
  source,
  value,
  onChange,
}: {
  field: keyof ColumnMapping;
  label: string;
  required?: boolean;
  source: ParsedSource;
  value: number | null;
  onChange: (field: keyof ColumnMapping, value: number | null) => void;
}) {
  return (
    <label className="amazon-column-field" htmlFor={`amazon-column-${field}`}>
      <span>{label}{required ? " *" : ""}</span>
      <select
        id={`amazon-column-${field}`}
        value={value ?? ""}
        onChange={(event) => onChange(field, event.target.value === "" ? null : Number(event.target.value))}
      >
        {!required ? <option value="">Not provided</option> : null}
        {source.headers.map((header, index) => (
          <option key={`${field}-${index}`} value={index}>
            {header || `Column ${index + 1}`}
          </option>
        ))}
      </select>
    </label>
  );
}

export function AmazonWorkbench({ buildVersion }: { buildVersion: string }) {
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
  const imageTried = useRef(new Set<string>());
  const [regalSheet, setRegalSheet] = useState<RegalSheet | null>(null);
  const [savedKeys, setSavedKeys] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(window.localStorage.getItem("finder.saved") || "[]") as string[]); } catch { return new Set(); }
  });
  function markSaved(keys: string[]) {
    setSavedKeys((cur) => {
      const next = new Set([...cur, ...keys]);
      try { window.localStorage.setItem("finder.saved", JSON.stringify([...next].slice(-20000))); } catch { /* per browser only */ }
      return next;
    });
  }
  const gateStop = useRef(false);
  const [supplierGate, setSupplierGate] = useState(true);
  const [progress, setProgress] = useState<AmazonProgress>(initialProgress);
  // Product Finder Chrome extension (owner, 2 Dec 2026): the search runs in the user's own Chrome (UK, £).
  const [extVersion, setExtVersion] = useState("");
  const [extStatus, setExtStatus] = useState("");
  const [profitSettings, setProfitSettings] = useState<ProfitSettings>(DEFAULT_PROFIT_SETTINGS);
  const [regalCosts, setRegalCosts] = useState<RegalCosts>({});
  const extRun = useRef<{ byRow: Map<number, MappedProduct[]> } | null>(null);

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
      if (m.type === "FINDER_DETAILS") {
        const done = detailWaiters.current.get(String(m.requestId));
        if (done) { detailWaiters.current.delete(String(m.requestId)); done((m.details as Record<string, ListingDetails>) || {}); }
      }
      if (m.type === "FINDER_ERROR") {
        setErrorMessage(`The Chrome extension could not search: ${String(m.error || "error")}. Check that amazon.co.uk opens in Chrome, then press Start again.`);
        setIsRunning(false);
        setResults((current) => current.map((row) => (row.status === "pending" ? { ...row, status: "error", message: "Not searched: the search stopped." } : row)));
      }
      if (m.type === "FINDER_RESULTS" && Array.isArray(m.results)) {
        const rows = agentResultsToRows(m.results);
        setResults((current) => {
          // duplicate supplier rows share one search: copy the result to every row with the same product key
          const byKey = new Map<string, AmazonMatchRow>();
          for (const r of rows) { const src = current.find((row) => row.rowNumber === r.rowNumber); if (src) byKey.set(src.key, r); }
          return current.map((row) => {
            const r = byKey.get(row.key);
            return r ? { ...r, rowNumber: row.rowNumber, key: row.key, cost: row.cost, costIsUnit: row.costIsUnit, weightKg: row.weightKg, supplierSite: row.supplierSite, supplierImageFrom: row.supplierImageFrom, regalImageUrl: row.regalImageUrl || r.regalImageUrl, selectedCandidateKeys: row.selectedCandidateKeys, overrides: row.overrides } : row;
          });
        });
      }
      if (m.type === "FINDER_PROGRESS") {
        const state = String(m.state || "");
        const done = Number(m.done || 0), total = Number(m.total || 0);
        setProgress({ completed: done, total, activeProducts: m.current ? [{ key: "ext", title: String(m.current), stage: "search" }] : [] });
        const where = m.deliver ? ` · deliver to ${String(m.deliver)}` : "";
        if (state === "running") { setIsRunning(true); setExtStatus(`Searching in your Chrome${where}`); }
        else if (state === "stopping") { setIsRunning(true); setExtStatus("Stopping: finishing the Amazon page that is loading…"); }
        else if (state === "done") { setIsRunning(false); setExtStatus(`Finished: ${done} products searched${where}.`); }
        else if (state === "stopped") { setIsRunning(false); setExtStatus(`Stopped: ${done} product(s) searched; the rest were not searched. Press Start search to run again.`); }
        if (state !== "running" && state !== "stopping") setResults((current) => current.map((row) => (row.status === "pending" ? { ...row, status: state === "blocked" ? "blocked" : "error", message: "Not searched: the search stopped." } : row)));
        if (state === "blocked") { setIsRunning(false); setExtStatus(""); setErrorMessage(`Amazon showed a check page, so the search stopped after ${done} products. ${String(m.error || "")} Open amazon.co.uk in Chrome, then press Start again.`); }
        else if (state === "error") { setIsRunning(false); setErrorMessage(`The search stopped: ${String(m.error || "unknown error")}`); }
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
      const parsed = await parseSpreadsheet(file);
      setSource(parsed);
      setMapping(initialMapping(parsed));
      setUploadedFile(file);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "This file could not be read.");
    } finally {
      setIsParsing(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function clearFile() {
    controllerRef.current?.abort();
    setIsRunning(false);
    setSource(null);
    setMapping(null);
    setUploadedFile(null);
    setResults([]);
    setHasRun(false);
    setErrorMessage("");
    setProgress(initialProgress);
    setRetryingVisualRow(null);
  }

  function updateMapping(field: keyof ColumnMapping, value: number | null) {
    if (!mapping) return;
    if (field === "ean" && value === null) return;
    setMapping({ ...mapping, [field]: value });
    setResults([]);
    setHasRun(false);
    setErrorMessage("");
  }

  // Owner, 1 Dec 2026: searching from the server (Render, Frankfurt) times out and shows non-UK results, so the
  // search runs in the owner's own browser through Claude (agent/README.md). Set NEXT_PUBLIC_SERVER_SEARCH=1 to
  // bring the server search back.
  const serverSearch = process.env.NEXT_PUBLIC_SERVER_SEARCH === "1";

  // One typed product: made into a one-row file, so it gets the same search, table, profit and sheet saving.
  function runSingleItem(item: SingleItem) {
    const headers = ["Image URL", "Title", "EAN", "Pack", "Size", "Brand", "Sterling Price"];
    const one: ParsedSource = { fileName: "single product", fileKind: "csv", headers, rows: [[item.imageUrl, item.title, item.ean, item.pack, item.size, item.brand, item.cost]], eanColumnIndex: 2, headerRowNumber: 1 };
    const map = initialMapping(one);
    setUploadedFile(null);
    setSource(one);
    setMapping(map);
    void startMatching(one, map);
  }

  async function startMatching(srcArg?: ParsedSource, mapArg?: ColumnMapping) {
    if (!serverSearch) {
      const source = srcArg ?? sourceState, mapping = mapArg ?? mappingState;
      if (!source || !mapping || isRunning) return;
      if (!extVersion) {
        setErrorMessage("Install the Product Finder Chrome extension to search (it runs in your own Chrome with your UK address and £ prices), then reload this page.");
        return;
      }
      const all = mappedProducts(source, mapping).filter((p) => p.title || p.ean);
      const queue = uniqueProducts(all);
      if (!queue.length) { setErrorMessage("No EANs or product names were found in the mapped columns."); return; }
      if (queue.length > MAX_PRODUCTS_PER_RUN) { setErrorMessage(`This run has ${queue.length} unique products; please use files of ${MAX_PRODUCTS_PER_RUN} or fewer.`); return; }
      setErrorMessage("");
      setResults(all.map((product) => ({ ...emptyRow(product, "pending", "Waiting in the search queue."), regalImageUrl: product.regalImageUrl })));
      setHasRun(true);
      setIsRunning(true);
      gateStop.current = false;
      let toSearch = queue;
      const noPhoto = supplierGate ? queue.filter((p) => !p.regalImageUrl && p.ean) : [];
      if (noPhoto.length) {
        const skipped = new Set<string>();
        for (const [i, p] of noPhoto.entries()) {
          if (gateStop.current) break;
          setExtStatus(`Checking regalsales.co.uk for products with no photo in your file: ${i + 1} of ${noPhoto.length} (about 10 s each)…`);
          const site = await checkSupplierSite(p.ean, () => gateStop.current);
          const url = regalSearchUrl(p.ean);
          if (site.status === "found") p.regalImageUrl = site.imageUrl || p.regalImageUrl;
          else skipped.add(p.key);
          const message = site.status === "missing" ? "REGALSALES.CO.UK has no data for this EAN: not searched on Amazon."
            : site.status === "failed" ? `Could not check regalsales.co.uk for this EAN (${site.note}): not searched on Amazon.` : "";
          setResults((cur) => cur.map((row) => row.key !== p.key ? row : site.status === "found"
            ? { ...row, regalImageUrl: p.regalImageUrl, supplierImageFrom: site.imageUrl ? "supplier website (regalsales.co.uk)" : undefined, supplierSite: { status: "found", url, note: site.note } }
            : { ...row, status: "not-found", message, supplierSite: { status: site.status, url, note: site.note } }));
        }
        if (gateStop.current) { setIsRunning(false); setExtStatus("Stopped while checking the supplier website."); return; }
        toSearch = queue.filter((p) => !skipped.has(p.key));
        if (!toSearch.length) { setIsRunning(false); setExtStatus("No product left to search: none of them is on regalsales.co.uk."); return; }
      }
      setExtStatus("Starting the search in your Chrome…");
      setProgress({ completed: 0, total: toSearch.length, activeProducts: [] });
      window.postMessage({
        source: "finder-page", type: "FINDER_START",
        products: toSearch.map((p) => ({ row: p.rowNumber, title: p.title, size: p.size, pack: p.pack, ean: p.ean, image: p.regalImageUrl, brand: p.brand, cost: p.cost ?? "" })),
      }, window.location.origin);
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

  // Fill missing / broken supplier photos once per product, a few at a time.
  useEffect(() => {
    const todo = results.filter((r) => r.status !== "pending" && r.supplierSite?.status !== "missing" && r.supplierSite?.status !== "failed" && !imageTried.current.has(`${r.ean}|${r.regalImageUrl}`)).slice(0, 4);
    if (!todo.length) return;
    todo.forEach((r) => imageTried.current.add(`${r.ean}|${r.regalImageUrl}`));
    let live = true;
    Promise.all(todo.map(async (r) => [r.ean, r.regalImageUrl, await findSupplierImage(r, regalCosts)] as const)).then((found) => {
      if (!live) return;
      const hits = found.filter((f) => f[2]);
      if (!hits.length) { setResults((cur) => [...cur]); return; } // re-run for the next batch
      setResults((cur) => cur.map((row) => {
        const hit = hits.find((f) => f[0] === row.ean && f[1] === row.regalImageUrl);
        if (!hit || !hit[2]) return row;
        imageTried.current.add(`${row.ean}|${hit[2].url}`);
        return { ...row, regalImageUrl: hit[2].url, supplierImageFrom: hit[2].from };
      }));
    });
    return () => { live = false; };
  }, [results, regalCosts]);

  // Product page for a few ASINs, read by the extension in the Amazon tab: £ price, category (fee) and large photo.
  async function fetchListingDetails(asins: string[]) {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const details = await new Promise<Record<string, ListingDetails>>((resolve) => {
      detailWaiters.current.set(requestId, resolve);
      window.setTimeout(() => { if (detailWaiters.current.delete(requestId)) resolve({}); }, 30000 + asins.length * 5000);
      window.postMessage({ source: "finder-page", type: "FINDER_DETAILS", requestId, asins }, window.location.origin);
    });
    setResults((current) => current.map((result) => {
      if (!result.candidates.some((c) => details[c.asin])) return result;
      const candidates = result.candidates.map((c) => {
        const d = details[c.asin];
        if (!d) return c;
        if (d.error) return { ...c, priceSource: c.price ? c.priceSource : `product page failed: ${d.error}` };
        const page = /^£/.test(d.price || "") ? d.price! : "";
        return { ...c, price: page || c.price, priceSource: page ? "product page" : c.price ? c.priceSource : "no £ price on the product page",
          category: d.category || c.category, categorySource: d.category ? "product page" : c.categorySource, imageLarge: d.image || c.imageLarge };
      });
      return { ...result, candidates, bestCandidate: candidates[0] ?? result.bestCandidate };
    }));
  }

  function setListingOverride(rowNumber: number, key: string, patch: { price?: number; units?: number; preset?: FeePreset }) {
    setResults((current) => current.map((result) => {
      if (result.rowNumber !== rowNumber) return result;
      const overrides = { ...(result.overrides ?? {}) };
      overrides[key] = { ...(overrides[key] ?? {}), ...patch };
      return { ...result, overrides };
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

  const products = source && mapping ? mappedProducts(source, mapping) : [];
  const queueSize = uniqueProducts(products).length;
  const selectedTotal = results.reduce((sum, result) => sum + selectedListings(result).length, 0);
  const highCount = results.filter((result) => result.status === "high").length;
  const reviewCount = results.filter((result) => result.status === "medium" || result.status === "low").length;
  const notFoundCount = results.filter((result) => result.status === "not-found").length;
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
    <main className="page-shell amazon-page">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="FinderApp home">
          <span className="brand-mark" aria-hidden="true"><Sparkles size={18} strokeWidth={2.3} /></span>
          <span className="brand-name">finder<span>app</span></span>
        </Link>
        <ToolNavigation active="amazon" buildVersion={buildVersion} />
      </header>

      <section className="hero" aria-labelledby="amazon-page-title">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-line" /> PRODUCT MATCH REVIEW</p>
          <h1 id="amazon-page-title">Find the right listing,<br /><span>then check the image.</span></h1>
          <p className="hero-description">
            Search Amazon UK from your EAN, product title, brand, variant and size. A confident match needs both a strong title match and strong visual evidence; an EAN alone cannot override a visual conflict.
          </p>
        </div>
        <div className="hero-note" aria-label="Search pacing note">
          <span className="hero-note-icon"><ShieldCheck size={18} /></span>
          <span><strong>Two products at a time</strong><small>Amazon page requests stay 3 seconds apart and stop on CAPTCHA blocks.</small></span>
        </div>
      </section>

      <section className="workbench-card amazon-workbench" aria-label="Amazon product matching workspace">
        <div className="workbench-topline">
          <div>
            <p className="section-kicker">Amazon UK · image comparison</p>
            <h2>Upload a product spreadsheet</h2>
          </div>
          <div className="step-list" aria-label="Three-step process">
            <span className="step-item step-active"><b>1</b> Upload</span>
            <span className="step-connector" />
            <span className={`step-item${hasRun ? " step-active" : ""}`}><b>2</b> Match</span>
            <span className="step-connector" />
            <span className={`step-item${results.length && !isRunning ? " step-active" : ""}`}><b>3</b> Review</span>
          </div>
        </div>

        <AmazonSingleItemTest onRun={runSingleItem} disabled={isRunning} extensionReady={!!extVersion || serverSearch} />

        <section className="upload-section" aria-labelledby="amazon-upload-title">
          <div className="upload-heading-row">
            <div>
              <p className="section-kicker">01 / Your source file</p>
              <h2 id="amazon-upload-title">Product list</h2>
            </div>
            <span className="quiet-tag">CSV or XLSX</span>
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
          <p className="privacy-note">Files stay in this browser. Mapped product fields and source image URLs are sent to the matcher; linked images may be analyzed by AI to read label text.</p>
        </section>

        {source && mapping ? (
          <div className="amazon-mapping-section">
            <div className="amazon-mapping-heading">
              <div>
                <p className="section-kicker">02 / Match fields</p>
                <h3>Confirm the columns</h3>
              </div>
              <span className="quiet-tag">{source.rows.length} source rows</span>
            </div>
            <div className="amazon-column-grid">
              <ColumnSelect field="ean" label="EAN / barcode" required source={source} value={mapping.ean} onChange={updateMapping} />
              <ColumnSelect field="title" label="Product title" source={source} value={mapping.title} onChange={updateMapping} />
              <ColumnSelect field="brand" label="Brand" source={source} value={mapping.brand} onChange={updateMapping} />
              <ColumnSelect field="variant" label="Variant" source={source} value={mapping.variant} onChange={updateMapping} />
              <ColumnSelect field="size" label="Size" source={source} value={mapping.size} onChange={updateMapping} />
              <ColumnSelect field="pack" label="Pack" source={source} value={mapping.pack} onChange={updateMapping} />
              <ColumnSelect field="image" label="Regal/source image" source={source} value={mapping.image} onChange={updateMapping} />
              <ColumnSelect field="cost" label="Unit cost (optional)" source={source} value={mapping.cost ?? null} onChange={updateMapping} />
            </div>
          </div>
        ) : null}

        {errorMessage ? <p className="inline-error" role="alert">{errorMessage}</p> : null}

        <div className="match-options amazon-match-options">
          <div className="crawl-note">
            <Clock3 size={17} aria-hidden="true" />
            <span>
              Search for each product: (1) brand + title + size, (2) brand + size, (3) brand + size + pack + title. Brand and size are required, title and pack are optional. Every Amazon results page is read, including Amazon&apos;s &ldquo;more results&rdquo;; the next search runs until a listing also has most of the title words. Listings closest to the title come first. Only listings with the same brand AND size are shown; a different pack size (6 x 250ml, pack of 12) is the same product. Compare the supplier photo with each Amazon photo, tick the listings that are the same product (any number) and download them. When the file has no brand, it is read from the title. Amazon requests stay at least 3 seconds apart; a CAPTCHA stops the batch. Up to {MAX_PRODUCTS_PER_RUN} unique products per run.
            </span>
          </div>
          <button type="button" className="primary-button start-button" onClick={() => startMatching()} disabled={!source || isParsing || isRunning || queueSize === 0}>
            {isRunning ? "Searching…" : "Start matching"}
            {!isRunning ? <ArrowRight size={17} /> : null}
          </button>
        </div>
        <div className="run-estimate" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
          <span>Results from Claude&apos;s search in your browser (a .json file)?</span>
          <label className="secondary-button" style={{ cursor: "pointer", padding: "6px 12px" }}>
            <Upload size={14} aria-hidden="true" /> Open results file
            <input type="file" accept=".json,application/json" style={{ display: "none" }} onChange={openResultsFile} disabled={isRunning} />
          </label>
        </div>
        {!serverSearch ? (
          <p className="run-estimate" style={{ color: extVersion ? "#0f7a3d" : "#b45309" }}>
            {extVersion
              ? `Product Finder Chrome extension connected (v${extVersion}): Start search runs in your own Chrome with your UK address and £ prices.`
              : "Product Finder Chrome extension not found: install it in Chrome (Extensions → Developer mode → Load unpacked) and reload this page."}
          </p>
        ) : null}
        {!serverSearch && !isRunning && extStatus ? <p className="run-estimate" role="status" style={{ color: "#0f172a", fontWeight: 600 }}>{extStatus}</p> : null}
        {!serverSearch ? (
          <label className="run-estimate" style={{ display: "flex", gap: "6px", alignItems: "center" }}>
            <input type="checkbox" checked={supplierGate} onChange={(e) => setSupplierGate(e.target.checked)} disabled={isRunning} />
            Rows with no photo in the file: check regalsales.co.uk by EAN first, and skip the ones the supplier does not list
          </label>
        ) : null}
        {source && queueSize > 0 ? (
          <p className="run-estimate">{queueSize} unique {queueSize === 1 ? "product" : "products"} · duplicate rows share a result · up to five Amazon searches per product</p>
        ) : null}

        {isRunning ? (
          <div className="progress-card amazon-progress-card" role="status" aria-live="polite">
            <div className="progress-topline">
              <div className="progress-title-wrap">
                <span className="progress-spinner"><Clock3 size={15} /></span>
                <div>
                  <strong>Searching Amazon UK</strong>
                  <span>{!serverSearch ? (progress.activeProducts[0]?.title ? `Now: ${progress.activeProducts[0].title}` : extStatus) : (activeProgressLabel || "Preparing Amazon search queries")}</span>
                </div>
              </div>
              <button type="button" className="text-button" onClick={() => { controllerRef.current?.abort(); gateStop.current = true; if (!serverSearch) window.postMessage({ source: "finder-page", type: "FINDER_STOP" }, window.location.origin); }}>Stop</button>
            </div>
            <div className="progress-track" aria-label={`${progress.completed} of ${progress.total} products checked`}>
              <span style={{ width: `${progress.total ? (progress.completed / progress.total) * 100 : 0}%` }} />
            </div>
            <p className="progress-footnote">{progress.completed} of {progress.total} products checked. Amazon searches remain at least 3 seconds apart, in a pinned Amazon tab in your Chrome (leave it open). A result is not saved until you download it.</p>
          </div>
        ) : null}

        {hasRun ? (
          <>
            <div className="section-divider" />
            <div className="results-heading-row amazon-results-heading">
              <div>
                <p className="section-kicker">03 / Match review</p>
                <h2>Compare the images and listing details</h2>
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button type="button" className="primary-button export-button" onClick={() => downloadSelected(results, uploadedFile?.name ?? "amazon-matches", profitSettings, regalCosts)} disabled={!selectedTotal}>
                  <Download size={15} aria-hidden="true" /> Download selected ({selectedTotal})
                </button>
                <button type="button" className="text-button" onClick={() => downloadSupplierPhotos(results, uploadedFile?.name ?? "supplier")} title="Your supplier rows with the photo links filled in where one was found">
                  Supplier file with photos ({results.filter((r) => r.supplierImageFrom).length} found)
                </button>
                <button type="button" className="secondary-button export-button" onClick={() => downloadResults(results, uploadedFile?.name ?? "amazon-matches")} disabled={!results.length}>
                  <Download size={15} aria-hidden="true" /> Export CSV
                </button>
              </div>
            </div>
            <div className="amazon-summary-grid" aria-label="Match summary">
              <div className="amazon-summary-card summary-high"><strong>{highCount}</strong><span>High · EAN evidence</span></div>
              <div className="amazon-summary-card summary-review"><strong>{reviewCount}</strong><span>Medium / low · review</span></div>
              <div className="amazon-summary-card summary-missing"><strong>{notFoundCount}</strong><span>Not found</span></div>
              <span className="result-count">{results.length} source {results.length === 1 ? "row" : "rows"}</span>
            </div>
            <ProfitSettingsBar s={profitSettings} onChange={updateProfitSettings} />
            <SheetSaver rows={() => sheetRowsFor(results, source, profitSettings, regalCosts, regalSheet)} savedKeys={savedKeys} onSaved={markSaved} />
            <div className="amazon-results-list" style={{ width: "100%", marginTop: "20px" }}>
              {results.map((result, resultIndex) => (
                <div key={`${result.key}-${resultIndex}`} className="amazon-result-group" style={{ marginBottom: "24px", border: "1px solid #e2e8f0", borderRadius: "12px", overflow: "hidden", backgroundColor: "#fff" }}>
                  <SourceProductReference result={result} onSetImage={(url) => setResults((cur) => cur.map((row) => (row.ean === result.ean && !row.regalImageUrl ? { ...row, regalImageUrl: url, supplierImageFrom: "link you pasted" } : row)))} />
                  <MatchResultsTable
                    result={result}
                    profit={profitSettings}
                    sup={supplierCostFor(result, regalCosts, profitSettings)}
                    extensionReady={!!extVersion}
                    onFetchDetails={fetchListingDetails}
                    onToggle={(key) => toggleSelected(result.rowNumber, key)}
                    onToggleAll={(keys, select) => setSelected(result.rowNumber, keys, select)}
                    onOverride={(key, patch) => setListingOverride(result.rowNumber, key, patch)}
                    savedKeys={savedKeys}
                  />
                </div>
              ))}
            </div>
            <p className="results-disclaimer amazon-disclaimer">
              Title match measures source-title word coverage; image match is an independent AI visual estimate, not a probability. Load each Amazon listing&apos;s full title, seller, and current page price for manual review before confirming. Amazon prices can change. High matches require an exact EAN in the Amazon result text.
            </p>
          </>
        ) : (
          <>
            <div className="section-divider" />
            <div className="results-empty">
              <span className="empty-icon"><ExternalLink size={18} /></span>
              <div><strong>Your Amazon comparison will appear here</strong><p>Upload a product list, confirm its columns, then start matching.</p></div>
            </div>
          </>
        )}
      </section>

      <footer className="page-footer">
        <span>finderapp <span className="footer-separator">/</span> Regal lookup + Amazon listing review</span>
        <span>Marketplace results can be unavailable or rate-limited. <a href="https://www.amazon.co.uk" target="_blank" rel="noreferrer">Open Amazon UK <ExternalLink size={11} /></a></span>
      </footer>
    </main>
  );
}
