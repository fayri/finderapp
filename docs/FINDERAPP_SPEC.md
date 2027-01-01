# FinderApp: full specification (rebuild guide)

Last updated 31 Dec 2026 (fee tick and saved fees per sub-category, look-alike letters, kits, referral fee and category from Keepa, shared search, products not on the supplier's website hidden, Keepa only for close titles, rules Best / Good, monthly sales on every match, Keepa button, seller and Sold by Amazon, Shortlisted page, weight working; before: login, new database, photos at once, two tabs hidden, less Render bandwidth, suspicious profit limit, special fee, Amazon unit price). This is the single source for rebuilding FinderApp. It lists every rule the owner has set and how the app applies it. Where it disagrees with older sections of PROJECT_BRAIN.md, this file wins.

## 1. What it is, where it lives

- **Purpose:** find profitable products to sell on Amazon UK (FBM, Pro seller). It reads a supplier's product list, finds each product's Amazon UK listings (same brand and size), works out the profit per listing, and saves the chosen ones to a Google Sheet.
- **Code:** GitHub `fayri/finderapp`, branch **`v0/zoflora-size-search`** (the only deploy branch).
  - Next.js 16 app router.
  - Main screen: `src/components/amazon-workbench.tsx`. It serves `/amazon` and `/offers` (`mode="offers"`).
  - Chrome extension: `extension/`.
- **Hosting:** Render, `https://finderapp-b34e.onrender.com`. It auto-deploys from the branch, and the page header shows `BUILD <short commit>`. **Never Vercel.**
- **Database:** Neon Postgres through `DATABASE_URL` (Render env). All tables are in one file, `src/lib/db.ts`, in the Postgres schema `finder`, and are created on first use (see section 9).
- **Render env vars:**
  - `DATABASE_URL`, `SHEET_URL` (Apps Script web app), `SHEET_PIN`
  - `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` (optional)
  - `GEMINI_MODEL` (default gemini-3.5-flash-lite), `OPENAI_MODEL` (default gpt-6-luna), `CLAUDE_MODEL` (default claude-haiku-5-5), `AI_ORDER`
  - `KEEPA_API_KEY` (Keepa button)
  - Keys are never pasted in chat.
- **Working rules with the owner:**
  - Ask or suggest before building anything big.
  - Open a PR and merge only when the owner says "merge".
  - Test before asking to merge.
  - One-click actions with clear messages; a compact, responsive layout with nothing clipped or overlapping.
  - Never run AI requests on the owner's keys for testing without asking.
  - Loading a file on the live site starts the AI reader: when checking the live site, block `POST /api/ai-read` in the page before loading a file.

- **Login (28 Dec 2026, `src/proxy.ts`, `src/lib/auth.ts`, `/login`, `/api/auth`):**
  - Every page and API answer needs a login. Open: the login page, the health check, `/mcp` (own secret link).
  - The admin account starts as `admin` / `admin`, which only lets you choose a new password (8 characters or more). The menu under the user name has "Change password" and "Log out".
  - A login lasts 30 days per browser; a new password logs out every other browser within a minute. 8 wrong passwords from one address: 15 minutes' pause.
  - Forgotten password: run `delete from finder.users where role = 'admin'` in Neon's SQL Editor; `admin` / `admin` works again, once.
  - **Users (28 Dec 2026, `/users`, menu under the admin's name):** the admin adds a user with an email or user name, a first password (6 or more) and a role (member, admin). The user chooses his own password at the first login. Forgotten: "New first password". "Switch off" logs a user out and keeps what he did. Members can't open the panel. A viewer role may come later.

## 2. Pages

- **Shortlisted (`/shortlist`, 29 Dec 2026):** every user sees every product that was shortlisted, and all have the same rights:
  - Waiting, Accepted or Rejected. Any user except the one who shortlisted it accepts or rejects it; a reason can be given when rejecting. The one who decided can undo it.
  - Only the one who shortlisted it can remove it, only while it waits and no other user has seen it (its card was on his screen for a second).
  - A rejected product can be shortlisted again: a new line, with "Rejected before by …". The old decision stays. A product that waits or is accepted can't be shortlisted twice: the message says who did it.
  - A product is one EAN + ASIN. Saved as it was that day: every column of the supplier's sheet, the Amazon details, both photo links and the full calculation. Later price or settings changes don't change it.
  - Filters: status, user (shortlisted or decided by), supplier, dates, search box with "Search in": everything, product title, ASIN, EAN, supplier SKU (the supplier's product code; label changed 31 Dec 2026) or number in sheet. The number in sheet is the product number of the offers page, or the sheet's own serial column (S.No, Sr, Serial, #). A number of 1 to 5 digits typed under "everything" is looked for as sheet number, code or a number in the title, never inside EANs. 30 a page; it refreshes every minute.
  - **Supplier's name (31 Dec 2026):** shown first on the Supplier line (blue), in the Supplier filter and the search. Typed once in the left panel of Supplier offers, above the product search link; remembered per file layout like the link (`column_choices.supplier`); the Regal layout starts with "Regal Wholesale". Shortlist asks for it when it is empty. Products shortlisted earlier with only the website get the name with the next Shortlist of that supplier.
  - The number in the sheet stands in front of the title as a dark badge ("No 180", 30 Dec 2026).
  - Each card shows the ASIN with Copy, and the monthly sales as the offers page does: green "Amazon sales", violet "Keepa sales" (30 Dec 2026), as they were when it was shortlisted.
  - The offers page marks such a listing Listed, Accepted or Rejected and says by whom. **Remove** is there too (asks first; the same rules: your own, waiting, not seen by another user), so nobody has to leave the search (owner, 29 Dec 2026). The Shortlisted page opens in a new tab from there; the marks are read again when you come back.
  - The rules are kept by the server (`src/app/api/shortlist/route.ts`), tables `shortlist`, `shortlist_views`, `shortlist_events`. Sending products to the other application: on hold (owner).

| Page | What |
|---|---|
| `/regal` (hidden from the header since 28 Dec 2026; `/` opens `/offers`) | Regal image lookup by EAN: any file size, batches of 50, 10 s pace, "not found" rows left out of downloads. |
| `/amazon` (hidden from the header since 28 Dec 2026) | Supplier file (CSV/XLSX), e.g. the Regal list: search Amazon, match, profit, sheet. |
| `/offers` | Supplier offer sheets (XLSX). **Same rules and formulas as /amazon**; only the file reading and the column choice differ. |

## 3. Reading supplier files

- **Accepted:** `.xlsx` / `.csv`, up to 5 MB, any number of rows. There is no per-run limit (`MAX_PRODUCTS_PER_RUN` 50,000). The extension gets 500 products per batch.
- **One card per product:** repeated rows are joined by EAN, when title, size, pack, brand and cost agree too. A Google Sheet export has one row per saved listing, so the same product repeats there (57 rows = 44 products). EAN alone is not safe: in the Regal list 27 EANs come twice with another pack or price (single and case), and 3 EANs are shared by two different products (Zoflora Midnight Bloom / Pine & Sandalwood). The panel says how many repeated rows were joined.
- **Who chooses the columns (/offers, 25 Dec 2026):**
  - The app picks columns by itself only for the Regal layout (Sterling Price + Sterling Unit): Sterling Price, per case.
  - For every other file the dropdowns start on "Choose a column…"; the owner chooses title, cost, size, pack and EAN (or "Not in my file"). "Fill all but the price" fills the clear ones in one click; the price is always the owner's choice.
  - "The cost is" (per unit / per case) is filled only when the column's name says it (Case Unit Price, Piece price, Case price). For names such as Bulk Price or Pallet Price the owner chooses.
  - Nothing is loaded or searched until all are chosen; saved results then show by themselves.
  - The "Match your columns" box opens and closes by its heading, which always stays visible. It closes by itself once results show or load.
  - **The choice is remembered** (Neon `column_choices`, `src/lib/column-choice.ts`) per page and per set of column names, so the same file, or a newer file with the same column names, needs no mapping on any computer. /amazon remembers changes the same way. Files without real column names (A, B, C) are remembered by file name.
- **More columns in product info (25 Dec 2026):** "Also show in product info" (in "Match your columns" on /offers, in "Columns" on /amazon) adds up to 6 columns of the file to every product card, under EAN, e.g. the supplier's code.
  - Each column gets a name the owner can change ("No", "Code", "SKU" start as "Supplier code"). Codes have a copy button. Empty values are not shown. A card joined from repeated rows shows every different value.
  - Shown only: not used for matching, the Amazon search, profit or the Google Sheet. Adding, renaming or removing one never reloads or searches anything.
  - Remembered with the column choice (`info` in `column_choices`). Using a column for matching (colour, scent, model) was suggested as a later step and is not built.
- **Header row:** the app shows the top 25 rows and asks which row holds the column names, auto-detecting it from header words. The owner can also choose "no column-names row", which uses the letters A, B, C. Dropdowns show columns as "C - Header".
- **/offers column matching (`src/lib/offer-file.ts`, `readOfferFile`):**
  - Category or section rows are skipped.
  - Embedded photos are stored (`/api/offer-images`).
  - Size is read from the description when there is no size column.
  - Pack comes from SALES UNIT inner/outer case.
  - Cost: "Sterling Price" (per case) is picked for the Regal layout only; in every other file the owner chooses the cost column.
  - EANs of 11–12 digits are padded to 13.
  - Required: **title, unit cost or case price, size, pack**. "Not in my file" on one of them gives a typed column with one input box per row.
  - The owner picks "cost is per unit / per case". VAT and PMP are ignored.
- **Size column units understood (`src/lib/unit-size.ts`):**
  - Weight: mg g kg oz lb stone quintal tonne
  - Volume: ml cl dl l/ltr fl oz pint gallon
  - Length: mm cm m km in/" ft yd
  - Sheets: sht / sheets
  - Count words: pcs, ct, w (washes, "116w"), fill (tissues, "70fill"), pads, tabs, pods, capsules, sachets, bags, wipes, rolls, blades, bars, each/ea ("3 SCENTS" is one item, see section 7)
  - Words: single, twin, triple
  - Pack words: pack, pk, carton, case, box, bag, bucket, tub, tray, bundle, set, per item, per pack
  - After an upload, Size values it can't read are listed in the panel.
- **Brand:** the Brand column; else read from the title (brand finder with multi-word brands).

## 4. Searching Amazon UK (Chrome extension, current 1.8.10)

- The search runs in the owner's own Chrome through the extension (bridge.js on the page; background.js; runner.js injected into a pinned amazon.co.uk tab). Delivery postcode EC1A 1BB, £ prices only, 3 s between Amazon requests.
- **Never click, solve or get around an Amazon check page or CAPTCHA:** the search stops and says so. Never enter credentials.
- **Searches:** brand+title+size, brand+variant+size, brand+size, and others. It reads every results page, including "more results". It keeps listings with the brand in the first words of the title and the right size; private-label listings are left out.
- **Product page read (`finderReadDetails`):** price (lowest new offer, Buy Box shown), category, brand, sold by, offers, size text, Number of items / package quantity / unit count, and the "About this item" bullets.
- **Robustness:**
  - The page pings for status every 20 s.
  - A stuck tab is reloaded (MAX_RECOVERIES 8).
  - A product the tab gets stuck on twice is skipped, then retried once at the end.
  - **A new Start stops any older search still running in the Amazon tab** (1.8.9, fixes "147 of 101").
- **Search options:**
  - "From product N to M" (the end is optional).
  - "Search again products searched before".
  - "Refresh results older than N days".
- **Never search a product twice:** every result is saved in `products` under the key `EAN|TITLE|SIZE|PACK|BRAND` and shown again on any later upload, including offer files. "Search again" on a product refreshes it.
- **Shared search: several users, one file (30 Dec 2026, owner: "share work ... 1 page length, 50"; `src/app/api/team-search/route.ts`, `src/lib/team-search.ts`, table `search_claims`):**
  - Every user with the same file presses Start. Each browser gets the next free page (products 1-50, 51-100 ...), and the next one when it is done, so a fast user does more. Near the end the blocks get smaller: free products ÷ (2 × users), 10 to 50.
  - Taken in one step on the server, so two users never get the same product. A product someone searched meanwhile is not given out. Tested: 10 users at the same moment, and a full file of 1,663 products, nothing twice.
  - The side bar says who searches which products and how far. Finished products of the others show after about 15 seconds, also for someone who only opened the file. Products not searched yet say "Sara is searching products 51-100".
  - Stop, or an Amazon check page: that user's products are free at once. Browser closed: free after 5 minutes. "Search again" on a product keeps your page.
  - Same file = same content (the file list gives it one id). Without an answer from the server the app searches alone, as before.
  - Shared by all users, so not faster with more: Regal's 10 seconds per EAN (searches go before the background check) and Keepa's tokens. Each user needs his own Chrome with the extension.
- **What you press goes first, also while a file is being searched (28 Dec 2026):** "Check brand", "Check brands", "Read product pages", "Get price" and "check now" read their Amazon pages at once, next to the search, which carries on. "Search again" waits only for the product being searched now, is searched next, and the file then carries on by itself. After Stop, an Amazon check page or an error it does not: "Resume search" is shown.

## 5. Matching rules (per listing)

1. **Brand** in the first words of the Amazon title (words written together count). Listings whose page brand is another brand, Generic, Amazon's own brand, or brand-owner-only go to the **Private label** tab.
2. **Size must match.** Another size goes to **Other sizes**. This covers:
   - another weight/volume (5% tolerance)
   - another unit size inside a count pack ("3 x 200g" for 80g)
   - **another width/length** ("450mm x 300m" for 300mm x 300m; 3% tolerance; "30cm x 300m" counts as the same)
   - moved by the owner
3. **Title words (`src/lib/title-match.ts`):**
   - Every real word of the supplier title should be in the listing (plurals, -ise/-ize and abbreviations count; supplier codes such as wsl, CO:XX, pm£1.99 and FSC are ignored).
   - Labels: All words / Words missing / All words + another variant / ✘ Different variant.
   - A listing naming **another product of the same brand from the supplier list** is a variant.
   - "Important words" are words only some results have; missing all of them makes a variant.
   - Gift sets count only with every word.
   - Spec conflicts (ply, 2in1, SPF, bio/non-bio, soft/medium/hard) make a variant.
   - **Other model:** a naming word of yours is missing (TWISTER) and the listing names its own model right after the brand (ZigZag, Max White). Descriptive words (colours, original, new, flushable, …) are never model names.
   - Trade and material words (professional, metal, liquid, glass, …) are never model names either (25 Dec 2026, Brasso).
   - **Kind of product or packing (26 Dec 2026, `src/lib/specs.ts`):** sachet / bag / liner, roll, refill / plug-in, candle, diffuser, block, beads, soap bar, wipes / cloths, sponge / scourer / pad. A listing is a variant only when both sides name a kind and share none (sachets for a plug-in refill). Not strict: a listing naming no kind stays; boxes, bottles, tubs and packs are ignored; a refill may be a sponge (Dishmatic).
     - When the supplier title names no kind ("PERFECT SCENTS 3 SCENTS"), it is read from the results that show the size in words ("3 Scents ... Refill"), when at least two do.
     - Checked on 23,774 saved listings of the Regal list: about 50 flagged.
   - Variants go to **Other variants**.
   - **The AI does not overrule this (31 Dec 2026):** its "same product" (high confidence) counts, except when the title names another product of the supplier's list and lacks a word of yours. Seen for GEL ORIGINAL AIR FRESHENER: "Super Fresh" and "Fresh Pink" were BEST and GOOD, both are products of their own.
   - **A listing already on the Google Sheet is never moved out of the matches by a rule**; only the owner's "Move to…" moves it.
   - **Saved brand checks** (`listings`, 30 days) are put on ALL listings of a file as soon as it is loaded, Other sizes and Other variants too, 1,000 listings a request, before anything is read from Amazon (26 Dec 2026; before, only the first 1,000 were asked for).
   - **Brand check in Other sizes and Other variants (26 Dec 2026):** "Check brand" on each listing and "Check brands (N)" for up to 20 at once, before "Add as a match". It reads the Amazon page (or the saved check). A private label leaves the tab and goes to **Private label**, with "Keep" as usual; the others show the brand. A line says how many were fine, private label or not read.
4. **Owner overrides win:** the "Move to…" dropdown on each listing (Other sizes / Other variants / Not this product) is saved per EAN+ASIN with an undo, and "Add as a match" brings any listing back.
5. A close Other size (title ≥ 66%) whose title shows no size has its product page read; if the page shows your size, it becomes a match.

## 6. Pack count (how many of the supplier's units one listing holds)

- **Priority:**
  1. the owner's typed pack or size. A typed size may be a weight, a count or a word (`2`, `twin`, `triple`, `12 rolls`, `2 x 250g`). When it equals one of the supplier's units (`twin` for 2x45g) the Pack stays as it was (26 Dec 2026); the Pack box changes the number of units
  2. the product page's Number of items
  3. the AI (medium/high confidence)
  4. the title reader when sure
  5. the extension's count
- **Title reader (`src/lib/title-reader.ts`)** reads:
  - "6 x 185ml", "185ml x 6", "Pack of 6", "Pack (2, …", "6-pack", "(6)" after a size
  - "12 packs of 100 sheets", "12 x 10 rolls", "45 Bags" (= 3 × 15's)
  - "3pc", "Refills (3) - Pack of 2"
  - twin/triple, word numbers
  - It says whether it is **sure**; two different counts = not sure.
  - Supplier size SINGLE / 1 / each = one item.
- **Multipack sizes (26 Dec 2026; "2x45g", "2x100g", "4x90g": about 40 Regal products):** one unit is the WHOLE multipack. "2 x 100g" or "Twin Pack" = 1, "24 x 45g" = 12, "3 Twin Pack, 6 x 100g" = 3, "Pack 3 x 4 Stickers" for 4x12g = 3.
  - Order: typed by the owner, the title when sure, the AI, the product page's items (2 items = 1 unit). The page is last because it may count pieces or packs.
  - "Pack of 6 ... 45g" can be 6 pieces or 6 twin packs: not sure, so the AI or the owner decides.
- **AI title reader (`/api/ai-read`):** tries Gemini → OpenAI → Claude (`AI_ORDER`), with cooldowns per provider; usage is logged in `ai_usage` and shown as "AI today".
  - It is used **only** when size/pack match 100% and title words ≥ 50%, the title reader is unsure (after the product page is read) or the title words say variant/mixed/gift set.
  - **Only the page being viewed (25 Dec 2026):** the AI reads the 50 products of the page shown, never the rest of the file. It waits 2 seconds on a page first (paging through costs nothing) and stops when the page is left or another file is loaded. Answers are kept, so a listing is paid for once.
  - **Pause (31 Dec 2026):** "AI title reader: on. Pause" at the end of the left panel, kept per browser. Paused: no AI request at all from that browser. Always paused for checks of the live site.
  - Other sizes and Other models never use AI credits.
  - When every model is out of quota: "AI is paused", tried again in 15 minutes.
- **Typed by the owner (saved per EAN + ASIN in `listing_edits`):**
  - **Pack chip** ✎: pieces in the listing.
  - **Size chip** ✎: the listing's size ("12 rolls", "500ml", "2 x 250g"), turned into units against your size. **Size is a filter (26 Dec 2026):** a typed size that is not yours or a whole number of yours ("100g" for 2x45g, "6 rolls" for 4pk) moves the listing to Other sizes, with an undo.
  - **Selling price.**
  - A listing with a typed pack never goes to the AI.
- **Size chip wording:** "same as your 4pk" only when equal; otherwise "12 Rolls = 3 × your 4pk".
- **Size and Pack (owner's rule, 28 Dec 2026):**
  - Supplier: Size and Pack are shown exactly as in his sheet. "100pk" in the Size column is the size of one item, Pack is a plain number (size 100pk, pack 8).
  - Amazon: every listing always shows both a Size and a Pack chip, each with ✎ (they are the prime filters):
    - two numbers in the title are Size and Pack: "Multipack of 6 x 3 Vac Sacs" for a 3pk = Size 3pk, Pack 6; "2 x 100 Pack" for a 100pk = Size 100, Pack 2;
    - one number called a pack is the Pack: "100 Pack" = Size single, Pack 100 ("supplier 8 × 100pk");
    - one number of pieces without the word pack is the Size: "12 Rolls" for a 4pk = Size 12 rolls = 3 × your 4pk, Pack 3.
  - The smaller pack is costed by unit cost; how a number is shown never changes the profit. Typing 1 at a "100 Pack" means one of the supplier's 100pk. A pack that is not whole supplier items sends the listing to Other sizes.
- **Every number comes from the sheet (28 Dec 2026):** price, size, pack, weight. The supplier's website gives only the photo (Regal: by EAN) and tells whether the EAN is still listed; weights are no longer read there. The same EAN twice with the same weight but another pack (27605 pack 8 and 27129 pack 1, both 4.26 kg): it is the bigger pack's weight, the other gets its share.
- **EAN not on regalsales.co.uk = not searched on Amazon (28 Dec 2026):** for every product with a real EAN when the supplier's website is Regal. The lookups run ahead of the search (10 seconds apart), answers are kept (not listed: asked again after 14 days). Regal's website not answering is not "not listed": the product is searched. Setting "Regal products: check the EAN".
- **Not on the supplier's website = not in the list (30 Dec 2026, owner: "simply skip it, no info needed to be shown"):** the rule above only stopped NEW searches; products searched before 28 Dec 14:42 kept their saved results. Now every product with a real EAN is held against regalsales.co.uk, searched or not:
  - Not listed: hidden everywhere (list, Best, Sold by Amazon, counts) and left out of Keepa, brand reading and photos. The side bar says how many, and "Show them" lists only these. Product numbers stay the file's.
  - What is known comes at once from `regal_lookups`. The rest is looked up in the background, 10 seconds each, while the page is open: first products without a photo, then those Keepa would be asked about, then the page being looked at, then the others.
  - **Keepa is asked by itself only after Regal has the EAN.** Regal's website not answering is not "not listed": the product stays in the list, without automatic Keepa.
  - **Their Amazon results fetched earlier are removed (owner):** from `products`, from the browser and from the page (`/api/checked` "forget"). Only when Regal itself answered "0 product(s) found" (kept as the note of the lookup, read on the site on 30 Dec 2026); a page with neither products nor these words is an error, never "not listed". Older "not found" answers without the note are asked again first. Kept: the Shortlisted page, what was typed for a listing, and sales numbers (they belong to the Amazon listing, which may fit another product). If Regal lists the EAN again, the product comes back and is searched as new.
  - Not found more than 14 days ago: stays hidden and is asked again at the end. Setting "Regal products: check the EAN" switches all of it off.
- **A number alone in brackets at the end (30 Dec 2026):** "Splash Kitchen Towel 4-Pack Paper Rolls ... (48)" for a 4pk is probably 48 rolls = 12 x 4pk. Not sure, so "Pack unclear", and until it is settled the bigger count is costed (it had shown £8.54 profit; with 12 packs it is a loss of £2.54).
- **Look-alike letters (30 Dec 2026, product 600):** a seller writes "(Two Pack)" with Cyrillic letters that look like ours, so a pack of 2 was costed as 1. Every Amazon title is turned into plain letters first, invisible characters are dropped (`plainLetters`, `src/lib/pack-count.ts`). "PK6" and "PK 12" are packs too.
- **"10 SPONGE SCOURER JUMBO PK10", "5S PK10" (1 Jan 2027, product 139):** one pack or ten? Costed as one it showed £3.62 profit, as ten a loss of £1.06. "Number of items: 10" on the page and the AI do not settle it. "Pack unclear: 1 or 10?", the bigger count is costed, until the page names the whole count or the pack is typed.
- **The same count twice is not sure (28 Dec 2026):** "Sponge Scourers 10pk (Pack of 10)" for a 10pk may be one pack or ten: "Pack unclear", read on the product page.

## 7. Profit (sellerassistant.app method, FBM, Pro seller)

- **Selling price:** lowest new offer (Buy Box shown small); the owner can type a price.
- **The SMALLER pack is costed (26 Dec 2026):** pack used = min(Amazon pack, supplier pack). The owner looks for a product to sell in his own packing, not to copy Amazon's pack.
  - Selling price = Amazon price ÷ Amazon pack × pack used. Product cost = supplier unit cost × pack used.
  - Referral fee and VAT on that selling price. Shipping and packaging once, by the weight of that pack.
  - Example: Amazon 3 at £7.99, supplier 12 at £8.15, 0.47 kg each: pack of 3, cost £2.04, referral £0.64, VAT £1.33, shipping £2.07, packaging £0.12, gross profit £1.79.
  - Example: Amazon 12 at £24.00, supplier 6 at £4.08: pack of 6, selling price £12.00.
  - This replaced "per unit" costing, which charged full shipping on one single unit.
- **Parcel weight and slab (29 Dec 2026):** the working shows the total weight and how it was made ("1.72 kg ÷ 6 = 0.2867 kg each, × 6" = 1.72 kg; from the file, the Regal list, typed, or estimated from the size), then the slab it falls in and the price of every slab: "Shipping: 1.72 kg → under 2 kg slab (under 2 kg £2.07 · 2–15 kg £2.70 · over 15 kg £4.59)". Packaging the same. The amounts did not change.
- **Labels:** every line of the working says Amazon, Supplier or Settings. Each figure shows how it was worked out (28 Dec 2026): "Referral fee (£18.00 × 15%)", "VAT 20% inside the price (£18.0000 ÷ 120 × 20)", the sum of the total cost, the gross profit, margin and ROI. The result is called **Gross profit** (the Google Sheet column stays "Net Profit", the script looks for that name).
- **Rounding (owner, 28-29 Dec 2026: "use ceil", "4 decimal places"):** every amount is worked out to 4 decimals, the 4th rounded up: unit cost (£3.62 ÷ 10 = £0.3620, × 4 = £1.4480, never more than the pack price), selling price of the part sold, referral fee, VAT. They are added up with 4 decimals and shown like that in the working; the gross profit is shown in pennies (£21.7200 − £10.5160 = £11.2040, shown £11.20).
- **Referral:** price × rate, minimum £0.25. Which rate (owner, 30 Dec 2026: "keepa is calculating fee and category correctly, we need correct and precise information"), in this order:
  1. The special fee % or the fee category chosen by hand for this listing.
  2. **Keepa's own referral fee % and category of this listing** (`feeByKeepa` in `src/lib/profit.ts`; "8% Gels & Blocks · Keepa"). It comes in the same answer as the monthly sales, no extra token. Keepa's percentage is for one price and worked out from pennies (£0.60 of £7.49 = 8.01%), so the row of Amazon's fee table that gives it at that price is used, and the fee stays right when the pack or price differs. A percentage no row has (7% electronics) is used as it is.
  3. **Saved fee of the same sub-category (31 Dec 2026, owner's idea: "for the ones that are not profitable, we can use the saved sub category fees"):** what Keepa said about one listing serves the others with the same category path (last two steps, read on the listing's own Amazon page; `savedFeesOf` in `sales-store.ts`, `/api/keepa` "fees", 180 days). Not the %, but the row of the fee table is used, so a dearer product gets its own rate. Answers that contradict each other: the higher fee, marked "estimate". A sub-category nothing is known about: Keepa is asked for one listing, last in the row.
  - **Labels:** "Amazon fee 8% ✓ checked" (green) = Keepa's fee for this very listing; "same sub-category"; "set by you"; "estimate". **Best and Good need the tick**: until then "WAITING FOR FEE". Also when Keepa has no fee for it: it is then looked up in Seller Central and typed as Special fee %. The Shortlisted page shows "✓ Amazon fee checked".
  - The department ("Grocery") says nothing sure about the fee: food pays 5%, air fresheners in Grocery 8%. Sellers also file products wrongly (a silver polish under Beauty > Gel Polish). So a profitable listing always gets its own check.
  - **Price history table (31 Dec 2026) in the Keepa panel:** Buy Box, Amazon, lowest new, list price, new offers, sales rank; now, against 90 days, 90 / 180 / 365-day average and the range of 365 days. Information only. Comes with the Keepa button (3 tokens, as before); an answer kept from before needs Refresh.
  - The Keepa panel shows Sub, Root, Tree, Type, website and sales rank display group, like Keepa's own page.
  - **Keepa has no fee for some listings (1 Jan 2027, owner's product 139: three scourers at 5% "estimate", the fourth "13% ✓ checked").** Then, in this order: the saved fee of its sub-category, by the path read on Amazon or the one Keepa has for the listing (Keepa gives the path also without a fee); then the fee of other results of the same product: **"13% · estimated from search results"** (owner's wording; the tooltip names the ASINs; when they differ, or were given at a price where another rate counts (8% at £7.99 says nothing sure about £19.99), the higher one). A listing whose own fee Keepa gave at another price (15% at £26.35, sold at £9.00: product 8) is worked out the same way, its own fee and the others together. No tick: Best and Good still need the listing's own fee, or one typed from Seller Central.
  4. Until Keepa has answered: the rate of the Amazon category we read, always marked "estimate". Only the closest listing's page is read for a category; the others use it for the estimate and say "category not read" (a 3-pack in Beauty was shown as Grocery). "Jewellery Accessories > Cleaning & Care" is not jewellery (Goddards silver polish was charged 20%).
  - A sales number from before 30 Dec 2026 has no fee: Keepa is asked once more for it, 1 token. Losses, low profit and Amazon's own offers are still not asked by themselves; the Keepa button brings their fee too.
  - Shortlisted page: waiting products get Keepa's fee as well (1 token each, once). The profit, margin and ROI shown are the corrected ones, with a line saying what they were that day. The working in Details and the Google Sheet row stay as they were.
  - **Keepa gives the category fee and history only (owner, 31 Dec 2026: "we are not going to rely on keepa for pricing, we only need pricing history not the calculations").** The selling price is the one read on Amazon and the profit is our own calculation.
  - A checked fee is kept 180 days, the sales 14 days; meanwhile the tick stays.
  - Looked at and not used: Amazon's Product Fees API (owner: too many checks and limits for the seller account); Amazon's Revenue Calculator (`sellercentral-europe.amazon.com/revcalpublic`: few tries, owner), only for a last check by hand. The app and the extension never work inside Seller Central.
  - Most 15%
  - Beauty/Health 8% to £10, then 15%
  - Grocery 5% to £10, then 15%
  - Home 8% to £20, then 15%
  - Kitchen 15%
  - Tools 13%
  - Baby 8% to £10, then 15%
  - Clothing 5% to £15, 10% to £20, then 15%
  - Vitamins 5% to £10, then 15%
  - Pet 5% to £10, then 15%
  - Jewellery 20% to £225, then 5%
  - **Special fee % (27 Dec 2026):** next to the fee category in the working: a referral fee % for this one listing. It replaces the category's fee (minimum £0.25 stays); empty = the category again. The special fee and a category chosen by hand are both kept per EAN + ASIN (`listing_edits.fee_pct`, `fee_preset`).
- **Amazon unit price (27 Dec 2026):** price ÷ pieces in the listing, shown next to the price and in the side-by-side table (not in the working since 28 Dec 2026: it was taken for a part of the sum). Information only, never used in the profit.
- **VAT:** 20% is inside the Amazon price: price ÷ 120 × 20 (= price ÷ 6). The digital services fee (2% of referral) is off by default.
- **Shipping / packaging slabs:** under 2 kg £2.07 + £0.12; 2–15 kg £2.70 + £0.35; over 15 kg £4.59 + £0.35.
  - Weight of one piece, in this order: typed by the owner; the file's Weight column (the whole supplier pack ÷ pack); the Regal list; else estimated from the size.
  - **Typed weight (26 Dec 2026):** click ✎ at Weight on the supplier panel and type the weight of ONE piece ("0.47" or "470g"). Kept in `product_weights` per EAN (title + size without a real EAN). An empty box removes it. The website never replaces it.
  - **Weight from the website:** switched off on 28 Dec 2026 (numbers only from the sheet); without a weight in the sheet it is typed or estimated from the size.
- **Gross profit, margin, ROI and break-even** = (cost + packaging + shipping) / (1 − rate − 1/6).
- **Tabs per product:**
  - **Profitable:** gross profit ≥ "Profitable from" (default £0.50) AND the brand confirmed on the product page or added by the owner. Profitable listings whose brand is still unchecked are shown in this tab with an amber "PROFIT · CHECK BRAND" label and an orange stripe, and counted apart: "Profitable (1 + 1 to check)".
  - **Rule for every tab:** its number is counted with the same test that fills the list.
  - **Low profit:** £0 to £0.50, yellow.
  - **Not profitable:** red.
  - **All**, **Sold by Amazon**, **Private label**, **Other variants**, **Other sizes**.
  - **Seller and Sold by Amazon (29 Dec 2026):** every listing whose Amazon page was read shows "Seller <name>" (the main offer's seller, with the number of offers), orange when it is Amazon itself; also in the side-by-side table, on the Shortlisted page and in the CSV ("Sold by", "New offers", last columns). The tab "Sold by Amazon" lists the matches Amazon itself sells; they stay in Profitable, All and the others too, and profit does not change. In the left panel "Sold by Amazon (N)" lists only the products that have such a match; jumping to another product goes back to All. A shop with Amazon inside its name is not Amazon.
  - **Suspicious profit, price not marked OK (`price_checks`):** from the "Suspicious from £" amount in Settings (27 Dec 2026; default £3, 0 = never; kept in the browser like the other profit settings); listed in the Profitable tab (26 Dec 2026; before, under Not profitable) with the same amber amount, red stripe, "CHECK THE PRICE" label and "Price is OK" button. Counted in "+ N to check", never as profitable until the price is marked OK.
- **Order of the products (26 Dec 2026):** "As in the file", "Profitable first, then the others" or "Highest profit first". Groups: profitable, to check (price or brand), low profit, the rest, not searched. Product numbers stay the file's. The order is taken when chosen, when a file has finished loading and with "Sort again", never while working, so no card moves away. Remembered per browser. On a big file every product's profit is worked out first ("Sorting…" shows meanwhile, about 10 seconds for 1,663 products with 14 listings each); photos, weights and prices that arrive never start that work again, and only the order picked last is applied.
  - **"Highest profit a month first" (31 Dec 2026)** is a fourth, extra choice; the others are unchanged. Inside the same groups, by the best "How to sell this case" profit a month; not known comes after. It waits until the saved sales are read.
- **How to sell this case (31 Dec 2026, owner: "a popup, more focused; it must be meaningful and add value"; `src/lib/sell-case.ts`, `src/components/sell-case.tsx`):** a green button in the card's head with the short answer ("pack of 3 · £2.42 a case"). Shown only for a case of more than one with a pack size that earns "Profit from £" or more.
  - The popup says first which pack size to sell and why, then every pack size surely sold on Amazon (best first): price, profit a sale, a case, your sales and profit a month, each with its working. Units left over after splitting the case are taken off its profit. A listing bigger than the case is worked out whole (one sale needs two cases); the card still shows the part of it.
  - Your share = sales a month ÷ (sellers now + you). A rough guide, and the popup says so. Sales: Amazon's number, else Keepa's, else the estimate from rank drops. Nothing known: "not known", never a guess.
  - Pack sizes that divide the case and have no sure listing: the lowest price that earns the limit, against today's cheapest price each. When such a size has a listing that is not counted (price to check, by eye, Amazon), the line says so and "worth a look" is left out (1 Jan 2027).
  - Not counted, and said: listings to check by eye, sold by Amazon itself, prices to check (£3 or more profit).
  - One listing per pack size: the one with most profit a month. Keepa and AI are never asked by it.
- **Number of offers (31 Dec 2026):** 100 or more is a misread page ("£18.99" + "9 offers from" = 999) and is not shown or used.
- **Jump to a product (26 Dec 2026):** one box for product number, supplier code, EAN (from 6 digits), title words or ASIN (from 5 characters), with a list of up to 8. An ASIN opens its tab and marks the listing. The two "Jump to last ..." buttons stay.
- **Amazon is the seller (1 Jan 2027, owner: "background of this bar should be different, like amazon's yellow"):** the whole bar is yellow and the Seller label orange, in every tab. The stripe on the left still shows the profit.
- **Colours:** stripe on the left of each listing plus a label (PROFIT green, LOW PROFIT yellow, NOT PROFITABLE red).

- **Rules (29 Dec 2026, owner: "make rules for me"; `ruleOf` in amazon-workbench.tsx):** every match gets one label with its reason, checked in this order:
  1. Surely the same product: brand read on the Amazon page, size in the title (or on the product page, or typed), all title words, pack clear. Else **CHECK BY EYE** and why. "Add as a match" by a user counts as sure.
     - **Kits (30 Dec 2026):** "kit", "set", "bundle" or "cloth" in Amazon's title but not in the supplier's = CHECK BY EYE, never Best or Good, and no automatic Keepa (Goddards polish + cloth kit was BEST with only the polish costed). "Set of 6" and "6 pack bundle" are counts.
     - A "cloth" is no kit when your title is cloths, wipes or dusters (TEAR N WIPE, product 37, 1 Jan 2027).
     - **Numbers in the name (31 Dec 2026, QA round on the live list):** a number of your product's name that Amazon's title lacks = CHECK BY EYE "number not in the title: 123". ORAL B 123 was BEST with "Oral-B 3D White", PERFECT SCENTS 3 SCENTS was GOOD with a dehumidifier. "1-2-3" is 123. Not numbers of a name: sizes, packs, counts ("10 pads"), prices, percentages, measurements, the brand's own (1001). The AI does not overrule it.
     - **Sugar (1 Jan 2027, product 1295):** TATE & LYLE SUGAR is not "Golden Caster Sugar": caster, icing, golden, demerara, brown, cubes ... that your title does not name = CHECK BY EYE.
     - **"3 SCENTS" (31 Dec 2026, owner's products 556 and 558):** one refill that changes between 3 scents, not 3 pieces. "Refill 3 Pack" is 3 of them; it was costed as 1, a third of the real cost, on the Perfect Scents "3 SCENTS" products (510 was BEST with £1.51, really £0.20). Amazon's title must say "3 scents" or "3volution"; "3x", "Pack of 3" and "250ml" do not count as the 3. A plug-in device with refills is a kit.
     - **"Fresh" in a scent (31 Dec 2026):** COTTON FRESH is not found in "Cotton Whisper Air Freshener". CARPET FRESH, AIR FRESH, ROOM FRESH may still be "freshener".
     - **Assorted packs (31 Dec 2026):** a listing "Assorted", "variety", "mixed scents" that lacks a word of yours = CHECK BY EYE, also when the AI says "same product" (CARPET FRESH PINK was BEST with "Assorted 2 x 350g").
     - **L'Oreal (31 Dec 2026):** "x2 L'Oreal ... 300ml" is a pack of 2, not "2 L"; it was costed as 1.
  2. Gross profit from the "Profit from £" limit (£0.50). Else no rule label (LOW PROFIT / NOT PROFITABLE says it). This is looked at first, so a loss is never "check by eye".
  3. Sold by Amazon itself: **AMAZON SELLS · NOT TO ORDER**, never Best or Good. Kept only to see what the other sellers do (owner), with the number of other new offers. A profit of £3 or more without "Price is OK": **RISK**.
  4. Sales a month: **BEST** from 300, **GOOD** from 50, **SLOW** below that or when Amazon shows no number, **WAITING FOR SALES** when not read yet.
  - The limits (300, 50, £0.50) are in the side bar, kept per browser. "Best (N)" in the side bar lists only products with a BEST listing, highest sales first; while it is open no card moves, new ones come at the end, pressing Best sorts again. Also a "Best" tab per product and the last CSV column "Rule".
  - The sales number is for the whole listing, shared by all its sellers.
- **Monthly sales on every match (29 Dec 2026, owner: "without that there's no use"; `src/lib/sales-store.ts`, `src/components/sales-chip.tsx`):**
  - Two chips, so it is clear who says it (owner): green **"Amazon sales 100+ a month"** = the "bought in past month" label read by us on Amazon's search page, or on the product page (extension 1.8.10), free. Violet **"Keepa sales 100+ a month · 9 rank drops"** = Keepa's number and how often the sales rank improved in 30 days; "about 12 a month (estimate)" = rank drops only, when there is no number (usually under 50); "no data"; "waiting".
  - Keepa is asked by itself, 1 token a listing (no Buy Box), up to 100 listings a request, in this order (`keepaTurn`; the page being looked at first, then the other pages): 1. gross profit from "Ask Keepa from £" (side bar, £1); 2. profitable with an Amazon number; 3. the other profitable ones. **Never by itself (owner, 30 Dec 2026): sold by Amazon itself, a loss or low profit, or not close enough (below).** For those there is the Keepa button. 9 tokens are always left for the Keepa buttons. It runs while the page is open; the left panel shows how many are done, how long the rest takes, and "Pause".
  - **Close enough, or no token (29 Dec 2026, owner: "different products that are not even close but Keepa used tokens"):** brand read on the page, size and pack sure, and **the product's own name in the title**. The own name = the supplier's title words that are not everyday words: FLEECE NAVIDAD, LAVENDER, COTTON DRY; also a soft word alone after the last dash (COUGH DROPS - ORIGINAL). Everyday words (liquid, spray, women, toilet) may be missing. Another use is never close: hand wash, shower / body wash, bath, deodorant / body spray, shampoo, conditioner. Measured on 251 Regal products with their real Amazon titles: 690 listings asked before, 493 now. The Keepa button still works on any listing.
  - **Words for the same thing** count as found (title match everywhere): bodywash = body wash = shower gel; kitchen towel = kitchen roll; tabs = tablets; deodorant = deo = antiperspirant = APA.
  - CHECK BY EYE names the reason: "name not in the title: lavender", "title word missing: liquid", "another product: hand wash · yours is bath".
  - The rules use Amazon's number, else Keepa's; an estimate never makes a listing Best or Good.
  - Kept 14 days for all users (table `sales`). Also on the Shortlisted page and in the CSV ("Sales a month").
- **Keepa (29 Dec 2026, `src/app/api/keepa/route.ts`, `src/lib/keepa.ts`, `src/components/keepa-box.tsx`):** a "Keepa" button on every Amazon listing, in every tab (in the matches under the £ figure at the right), and on the Shortlisted page. The buy box data is asked only when it is pressed (owner).
  - Shows: bought in past month, sales rank (now, 90-day average), rank drops in 30 and 90 days, Buy Box price (now, 90-day average, lowest, highest), who has the Buy Box and Amazon's share of 90 days, Amazon's own offer and how often it was out of stock, new offers, this listing's price against the 90-day average, the gross profit if it sells at that average, and price and rank charts of 90 days. Information only: no tab, profit or label changes.
  - The owner's plan is Keepa Pro: 1 token a minute, 60 at most. One listing costs 3 (1 + 2 for the Buy Box). An answer is kept 7 days for all users (table `keepa`) and opens without tokens ("Keepa ✓"); "Refresh" asks again.
  - No tokens left: the button and the panel count down ("Shows in 2 min 05 s") and open by themselves. Several wait in the order they were pressed; "Cancel" gives up the place.
  - Render env `KEEPA_API_KEY`. The key never reaches the browser or the log.

## 8. Supplier cost and photos

- **Cost:** the file's cost column (pack or unit), else the Regal price list by EAN (`public/regal_costs.json`); the built-in Regal sheet is `public/regal_sheet.json`.
- **Supplier's product search link (/offers, 25 Dec 2026, `src/lib/supplier-site.ts`):** the owner searches any product on the supplier's website and pastes that address. The searched word becomes `{q}` (known parameters such as q, s, search; `/search/word`; or `{q}` typed by hand).
  - Every card then has "Find on <website>: code · EAN · title", each opening that search for the product.
  - Remembered with the column choice, so each supplier's files keep their own link. The Regal layout starts with Regal's search; any other new file starts empty (Regal's links never show for another supplier).
  - A plain website address still finds photos by trying the usual search addresses, but gives no links; the panel says so.
  - Supplier code column: the column shown as "Supplier code", else one named Code / SKU / Item code, else "No" in the Regal layout.
- **Real EAN only (25 Dec 2026):** an EAN that is empty, all zeros, one repeated digit or has fewer than 7 digits after the zeros (`0000000062671`) is never searched. A zero EAN "fitted" every page, so other products without a barcode got the photo of C FOLD HAND TOWELS. The card says "not real" next to it. It stays in the saved-result key, so searched products are not lost.
- **Photos:**
  - **Shown as soon as a file is loaded (28 Dec 2026):** the photo found on an earlier day (asked once for the whole file, `POST /api/supplier-photo`), else Regal's own address for the product code. The browser loads it with the card. The background then checks every photo, the page being viewed first; a photo found is never dropped because the page changed meanwhile.
  - The file's photo column, else regalsales.co.uk by EAN (`/api/lookup`), else, on /offers, the supplier's website. The card links to the page the photo came from.
  - Regal: the photo named after the product number (`/product/image/mediumsmall/<No>_0.jpeg`), which is exact.
  - `/api/supplier-photo` searches by supplier code, EAN, then title, and takes the og:image or JSON-LD image. A code counts only when the page's address ends with it or the page gives it as its code, and a third of the title's words agree. Sites behind a login are skipped and the page says so.
  - A photo is kept under the EAN only when the EAN found it (two products can share one).
  - Lookups run in the background, 4 at a time, 90 s each; found photos are cached in `supplier_photos`.
  - "Get photo from supplier website now" button on each card.

## 9. Saving and records

- **Shortlist (29 Dec 2026):** the button on the offers page puts the ticked listings on the Shortlisted page (section 2). They are saved in Neon first, then added to the Google Sheet as a backup. A row already on the sheet is not added twice. When the sheet fails, nothing is lost: "Send again" on the page.
- **Google Sheet:** two more buttons work on ticked listings that are on the sheet:
  - **Update sheet:** writes only Net Profit, Selling Price (per unit), Sterling Price, Sterling Unit and Pack, and in Notes only the Finder's own text. Formulas, everything typed by hand (also inside Notes or in Description) and all other columns are never touched. The button is off until the sheet's script reports version 2.
  - **Remove:** only for sheet rows that are not on the shortlist; the rows are deleted after a red confirm box. A shortlisted product is removed on the Shortlisted page, which also deletes the sheet row it added.
  - **Updating the sheet script:** paste the new code but keep the `SHARED_PIN` line, which must equal Render `SHEET_PIN`. Then Deploy → Manage deployments → Edit (pencil) → Version "New version" → Deploy, which keeps the same link. "New deployment" makes a new link that must then go into `DEFAULT_SHEET_URL` or Render `SHEET_URL`. Full steps are in `sheets/README.md`.
  - Sheet web app (25 Dec script): `https://script.google.com/macros/s/AKfycbx2JNvN5J13jVlMxDg2YaG_zNXaII9XgI4243hvqJqM-kBMgtRKGHKBSLtRo8bwUE-KPw/exec`, the default in `src/lib/sheet.ts`. Render env `SHEET_URL` overrides it.
  - `/api/sheet` relays the actions check / append / update / remove / keys to the Apps Script (`sheets/finder-sheet-writer.gs`, 25 Dec version); the server adds the PIN.
  - "Saved" marks come from the sheet itself (action `keys`); an old script keeps the browser's own marks.
  - **A tick is used once (26 Dec 2026):** after a successful Shortlist, Update or Remove those listings are unticked, so an added listing never waits under Update or Remove. To update or remove, the owner ticks listings and presses the button. When the sheet gives an error the ticks stay.
  - **Clear ticks (26 Dec 2026):** next to the ticked count; unticks every listing of the file, on all pages, with Undo. The sheet is not changed. Listings added as a match on an earlier day come back unticked when the file is loaded; only adding one ticks it.
  - A listing can be ticked only once its brand is confirmed. "Download ticked" makes a CSV.
- **Database for 100,000+ products (28 Dec 2026, `src/lib/db.ts`, schema `finder`):**
  - Fresh start on 28 Dec 2026 (owner's order): the step to version 3 deleted every record and all tables used before; only the admin login is made again. It can never run twice.
  - A product is found by a 16-byte fingerprint of its key; its Amazon result is stored compressed (about 2.2 KB instead of 11.5 KB). Brand and seller are stored once per ASIN.
  - Tested with 100,000 products and 1,300,000 listings: about 444 MB; one page of results in about 10 ms.
  - Searching takes about 32 seconds a product (median of the 1,663 Regal products).
- **Neon tables:**

  | Table | Holds |
  |---|---|
  | `products` | search register and results |
  | `listings` | product-page reads with the category path, 30 days |
  | `shortlist` / `shortlist_views` / `shortlist_events` | shortlisted products, who has seen them, their history |
  | `sales` | monthly sales per listing: Amazon's label, Keepa's rank drops, Keepa's referral fee and category, 14 days |
  | `search_claims` | who is searching which product now, one day |
  | `keepa` | Keepa answers, one per ASIN, 7 days |
  | `ai_reads` / `ai_usage` | AI reads and usage |
  | `uploaded_files` | file list with progress and the last save position |
  | `offer_images` | photos from offer sheets |
  | `supplier_photos` | photos found on supplier websites |
  | `added_matches` | listings added from Other sizes / variants |
  | `price_checks` | £3+ prices marked OK |
  | `product_weights` | weight of one piece: typed, or from the supplier's website |
  | `brand_reviews` | page-brand verdicts |
  | `listing_edits` | units, price, moved, size_text, fee_preset, fee_pct per EAN+ASIN |
  | `column_choices` | the owner's column choice per set of column names |
  | `ext_log` | extension log |

- **Uploaded files list:** "Load file" shows the saved results with no Start needed. It jumps to the product of the **last save to the sheet**, else the product **searched most recently**. Never-searched files say so.
- **Start button and its note (1 Jan 2027, owner: "what is this?"):** the button says how many are left ("Start search · 165 left"); the note says how many are searched, how many are not, from which product it goes on, and how many are skipped because they are not on the supplier's website. Skipped products are never counted as left (it said "carry on from product 12" for a product that is never searched).
- **Fast loading (never slows the PC):**
  1. `/api/checked` `summary` tells which products were searched and when; this is tiny and returns in under a second. Placeholder cards ("Loading the saved result…") show at once.
  2. Full results load in the background: the page you land on first, then 200 at a time with a pause between batches.
  3. While loading, the AI, brand, photo readers and the shared word/brand lists wait. Matches and profit flags are cached per result object, and the profitable count is worked out in idle time.
  4. Start reuses the results already on the page instead of fetching them again.
- **Render bandwidth (28 Dec 2026; free plan 5 GB a month, the December allowance was used up):**
  - Supplier photos are loaded straight from the supplier's website, never through our server unless that is refused. Before, the photo check sent every photo of the file through Render on each load (1,663 for the Regal list).
  - Saved results are also kept in the browser (`src/lib/result-cache.ts`) and used only when the server confirms the same search time, so a second load downloads only new or changed products.
  - The word list (30 days) and price lists (1 day) are kept by the browser.

## 10. Screen layout

- **Left panel:**
  - supplier file box, Columns, Search options (From–to, fresh, refresh), Start/Stop
  - "Matches in every product" (Best | Profitable | All | Sold by Amazon), Rules for Best and Good, monthly sales progress
  - Shortlist, Google Sheet, Download ticked
  - More (search one product, results files)
  - at the end, one-line status: AI is paused / AI reading · n of N, product pages reading, AI today
- **Top bar:** Hide panel, nav (Regal lookup, Amazon matching, Supplier offers), BUILD, Settings (sheet link and PIN, profit settings, Regal check).
- **New version (1 Jan 2027):** a page that stays open keeps the old app. It asks `/api/version` every 5 minutes and when you come back to the tab; then "New version · Reload" shows beside BUILD. It never reloads by itself.
- **Results:**
  - **Pages of 50 products** (Previous / Next / page list, top and bottom). "Jump to top" at the bottom. Cards redraw only when their own data changes.
  - "Jump to last searched" (most recent search) and "Jump to last saved to sheet" (latest save).
- **Product card:**
  - **Left:** supplier photo, title, size, pack, pack price, unit cost, weight, brand, EAN; cost source; Regal / Amazon search links.
  - **Right:** the listings.
- **Compact cards (31 Dec 2026, owner: "I can barely see 1 product in card ... smaller fonts, but #000 for text"):** one block at the end of `globals.css` holds all sizes. At 1232 × 750 five listings fit instead of two, with nothing left out: supplier column 196 px with a 116 px photo, count and Sort on one line above the tabs, photo 58 px, the title alone on its own full line on top (owner: "that is most important info"), the rule and all facts and the ASIN line in one flow, profit, "Move to" and Keepa at the right. A card is never higher than the window. With the left panel open on a small window (results 641 to 760 px wide) the profit goes on a line below the facts, so title and facts have the full width. **All text of the app is #000** (owner, 31 Dec 2026); coloured text is left only for profit / loss, errors, done marks and links; tinted labels keep their background. In the opened comparison the boxes (price, pack, fee) have a narrow column of 168 px and the calculation has all the rest.
- **Listing row:**
  - **Left:** title with matched words highlighted; chips Size ✎ / Pack ✎ / Price / Fee / Sales; then ASIN + Copy + Product page + Price history (Keepa), Brand, Seller, title-word chips.
  - **Right:** "Move to…" dropdown level with the title, then the profit with its label on one line, then "per unit/pack · margin · ROI".
  - Click a row for the side-by-side comparison, the cost breakdown and editable price / pieces / fee.

## 11. Rebuild checklist

1. Next.js app with the pages above; Neon via `DATABASE_URL`; API routes as listed in section 9 plus `ai-read`, `amazon`, `sheet`, `lookup`, `supplier-photo`, `files`, `checked`, `ext-log`.
2. Chrome extension (MV3) with bridge, background and runner as in section 4.
3. The lib rules: `unit-size.ts`, `title-reader.ts`, `title-match.ts`, `specs.ts`, `pack-count.ts`, `profit.ts`, `private-label.ts`, `offer-file.ts`, `checked.ts`.
4. Render service from the branch, with the env vars in section 1.
5. Test with the Regal list (1,663 rows) and the cases named here: Colgate Twister, Pledge Pack (2, …), Prowrap 300mm x 300m, Regina 4pk, Zoflora Lemon Zing.
6. **QA after every build (owner, 31 Dec 2026):** read every Best, Good and Profitable listing of the live list, recalculate each profit apart from the app's own code, compare name, number, scent, size, pack and fee tick with the supplier's title, and report by product number. First round: 1,310 listings, no wrong sum; wrong matches 106, 503, 668 and wrong pack 1014 fixed. Opening list pages in a browser lets the app read titles with AI (counted in "AI today").
