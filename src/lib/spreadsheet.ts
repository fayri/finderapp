import Papa from "papaparse";
import type { FileKind, ParsedSource, ProductResult } from "@/lib/types";
import { MAX_FILE_SIZE_BYTES, MAX_ROWS } from "@/lib/types";

const RESULT_HEADERS = ["Image URL", "Title", "EAN", "Pack", "Size", "Status"];
const RESULT_WIDTHS = [58, 44, 18, 12, 18, 16];

function textValue(value: unknown): string {
  return String(value ?? "").replace(/\u0000/g, "").trim();
}

export function normalizeEan(value: string): string | null {
  const compact = value.trim().replace(/[\s-]/g, "");
  return /^\d{8,14}$/.test(compact) ? compact : null;
}

function hasEanHeader(value: string): boolean {
  return /ean|gtin|upc|bar\s?code|barcode/i.test(value);
}

// Excel column letters: 0 -> A, 25 -> Z, 26 -> AA
export function columnLetter(index: number): string {
  let n = index + 1, out = "";
  while (n > 0) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
  return out;
}

const HEADER_WORDS = /^(?:.*\b)?(ean|barcode|bar code|gtin|upc|description|product|title|name|item|brand|size|pack|qty|quantity|price|cost|rsp|rrp|code|sku|case|unit|units|stock|available|image|photo|weight|expiry|category|variant|languages|moq|minimum)(?:\b.*)?$/i;
function findHeaderRow(rows: string[][]): { index: number; headerless: boolean; eanColumn: number } {
  const firstNonEmpty = rows.findIndex((row) => row.some((cell) => cell.trim()));
  if (firstNonEmpty < 0) {
    throw new Error("This file does not contain any rows to read.");
  }
  // The row that reads most like column names (owner, 15 Dec 2026: supplier files put a logo, dates or notes above
  // them): text cells with header words, no numbers
  let best = -1, bestScore = 0;
  for (let i = firstNonEmpty; i < Math.min(rows.length, firstNonEmpty + 30); i++) {
    const cells = rows[i].map((c) => c.trim()).filter(Boolean);
    const score = cells.filter((c) => HEADER_WORDS.test(c) && c.length < 40 && !/^[\d.,£$€%\s-]+$/.test(c)).length;
    if (score > bestScore) { best = i; bestScore = score; }
  }
  if (best >= 0 && bestScore >= 3) return { index: best, headerless: false, eanColumn: Math.max(0, rows[best].findIndex(hasEanHeader)) };

  const searchEnd = Math.min(rows.length, firstNonEmpty + 10);
  for (let rowIndex = firstNonEmpty; rowIndex < searchEnd; rowIndex += 1) {
    const columnIndex = rows[rowIndex].findIndex(hasEanHeader);
    if (columnIndex >= 0) {
      return { index: rowIndex, headerless: false, eanColumn: columnIndex };
    }
  }

  const firstRowEanColumn = rows[firstNonEmpty].findIndex((cell) => normalizeEan(cell) !== null);
  if (firstRowEanColumn >= 0) {
    return { index: firstNonEmpty, headerless: true, eanColumn: firstRowEanColumn };
  }

  return { index: firstNonEmpty, headerless: false, eanColumn: 0 };
}

// headerRow: the sheet row (1-based) with the column names, chosen by the owner; noHeader: the file has none, the data
// starts on headerRow and the columns are called by their letters (owner, 15 Dec 2026)
export async function parseSpreadsheet(file: File, opts: { images?: boolean; headerRow?: number; noHeader?: boolean } = {}): Promise<ParsedSource> {
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error("Files must be 25 MB or smaller.");
  }

  const extension = file.name.split(".").pop()?.toLowerCase();
  let fileKind: FileKind;
  let matrix: string[][];
  const sheetImages = new Map<number, string>(); // sheet row index (0-based) -> data: URL

  if (extension === "csv") {
    fileKind = "csv";
    const parsed = Papa.parse<string[]>(await file.text(), {
      skipEmptyLines: "greedy",
      dynamicTyping: false,
    });
    const fatalParseError = parsed.errors.find((error) => error.code === "MissingQuotes");
    if (fatalParseError) {
      throw new Error("The CSV has an unfinished quoted field. Please check the file and try again.");
    }
    matrix = parsed.data.map((row) => row.map(textValue));
  } else if (extension === "xlsx") {
    fileKind = "xlsx";
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());
    const worksheet = workbook.worksheets[0];

    if (!worksheet) {
      throw new Error("This workbook does not contain a worksheet.");
    }
    if (worksheet.columnCount > 100) {
      throw new Error("The first worksheet has more than 100 columns. Please simplify it and try again.");
    }

    matrix = [];
    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      matrix[rowNumber - 1] = Array.from({ length: worksheet.columnCount }, (_, index) =>
        textValue(row.getCell(index + 1).text),
      );
    });
    // Product photos placed in the cells (owner, 15 Dec 2026: supplier clearance lists have one per row)
    if (opts.images) {
      for (const img of worksheet.getImages()) {
        const row = Math.round(Number(img.range?.tl?.nativeRow ?? (img.range?.tl as { row?: number } | undefined)?.row ?? -1));
        const media = workbook.getImage(Number(img.imageId)) as { buffer?: ArrayBuffer | Uint8Array; base64?: string; extension?: string } | undefined;
        if (row < 0 || !media || sheetImages.has(row)) continue;
        const ext = String(media.extension || "png").toLowerCase().replace("jpg", "jpeg");
        let b64 = media.base64 || "";
        if (!b64 && media.buffer) {
          const bytes = media.buffer instanceof Uint8Array ? media.buffer : new Uint8Array(media.buffer);
          let bin = "";
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          b64 = btoa(bin);
        }
        if (b64) sheetImages.set(row, b64.startsWith("data:") ? b64 : `data:image/${ext};base64,${b64}`);
      }
    }
  } else {
    throw new Error("Choose an .xlsx or .csv file.");
  }

  // empty rows in an .xlsx are holes in the list (a sheet starting on row 2 failed to read: owner's clearance list, 15 Dec 2026)
  matrix = Array.from(matrix, (row) => row ?? []);

  if (matrix.length > MAX_ROWS + 10) {
    throw new Error(`This file has more than ${MAX_ROWS.toLocaleString()} rows.`);
  }

  const auto = findHeaderRow(matrix);
  const chosen = opts.headerRow && opts.headerRow > 0 && opts.headerRow <= matrix.length ? opts.headerRow - 1 : -1;
  const { index: headerIndex, headerless, eanColumn } = chosen < 0 ? auto
    : opts.noHeader ? { index: chosen, headerless: true, eanColumn: Math.max(0, (matrix[chosen] ?? []).findIndex((c) => normalizeEan(c) !== null)) }
    : { index: chosen, headerless: false, eanColumn: Math.max(0, (matrix[chosen] ?? []).findIndex(hasEanHeader)) };
  const columnCount = Math.max(...matrix.map((row) => row?.length ?? 0));
  if (!columnCount || columnCount > 100) {
    throw new Error("This file needs between 1 and 100 columns.");
  }

  const headers = headerless
    ? Array.from({ length: columnCount }, (_, index) => `Column ${columnLetter(index)}`)
    : Array.from({ length: columnCount }, (_, index) =>
        matrix[headerIndex][index]?.trim() || `Column ${columnLetter(index)}`,
      );
  const dataStart = headerless ? headerIndex : headerIndex + 1;
  const kept = matrix
    .map((row, sheetRow) => ({ row, sheetRow }))
    .slice(dataStart)
    .filter(({ row }) => row?.some((cell) => cell.trim()));
  const rows = kept.map(({ row }) => Array.from({ length: columnCount }, (_, index) => row?.[index] ?? ""));
  const images: Record<number, string> = {};
  kept.forEach(({ sheetRow }, i) => { const url = sheetImages.get(sheetRow); if (url) images[i] = url; });

  if (!rows.length) {
    throw new Error("No data rows were found below the header.");
  }
  if (rows.length > MAX_ROWS) {
    throw new Error(`This file has more than ${MAX_ROWS.toLocaleString()} data rows.`);
  }

  const detectedColumn = headerless
    ? eanColumn
    : headers.findIndex(hasEanHeader);

  return {
    fileName: file.name,
    fileKind,
    headers,
    rows,
    eanColumnIndex: detectedColumn >= 0 ? detectedColumn : 0,
    headerRowNumber: headerless ? null : headerIndex + 1,
    ...(Object.keys(images).length ? { images } : {}),
    // the top of the sheet as it is, for "which row has the column names?"
    preview: matrix.slice(0, 25).map((row) => Array.from({ length: Math.min(columnCount, 30) }, (_, i) => String(row?.[i] ?? "").slice(0, 60))),
  };
}

function safeSpreadsheetValue(value: string): string {
  const cleaned = value.replace(/[\u0000-\u0008]/g, "");
  return /^[\s]*[=+@\-]/.test(cleaned) ? `'${cleaned}` : cleaned;
}

function statusLabel(status: ProductResult["status"]): string {
  switch (status) {
    case "matched":
      return "Found";
    case "not-found":
      return "Not found";
    case "invalid":
      return "Invalid EAN";
    case "error":
      return "Lookup error";
    default:
      return "Pending";
  }
}

// Rows whose EAN Regal does not have are left out of the downloads (owner, 3 Dec 2026): those products are not on the
// supplier's site, so they are not searched on Amazon either. Rows that failed for another reason (page not loading,
// time-out) stay in, marked, so they can be checked again.
// Only rows already checked: a run can be downloaded part-way (owner, 3 Dec 2026: from a 5,000-row list, download the
// 100 searched so far, while it runs or after Stop). Rows not checked yet ("pending") are left out.
function exportable(results: ProductResult[]): ProductResult[] {
  return results.filter((result) => result.status !== "not-found" && result.status !== "pending");
}

export function exportableCount(results: ProductResult[]): number {
  return exportable(results).length;
}

function exportRows(results: ProductResult[]): string[][] {
  return exportable(results).map((result) =>
    [
      result.imageUrl,
      result.title,
      result.ean,
      result.pack,
      result.size,
      statusLabel(result.status),
    ].map(safeSpreadsheetValue),
  );
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function baseFileName(fileName: string | undefined): string {
  const name = (fileName ?? "regal-results").replace(/\.[^.]+$/, "");
  return name.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "regal-results";
}

// Files for the Amazon page, which takes up to 1,000 products per file (owner, 7 Dec 2026).
export const AMAZON_FILE_ROWS = 1000;

export function exportPartCount(results: ProductResult[]): number {
  return Math.ceil(exportable(results).length / AMAZON_FILE_ROWS);
}

/** CSV of all rows, or with `part` (1-based) only rows of that part of AMAZON_FILE_ROWS. */
export function downloadCsv(results: ProductResult[], fileName?: string, part?: number): void {
  let rows = exportRows(results);
  let suffix = "";
  if (part) {
    const parts = Math.ceil(rows.length / AMAZON_FILE_ROWS);
    rows = rows.slice((part - 1) * AMAZON_FILE_ROWS, part * AMAZON_FILE_ROWS);
    suffix = `-part${part}-of-${parts}`;
  }
  const csv = Papa.unparse([RESULT_HEADERS, ...rows], { quotes: true });
  downloadBlob(
    new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }),
    `${baseFileName(fileName)}-regal-results${suffix}.csv`,
  );
}

// Rows Regal does not have (owner, 7 Dec 2026): a separate list with the supplier search link per EAN, to confirm by hand.
export const regalSearchLink = (ean: string) => `https://regalsales.co.uk/search?q=${encodeURIComponent(ean)}`;

export function downloadNotFoundCsv(results: ProductResult[], fileName?: string): void {
  const rows = results.filter((r) => r.status === "not-found" || r.status === "error").map((r) => [
    String(r.rowNumber), safeSpreadsheetValue(r.ean), safeSpreadsheetValue(r.title || ""), safeSpreadsheetValue(r.pack || ""),
    safeSpreadsheetValue(r.size || ""), r.status === "error" ? "Lookup error" : "Not found on Regal", regalSearchLink(r.ean),
  ]);
  const csv = Papa.unparse([["Row", "EAN", "Title", "Pack", "Size", "Status", "Check on regalsales.co.uk"], ...rows], { quotes: true });
  downloadBlob(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }), `${baseFileName(fileName)}-not-on-regal.csv`);
}

export async function downloadXlsx(
  results: ProductResult[],
  file: File | null,
  fileKind: FileKind | null,
): Promise<void> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();

  if (file && fileKind === "xlsx") {
    await workbook.xlsx.load(await file.arrayBuffer());
  }

  let sheetName = "Regal Results";
  let suffix = 2;
  while (workbook.getWorksheet(sheetName)) {
    sheetName = `Regal Results ${suffix}`;
    suffix += 1;
  }

  const worksheet = workbook.addWorksheet(sheetName, {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  worksheet.columns = RESULT_HEADERS.map((header, index) => ({
    header,
    key: `field${index}`,
    width: RESULT_WIDTHS[index],
  }));
  worksheet.addRows(exportRows(results));
  worksheet.autoFilter = {
    from: "A1",
    to: `F${Math.max(1, exportable(results).length + 1)}`,
  };
  worksheet.getRow(1).height = 24;
  worksheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  worksheet.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1B2A4D" },
  };
  worksheet.getColumn(1).numFmt = "@";
  worksheet.getColumn(3).numFmt = "@";

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([new Uint8Array(buffer)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  downloadBlob(blob, `${baseFileName(file?.name)}-regal-results.xlsx`);
}
