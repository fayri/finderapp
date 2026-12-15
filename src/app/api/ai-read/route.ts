// AI title reader (owner, 14 Dec 2026: rules keep misreading pack counts - "6 x 3 Vac Sacs", "Pack of 3 Satchets",
// "3 x Zipper Bags (45 Bags)"). Claude reads each Amazon listing title (and the product page's details when known)
// against the supplier's product and says how many of the supplier's units one listing holds.
// Anthropic's API (not a free tier that trains on the data). Answers are kept in Neon by ASIN + supplier size + title,
// so a listing is read once.
//   POST {supplier:{title, size, pack}, listings:[{asin, title, page?}]}
//     -> {ok, reads:{ASIN:{units, perItem, sameSize, confidence, reason}}, model, error?}
// Render settings: ANTHROPIC_API_KEY (required); AI_MODEL (optional, default claude-haiku-5-5).
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import type { AiRead } from "@/lib/ai-read";

export const maxDuration = 60;
const dbUrl = () => (process.env.DATABASE_URL || "").trim();
const apiKey = () => (process.env.ANTHROPIC_API_KEY || "").trim();
const model = () => (process.env.AI_MODEL || "claude-haiku-5-5").trim();

let ready: Promise<unknown> | null = null;
function sql() {
  const q = neon(dbUrl());
  if (!ready) {
    ready = q`create table if not exists ai_reads (
      key text primary key, asin text not null, result jsonb not null, model text not null default '', read_at timestamptz not null default now()
    )`.catch((e) => { ready = null; throw e; });
  }
  return { q, ready };
}

const str = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const hash = (t: string) => createHash("sha1").update(t.toLowerCase().replace(/\s+/g, " ").trim()).digest("hex").slice(0, 12);
// v3 (15 Dec 2026): the supplier's title is part of the key. Before, a read for one supplier product was reused for another
// with the same ASIN and size (Alberto Balsam Coconut SHAMPOO got the answer made for the Coconut CONDITIONER).
const keyOf = (asin: string, size: string, title: string, supplierTitle: string) =>
  `v3|${asin}|${size.toLowerCase().replace(/\s+/g, "")}|${hash(title)}|${hash(supplierTitle)}`;

const SYSTEM = `You read Amazon UK listing titles for a reseller. The reseller buys a product from a supplier and wants to know,
for each Amazon listing, how many of the SUPPLIER'S UNITS one Amazon listing (one purchase) contains.

The supplier's size says what ONE supplier unit is:
- a volume or weight ("185ml", "500g", "1L"): one unit = one item of that size;
- a count ("3pk", "15's", "10 pack"): one unit = one pack holding that many pieces (sachets, bags, sponges, rolls...).
The supplier's "pack" (case size) does NOT matter here: ignore it.

How to read titles:
- "6 × 185 ml", "6x185ml", "185ml x 6", "Pack of 6", "6-pack", "Multipack of 6" = 6 items.
- "3 x Zipper Bags (45 Bags)" for a 15's supplier = 3 units (3 boxes of 15 = 45 bags).
- "6 x 3 Vac Sacs" for a 3pk supplier = 6 units (6 packs of 3). "3 x 3 Vac Sacs" for 3pk = 3 units.
- "(Pack of 3 Satchets)" for a 3pk supplier = 1 unit (one pack of 3 is the supplier's unit).
- "Pack of 15" for a 15's supplier = 1 unit.
- Measurements are not counts: "(200x150mm)", "50 x 70 cm", "30 x 20 x 10 cm" describe one item's size.
- "30 x 20cm Towels" usually means 30 pieces of 20 cm, unless it reads as one item's dimensions.
- "2 X Brand ..." at the start = 2 items. "3x Umbro ...", "2 Packs of ...", "Case of 12", "(12)" after the size,
  "Pack (3)" = that many items.
- "9 x 25ml Sachets (3 Pack)" for a "3 Sachets" supplier = 3 units; "12 Sachets" for "3 Sachets" = 4 units;
  "2 x ... 3 x 25ml Sachets" = 2 units; "3 x 25ml Sachets (2)" = 2 units.
- "+50% free", "XL", "Mega value", "Bonus pack" do not add items: one bottle is 1 item.
- Product page details (e.g. "Number of items: 6", "Volume: 50 ml") are facts: prefer them when they are clear.
Same product: is the listing the same product as the supplier's - same brand, same product line and the same variant
(scent, flavour, colour, formula)? Supplier titles carry trade words that Amazon titles often leave out: pack type ("maxi
pack", "value pack", "twin"), "plastic free", "(wsl)", "(P)", "CO:PL", "NEW", price marks ("pm1.49", "£2.99") - their
absence does NOT make it another product. Examples: "HUGGIES BABY WIPES - PURE MAXI PLASTIC FREE" vs "Huggies Pure Wipes
12 x 60 wipes" = same product; vs "Huggies Natural Care Wipes" = different product; "RADOX SHOWER GEL - REFRESHED" vs
"Radox Feel Refreshed Shower Gel" = same; vs "Radox Feel Revived" = different. Another scent or variant name is a
different product ("UMBRO ... ROLL ON - IGNITE" vs "Umbro Power Roll-on" = different; "CUSSONS CREATION BODYWASH MALLOW
MAGIC" vs "Cussons Creations Panda-monium" = different). Another product type of the brand is different (carpet powder vs
vacuum sachets, self-tanning wipes vs intimate wipes, "Color Retouch" vs "Color Sensation"). Bundles, gift sets and mixed
packs of several different products are sameProduct false.

If the listing is a different size per item than the supplier's unit (e.g. 90g vs a 3pk of sachets, 250ml vs 185ml), set
sameSize false and give your best units anyway (units of the listing's own items).

Answer ONLY with a compact JSON array on one line (no code fences, no other text), one object per listing, in order:
[{"id": "<id>", "units": <whole number >= 1>, "perItem": "<what one listing item is, e.g. '3 sachets' or '185 ml'>",
  "sameSize": <true|false>, "sameProduct": <true|false>, "confidence": "high"|"medium"|"low", "reason": "<max 10 words>"}]`;

let lastReply = "";
async function askModel(supplier: { title: string; size: string }, listings: Array<{ id: string; title: string; page: string }>) {
  const user = `Supplier product: ${supplier.title}\nSupplier unit size: ${supplier.size || "(not given)"}\n\nAmazon listings:\n` +
    listings.map((l) => `- id ${l.id}: ${l.title}${l.page ? `\n  product page: ${l.page}` : ""}`).join("\n");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey(), "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: model(), max_tokens: Math.min(4096, 400 + listings.length * 160), system: SYSTEM, messages: [{ role: "user", content: user }] }),
    signal: AbortSignal.timeout(45_000),
  });
  const j = (await r.json().catch(() => ({}))) as { content?: Array<{ type: string; text?: string }>; error?: { message?: string } };
  if (!r.ok) throw new Error(`${r.status} ${j.error?.message || "AI request failed"}`);
  // Every {...} object in the reply is read, in an array or not (owner, 14 Dec 2026: a one-listing answer came back as a
  // bare object and failed with "Unexpected end of JSON input")
  const text = (j.content || []).filter((c) => c.type === "text").map((c) => c.text || "").join("");
  const arr = (text.match(/\{[^{}]*\}/g) || []).flatMap((o) => { try { return [JSON.parse(o) as Record<string, unknown>]; } catch { return []; } });
  const out = new Map<string, AiRead>();
  lastReply = text.slice(0, 300);
  for (const a of arr) {
    const units = Math.round(Number(a.units));
    if (a.id == null || !Number.isFinite(units) || units < 1 || units > 500) continue;
    const confidence = a.confidence === "high" || a.confidence === "medium" ? a.confidence : "low";
    out.set(String(a.id ?? ""), { units, perItem: str(a.perItem, 60), sameSize: a.sameSize !== false, sameProduct: a.sameProduct !== false, confidence, reason: str(a.reason, 120) });
  }
  return out;
}

export async function POST(req: Request) {
  let b: { supplier?: { title?: unknown; size?: unknown }; listings?: unknown };
  try { b = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  const supplier = { title: str(b.supplier?.title, 300), size: str(b.supplier?.size, 40) };
  const listings = (Array.isArray(b.listings) ? b.listings : []).slice(0, 30).map((l: { asin?: unknown; title?: unknown; page?: unknown }) => ({
    asin: str(l.asin, 10), title: str(l.title, 300), page: str(l.page, 300) })).filter((l) => /^[A-Z0-9]{10}$/.test(l.asin) && l.title);
  if (!supplier.title || !listings.length) return Response.json({ ok: true, reads: {} });
  const reads: Record<string, AiRead> = {};
  const keys = new Map(listings.map((l) => [l.asin, keyOf(l.asin, supplier.size, l.title, supplier.title)]));
  // saved answers first
  let db: ReturnType<typeof sql> | null = null;
  if (dbUrl()) {
    try {
      db = sql();
      await db.ready;
      const rows = (await db.q`select key, asin, result from ai_reads where key = any(${[...keys.values()]})`) as Array<{ key: string; asin: string; result: AiRead }>;
      for (const r of rows) reads[r.asin] = r.result;
    } catch { db = null; }
  }
  const todo = listings.filter((l) => !reads[l.asin]);
  if (!todo.length) return Response.json({ ok: true, reads, model: model() });
  if (!apiKey()) return Response.json({ ok: false, reads, error: "No ANTHROPIC_API_KEY in Render: the AI title reader is off." });
  try {
    // 10 listings a request, and one more try for a request whose answer can't be read (owner, 15 Dec 2026: 6 of 40
    // products in a test got a cut-off or empty answer)
    let failed = "";
    for (let i = 0; i < todo.length; i += 10) {
      const part = todo.slice(i, i + 10);
      let got = await askModel(supplier, part.map((l, k) => ({ id: String(k + 1), title: l.title, page: l.page })));
      if (!got.size) got = await askModel(supplier, part.map((l, k) => ({ id: String(k + 1), title: l.title, page: l.page })));
      if (!got.size) { failed = `the AI answer could not be read: ${lastReply}`; continue; }
      for (const [id, read] of got) {
        // "1", 1, "id 1": the number in it; a single listing takes the single answer
        const l = part[(parseInt(String(id).replace(/\D+/g, ""), 10) || (part.length === 1 ? 1 : 0)) - 1];
        if (!l) continue;
        reads[l.asin] = read;
        if (db) await db.q`insert into ai_reads (key, asin, result, model) values (${keys.get(l.asin)!}, ${l.asin}, ${JSON.stringify(read)}::jsonb, ${model()})
          on conflict (key) do update set result = excluded.result, model = excluded.model, read_at = now()`.catch(() => {});
      }
    }
    if (failed && !todo.some((l) => reads[l.asin])) return Response.json({ ok: false, reads, error: failed });
    return Response.json({ ok: true, reads, model: model() });
  } catch (e) {
    return Response.json({ ok: false, reads, error: String((e as Error)?.message || e).slice(0, 300) });
  }
}

export async function GET() {
  return Response.json({ ok: true, enabled: !!apiKey(), model: model() });
}
