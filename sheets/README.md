# Save to Google Sheet (Product Finder)

Checked against the app's code on 25 Dec 2026.

**Where things live**
- PIN: on the server, Render -> Environment -> `SHEET_PIN`. `SHARED_PIN` in `finder-sheet-writer.gs` must be exactly the same.
  Nobody types a PIN on the Finder page; Settings shows "the sheet link and PIN are built in".
- Web app link: built into the app, `DEFAULT_SHEET_URL` in `src/app/api/sheet/route.ts`. Render -> Environment -> `SHEET_URL`
  overrides it when set. The Finder page has no box for the link.
- Tab: `SHEET_NAME` = "Sheet3"; columns are matched by the header names in row 1 (needs EAN and Ref. ASIN).

**Change the script and keep the same link** (normal case)
1. Open the sheet -> Extensions -> Apps Script.
2. Replace the code with the new `finder-sheet-writer.gs`, but keep your own `SHARED_PIN` line. Save.
3. Deploy -> Manage deployments -> click the pencil (Edit) on the existing web app -> Version: "New version" -> Deploy.
   The link stays the same, so nothing changes in the app.

Do not use "Deploy -> New deployment" for an update: it creates a NEW link, and the app keeps using the old one until the
new link is put into the code (`DEFAULT_SHEET_URL`) or into Render's `SHEET_URL`.

**First setup only**: Deploy -> New deployment -> type "Web app", Execute as "Me", Who has access "Anyone"; put the link in
`DEFAULT_SHEET_URL` (or Render `SHEET_URL`) and the PIN in Render `SHEET_PIN` and in `SHARED_PIN`.

**What it does**: add (duplicates of the same EAN + ASIN are warned about, then highlighted yellow), update (only price, profit, supplier
cost, pack and the Finder's own note; formulas, your own text and other columns stay), remove (deletes those rows; the page asks first), keys (lists the EAN|ASIN on the sheet for the "Saved" marks).
