// The supplier's website (owner, 25 Dec 2026: "there should be product search URL because if I switch to some other
// supplier then Regal's links will not work"). The owner searches any product on the supplier's website and pastes that
// address; the word searched for is replaced with each product's code, EAN or title. Used by the page and the server.
export const REGAL_SEARCH = "https://regalsales.co.uk/search?q={q}";
const WORD_KEYS = ["q", "s", "search", "query", "keyword", "keywords", "k", "term", "text", "search_query", "searchterm", "search_term", "w"];

/** A barcode that can be searched. "0000000000000", "0000000062671" or a short number says nothing: such a product is
 *  looked up by code or title (it got the photo of another product with a zero barcode). */
export function realEan(ean: string | undefined): string {
  const e = String(ean ?? "").replace(/\D/g, "");
  return e.length >= 8 && e.length <= 14 && e.replace(/^0+/, "").length >= 7 && !/^(\d)\1+$/.test(e) ? e : "";
}

export function siteUrl(site: string): URL | null {
  const t = site.trim();
  if (!t) return null;
  try { const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); return u.hostname.includes(".") ? u : null; } catch { return null; }
}
export const siteHost = (site: string) => siteUrl(site)?.hostname.replace(/^www\./, "") ?? "";

/** The search address with {q} where the words go, or "" when only the website's own address was given. */
export function searchTemplate(site: string): string {
  const u = siteUrl(site);
  if (!u) return "";
  const t = /^https?:\/\//i.test(site.trim()) ? site.trim() : `https://${site.trim()}`;
  if (t.includes("{q}")) return t;
  u.hash = "";
  const params = [...u.searchParams.keys()];
  const key = params.find((k) => WORD_KEYS.includes(k.toLowerCase())) ?? (params.length === 1 && /search|find|result/i.test(u.pathname) ? params[0] : undefined);
  if (key) { u.searchParams.set(key, "SEARCHWORDS"); ["page", "p"].forEach((k) => { if (k !== key) u.searchParams.delete(k); }); return u.toString().replace("SEARCHWORDS", "{q}"); }
  const path = u.pathname.match(/^(.*\/(?:search|find)\/)([^/]+)(\/?)$/i); // www.supplier.co.uk/search/soap
  if (path && !/^(result|results|index)(\.\w+)?$/i.test(path[2])) return `${u.origin}${path[1]}{q}${path[3]}${u.search}`;
  if (siteHost(site) === "regalsales.co.uk") return REGAL_SEARCH;
  return "";
}
export const searchLink = (template: string, words: string) => template.replace("{q}", () => encodeURIComponent(words));

/** The file's column with the supplier's own product code: a code-like name, the one you show as "Supplier code", or "No"
 *  in the Regal list (Regal names its product pages and photos after it). -1 when there is none. */
export function codeColumn(headers: string[], info: Array<{ col: number; name: string }> = [], regal = false): number {
  const shown = info.find((x) => /\b(code|sku|ref)\b/i.test(x.name) && !/barcode|bar code|tariff|commodity/i.test(`${x.name} ${headers[x.col]}`));
  if (shown) return shown.col;
  const named = headers.findIndex((h) => /^((product|item|stock|supplier'?s?)\s*)?(code|sku|ref)$|^(product|item|stock)\s*(no\.?|number)$/i.test(h.trim()));
  return named >= 0 ? named : regal ? headers.findIndex((h) => /^no\.?$/i.test(h.trim())) : -1;
}
