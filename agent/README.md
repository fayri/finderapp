# Amazon UK search in the user's own browser (owner's choice, 1 Dec 2026)

Searching from the Render server (Frankfurt) gave no prices, Amazon checks and 10 minutes a product.
So the search runs in Claude's built-in browser on the owner's computer (UK address, £ prices):

1. `python agent/build_runner.py SUPPLIER.xlsx runner.js [--start N --limit N]` (columns: Title, Size, Pack, EAN, Image URL, Brand optional).
2. Claude opens https://www.amazon.co.uk/ in the built-in browser and runs runner.js with javascript_tool.
3. Claude polls `window.__finder` ({state, done, total, requests, deliver, error}) until `done` / `blocked`.
4. Claude reads `window.__finder.results` (in chunks) into results.json and sends it to the owner.
5. Owner opens FinderApp /amazon -> "Open results file" -> same table (supplier on top, brand+size matches,
   checkboxes, "Download selected").

Rules: same as backend/search_cascade.py (brand + size required; title, pack optional; all pages incl. "more
results"; £ prices only, product page when the search page has none; 3 s between requests; a CAPTCHA stops the run).
