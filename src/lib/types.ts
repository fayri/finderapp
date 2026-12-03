export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
// Any size of supplier sheet (owner, 3 Dec 2026): the page works through it in batches by itself.
export const MAX_ROWS = 50_000;
export const LOOKUP_BATCH_SIZE = 50;

export type ResultStatus = "matched" | "not-found" | "invalid" | "error" | "pending";
export type FileKind = "csv" | "xlsx";

export interface ParsedSource {
  fileName: string;
  fileKind: FileKind;
  headers: string[];
  rows: string[][];
  eanColumnIndex: number;
  headerRowNumber: number | null;
}

export interface LookupResult {
  ean: string;
  imageUrl: string;
  title: string;
  pack: string;
  size: string;
  productUrl: string;
  status: "matched" | "not-found" | "error";
  note?: string;
}

export interface ProductResult extends Omit<LookupResult, "status"> {
  rowNumber: number;
  status: ResultStatus;
  note?: string;
}

export interface LookupProgress {
  completed: number;
  total: number;
  currentEan: string;
  cooldownSeconds: number;
}
