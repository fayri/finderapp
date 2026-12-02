# Save to Google Sheet (Product Finder)

1. Open the team sheet -> Extensions -> Apps Script. Delete any code there.
2. Paste the whole of `finder-sheet-writer.gs`. Change `SHARED_PIN` to a short secret (e.g. 4821). `SHEET_NAME` is "Sheet3".
3. Deploy -> New deployment -> type "Web app". Execute as: Me. Who has access: Anyone. Deploy, approve, copy the Web app URL (https://script.google.com/macros/s/.../exec).
4. On the Finder page (results, "Google Sheet (Sheet3)" box) paste the URL and the PIN once (kept in that browser). Each teammate types them once.
   Or set the URL for everyone: Render -> Environment -> NEXT_PUBLIC_SHEET_URL = the URL, then redeploy (teammates then only type the PIN).

Rows are appended under the last row, columns matched by the header names of row 1. Same EAN + ASIN already on the sheet:
you are warned first; the new row and the old row(s) are highlighted yellow and the new row's Notes say "ALREADY ON SHEET: row n".
Supplier columns (Category, No, Layer, Pallet, Free Stock, PO, Due Date, Case Barcode, Origin, weights, sizes, Languages,
First Addresses) come from your uploaded file when it has those headers (upload the Regal export itself for current stock),
otherwise from the built-in Regal sheet of 11 Nov 2026.
