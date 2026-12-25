/*
 * Product Finder -> Google Sheet ("Save selected to Google Sheet" button on /amazon).
 *
 * Setup (checked against the app's code on 25 Dec 2026):
 *  - The PIN lives on the server: Render -> Environment -> SHEET_PIN. SHARED_PIN below must be exactly the same value.
 *    Nobody types a PIN on the Finder page (Settings says "the sheet link and PIN are built in").
 *  - The web app link is built into the app (src/app/api/sheet/route.ts, DEFAULT_SHEET_URL). Render -> Environment ->
 *    SHEET_URL, if set, overrides it. There is no link box on the Finder page.
 *  - To change this code later and KEEP the same link: Extensions -> Apps Script, paste the new code (keep your SHARED_PIN
 *    line), Save, then Deploy -> Manage deployments -> pencil (Edit) on the existing web app -> Version: "New version" ->
 *    Deploy. Do NOT use "New deployment": that makes a new link, which then has to be put into the app (code or SHEET_URL).
 *  - First time only: Deploy -> New deployment -> type "Web app", Execute as "Me", Who has access "Anyone".
 *
 * Actions (owner, 25 Dec 2026: add, update and remove from the Finder page, one button each):
 *  - append: adds rows to the tab SHEET_NAME (columns matched by the header names in row 1). A product already on the
 *    sheet (same EAN + ASIN): old and new rows highlighted yellow, the new row's Notes say which row it repeats.
 *  - update: in the row(s) with the same EAN + ASIN, writes ONLY the columns in UPDATE_COLUMNS, and in Notes only the
 *    Finder's own text ("Finder 25/12/2026; ... margin 14.1%, ROI 26.0%"). A cell with a formula, everything you typed
 *    (also inside Notes) and every other column stay as they are. Rows not on the sheet are reported.
 *  - remove: deletes the row(s) with the same EAN + ASIN (the page asks the owner to confirm first).
 *  - keys:   lists every EAN|ASIN on the sheet, so the page shows "Saved" from the sheet itself.
 *  - check:  which of the given rows are already on the sheet.
 */
var SHARED_PIN = "YOUR_PIN";
var SHEET_NAME = "Sheet3";
var DUPLICATE_COLOUR = "#fde68a";
var SCRIPT_VERSION = 2; // 2 = safe Update. The Finder page keeps its Update button off for an older script.
var UPDATE_COLUMNS = ["Net Profit", "Selling Price (per unit)", "Sterling Price", "Sterling Unit", "Pack"];
// The Finder's own text in Notes, exactly as the page writes it; text before or after it is yours and is kept
var FINDER_NOTE = /Finder \d{1,2}\/\d{1,2}\/\d{4}(?:; Offer: [^;|\n]*)?; (?:Per unit: Amazon pack [\d.]+, supplier pack [\d.]+|Same pack \([\d.]+\): supplier pack price); fee [^;|\n]*; (?:margin -?[\d.]+%, ROI -?[\d.]+%|no £ price)(?:; supplier columns from the Regal sheet of \d{1,2} [A-Za-z]+ \d{4})?/;

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var data = JSON.parse(e.postData.contents);
    if (String(data.pin) !== SHARED_PIN) return json_({ ok: false, error: "Wrong PIN: use the PIN set in the sheet's Apps Script." });
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
    if (!sheet) return json_({ ok: false, error: "No tab called " + SHEET_NAME + " in this sheet." });
    var lastCol = sheet.getLastColumn();
    var header = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
    // Sheet3 has one blank header between "First Addresses" and "Ref. ASIN": it holds the Amazon link.
    header = header.map(function (h, i) { return h || (header[i + 1] === "Ref. ASIN" ? "Amazon link" : ""); });
    var eanCol = header.indexOf("EAN"), asinCol = header.indexOf("Ref. ASIN"), notesCol = header.indexOf("Notes");
    if (eanCol < 0 || asinCol < 0) return json_({ ok: false, error: "Row 1 of " + SHEET_NAME + " needs the headers EAN and Ref. ASIN." });

    var rows = Array.isArray(data.rows) ? data.rows.slice(0, 2000) : [];
    var lastRow = sheet.getLastRow();
    var existing = {}, vals = [];
    if (lastRow > 1) {
      vals = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
      for (var r = 0; r < vals.length; r++) {
        var k = key_(vals[r][eanCol], vals[r][asinCol]);
        if (k) (existing[k] = existing[k] || []).push(r + 2);
      }
    }
    var dups = rows.map(function (row) { return existing[key_(row["EAN"], row["Ref. ASIN"])] || []; });

    if (data.action === "check") {
      return json_({ ok: true, sheet: SHEET_NAME, count: rows.length, duplicates: dups, header: header });
    }
    if (data.action === "keys") {
      return json_({ ok: true, sheet: SHEET_NAME, keys: Object.keys(existing), version: SCRIPT_VERSION });
    }
    if (data.action === "update") {
      var updated = [], missing = [], formulas = 0, ownNotes = 0;
      var formulaCells = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, lastCol).getFormulas() : [];
      rows.forEach(function (row, i) {
        if (!dups[i].length) { missing.push(key_(row["EAN"], row["Ref. ASIN"])); return; }
        dups[i].forEach(function (n) {
          UPDATE_COLUMNS.forEach(function (name) {
            var c = header.indexOf(name), v = row[name];
            if (c < 0 || v === undefined || v === null || v === "") return;
            if (formulaCells[n - 2][c]) { formulas++; return; } // your formula works it out: left alone
            sheet.getRange(n, c + 1).setValue(v);
          });
          if (notesCol >= 0 && row["Notes"] && !formulaCells[n - 2][notesCol]) {
            var note = String(vals[n - 2][notesCol] || "");
            if (!note.trim()) sheet.getRange(n, notesCol + 1).setValue(row["Notes"]);
            else if (FINDER_NOTE.test(note)) sheet.getRange(n, notesCol + 1).setValue(note.replace(FINDER_NOTE, function () { return row["Notes"]; }));
            else ownNotes++; // no Finder text in it: all yours, left alone
          }
          updated.push(n);
        });
      });
      return json_({ ok: true, updated: updated, missing: missing, formulas: formulas, ownNotes: ownNotes });
    }
    if (data.action === "remove") {
      var gone = [];
      rows.forEach(function (row, i) { dups[i].forEach(function (n) { if (gone.indexOf(n) < 0) gone.push(n); }); });
      gone.sort(function (a, b) { return b - a; }).forEach(function (n) { sheet.deleteRow(n); });
      return json_({ ok: true, removed: gone.length, rows: gone.sort(function (a, b) { return a - b; }) });
    }
    if (data.action !== "append") return json_({ ok: false, error: "Unknown action." });
    if (!rows.length) return json_({ ok: true, added: 0 });

    var start = lastRow + 1;
    var out = rows.map(function (row, i) {
      return header.map(function (h, c) {
        var v = h ? row[h] : "";
        if (c === notesCol && dups[i].length) v = (v ? v + " | " : "") + "ALREADY ON SHEET: row " + dups[i].join(", ");
        return v === undefined || v === null ? "" : v;
      });
    });
    sheet.getRange(start, 1, out.length, lastCol).setValues(out);
    if (lastRow >= 3) sheet.getRange(lastRow, 1, 1, lastCol).copyTo(sheet.getRange(start, 1, out.length, lastCol), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    var highlighted = [];
    dups.forEach(function (old, i) {
      if (!old.length) return;
      sheet.getRange(start + i, 1, 1, lastCol).setBackground(DUPLICATE_COLOUR);
      old.forEach(function (n) { sheet.getRange(n, 1, 1, lastCol).setBackground(DUPLICATE_COLOUR); });
      highlighted.push(start + i);
    });
    return json_({ ok: true, added: out.length, firstRow: start, lastRow: start + out.length - 1, highlighted: highlighted });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return json_({ ok: true, service: "Product Finder sheet writer", sheet: SHEET_NAME });
}

function key_(ean, asin) {
  var e = String(ean || "").replace(/\D/g, "").replace(/^0+/, "");
  var a = String(asin || "").trim().toUpperCase();
  return e && a ? e + "|" + a : "";
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
