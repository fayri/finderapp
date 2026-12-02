# Product Finder Chrome extension

Runs the FinderApp Amazon UK search in your own Chrome (UK connection, your cookies, £ prices).

Install (once per computer):
1. Unzip the folder somewhere permanent (e.g. Documents\product-finder-extension).
2. Chrome -> chrome://extensions -> turn on "Developer mode" (top right) -> "Load unpacked" -> pick the folder.
3. Open https://finderapp-b34e.onrender.com/amazon and reload it: it says "Product Finder Chrome extension connected".

Use: upload the supplier file, check the columns (Title, Size, Pack, EAN, image; Unit cost optional),
press Start search. A pinned amazon.co.uk tab opens: leave it open until the run finishes (about 25 s a
product). Results and profit appear on the page; tick listings and press "Download selected".

Rules: brand + size must match; title and pack optional; every results page incl. "more results";
£ prices only (product page when the search card has none); delivery postcode EC1A 1BB; 3 s between
Amazon requests; if Amazon shows a check page or CAPTCHA the search stops (it is never clicked).
Profit: ProfitPeek method, FBM, Pro seller (no per-item fee), shipping £2.07, packaging £0.12,
2% digital services fee on the referral, VAT 20%; fee category per listing (default 15%).
