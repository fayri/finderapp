export type AmazonMatchStatus = "high" | "medium" | "low" | "not-found" | "blocked" | "error" | "pending";
export type AmazonReviewDecision = "confirmed" | "rejected" | null;

export interface AmazonProductInput {
  ean: string;
  title: string;
  brand: string;
  variant: string;
  size: string;
  pack: string;
  regalImageUrl: string;
  imageTerms?: string;
  // Supplier unit cost from the file's Cost column (owner, 2 Dec 2026); empty = Regal price list by EAN
  cost?: string;
  costIsUnit?: boolean;
  weightKg?: string; // the file's Weight column: weight of the supplier pack (case), kg // the cost column is a unit price (header says unit / piece)
}

export type AmazonVisualVerdict = "strong" | "possible" | "different" | "uncertain" | "unavailable";

export interface AmazonSearchCandidate {
  asin: string;
  addedByYou?: boolean;
  sizeFrom?: string; // the size was read on the product page (title has none), e.g. "product page: Volume: 50 ml"
  countFrom?: string; // the number of items was read on the product page ("30 x 20cm": count or size?)
  ai?: { units: number; perItem: string; sameSize: boolean; sameProduct?: boolean; confidence: "high" | "medium" | "low"; reason: string; by?: string }; // AI title reader
  brandOnPage?: string; soldBy?: string; offers?: number; sellerChecked?: boolean; sellerError?: string; pageBullets?: string; // from the product page (private label; bullets: "About this item") // moved from "Other sizes" into the matches by the owner after checking it by eye
  bought?: string; // Amazon's "100+ bought in past month" label, when the search card shows it
  title: string;
  imageUrl: string;
  productUrl: string;
  price: string;
  tier: "high" | "medium" | "low";
  reason: string;
  titleScore: number;
  eanMatch: boolean;
  brandMatch?: boolean;
  variantMatch?: boolean;
  sizeMatch: boolean;
  packMatch?: boolean;
  packMatchType?: "exact" | "single-item-fallback" | "pack-count-difference-allowed" | "mismatch" | "unspecified";
  amazonPackCount?: number;
  amazonPackBreakdown?: string;
  amazonUnitPrice?: string;
  supplierPackEquivalentPrice?: string;
  visualVerdict?: AmazonVisualVerdict;
  visualReason?: string;
  imageMatchScore?: number | null;
  titleWordCoverage?: number;
  amazonTitle?: string;
  amazonBrand?: string;
  seller?: string;
  listingDetailsChecked?: boolean;
  listingDetailsMessage?: string;
  searchedBy: string | "ean" | "detail" | "image" | "brand" | "category" | "brand-size" | "brand-size-variant" | "brand-title-size" | "brand-title-size-variant" | "brand-title" | "brand-title-variant" | "size-title" | "size-title-variant" | "title-only" | "title-variant" | "image" | "image-brand-size" | "brand-size-category" | "brand-title-category" | "brand-only";
  // Selection state for UI
  isSelected?: boolean;
  fromMoreResults?: boolean;
  titleHit?: number;
  priceSource?: string;
  packCount?: number;
  category?: string; // Amazon fee category: Best Sellers Rank root ("Grocery") or the breadcrumb (decides the referral fee)
  categorySource?: string;
  path?: string; // the category path of its own Amazon page ("Grocery > Home Care & Cleaning > Air Fresheners"), for the saved fees
  imageLarge?: string;
  buyBox?: string; // Buy Box price on the search card (the selling price used is the lowest new offer)
}

export interface AmazonOfferDetailsResponse {
  status: "found" | "partial" | "blocked" | "error";
  message: string;
  amazonTitle: string;
  amazonBrand: string;
  seller: string;
  price: string;
}

export interface AmazonMatchResponse {
  status: AmazonMatchStatus;
  message: string;
  regalImageUrl: string;
  supplierImageFrom?: string; // where a missing supplier photo was found
  supplierPage?: string; // the product page on the supplier's website that photo came from
  supplierSite?: { status: "found" | "missing" | "failed"; url: string; note: string }; // supplier website check (rows without a photo)
  discoveredBrand?: string;
  bestCandidate: AmazonSearchCandidate | null;
  candidates: AmazonSearchCandidate[];
  scannedCandidateCount?: number;
  searchedQueries: Array<{ stage: string; query: string; pages?: number; amazonNoResults?: boolean; listings?: number; brandAndSizeMatches?: number }>;
  option?: string;
  imageCheck?: string;
  sizeChecked?: boolean;
}

export interface AmazonMatchRow extends AmazonProductInput {
  supplierImageFrom?: string; // where a missing supplier photo was found
  supplierPage?: string; // the product page on the supplier's website that photo came from
  supplierSite?: { status: "found" | "missing" | "failed"; url: string; note: string }; // supplier website check (rows without a photo)
  brandSource?: "supplier" | "amazon";
  rowNumber: number;
  key: string;
  status: AmazonMatchStatus;
  message: string;
  otherSizes?: OtherSizeListing[]; // same product line, other count/size: shown apart, no profit
  savedAt?: number; // shown from the "already searched" register (Neon), searched at this time
  savedLoading?: boolean; // searched before, its saved result still loading in the background (Load file, 24 Dec 2026)
  bestCandidate: AmazonSearchCandidate | null;
  candidates: AmazonSearchCandidate[];
  scannedCandidateCount?: number;
  decision: AmazonReviewDecision;
  // Track which candidate the user selected for this row
  selectedCandidateKey?: string;
  // Listings the user ticked (any number) - owner, 1 Dec 2026
  selectedCandidateKeys?: string[];
  // Per-listing calculator edits (selling price, pieces, fee category), keyed like the selection
  overrides?: Record<string, { price?: number; units?: number; preset?: string; feePct?: number; sizeText?: string }>;
  option?: string;
  searchedQueries?: AmazonMatchResponse["searchedQueries"];
  sizeChecked?: boolean;
}

/** Amazon listing with the right brand and most of the title words, but another count or size than the supplier. */
export interface OtherSizeListing {
  asin: string;
  title: string;
  url: string;
  image: string;
  price: string;
  titleHit: number;
  bought?: string; // Amazon's "100+ bought in past month" label, when the search card shows it
  pageSize?: string; // size read on the listing's product page ("Volume: 50 ml"), when its title has none
  pageUnits?: number; // supplier units in the listing, from the product page's "Number of items"
  brandOnPage?: string; soldBy?: string; offers?: number; sellerChecked?: boolean; // brand read on its product page (owner, 21 Dec 2026)
  ai?: { units: number; perItem: string; sameSize: boolean; sameProduct?: boolean; confidence: "high" | "medium" | "low"; reason: string; by?: string }; // AI title reader
}
