// AI title reader (owner, 14 Dec 2026: rules keep misreading pack counts - "6 x 3 Vac Sacs", "Pack of 3 Satchets",
// "3 x Zipper Bags (45 Bags)"). An AI model reads a listing title (and the product page's details when known) against
// the supplier's product and says how many of the supplier's units one listing holds and whether it is the same product.
// The page only sends titles the title reader (src/lib/title-reader.ts) is not sure about (owner, 15 Dec 2026).
// Models in turn (owner, 15 Dec 2026: "if one model gets out of credits, it should shift to another"): Gemini, then
// OpenAI, then Claude. A model whose key is refused, whose credit or daily quota is used up, or that is rate limited is
// skipped for a while and the next one answers. Answers are kept in Neon by ASIN + supplier size + title + supplier
// title, so a listing is read once whichever model read it. Every request's tokens are counted in ai_usage.
//   POST {supplier:{title, size}, listings:[{asin, title, page?}]}
//     -> {ok, reads:{ASIN:AiRead}, model, error?, allDown?}
//   GET -> {ok, enabled, model, providers:[{name, model, ready, downUntil, why}], today:[{provider, model, requests, listings, input, output}]}
// Render settings: GEMINI_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY (any of them; a model without a key is left out);
// optional GEMINI_MODEL (default gemini-3.5-flash-lite), OPENAI_MODEL (default gpt-6-luna), CLAUDE_MODEL (default
// claude-haiku-5-5; AI_MODEL still works), AI_ORDER (default "gemini,openai,claude").
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import type { AiRead } from "@/lib/ai-read";

export const maxDuration = 60;
const dbUrl = () => (process.env.DATABASE_URL || "").trim();
const env = (k: string) => (process.env[k] || "").trim();

type Provider = "gemini" | "openai" | "claude";
const NAMES: Record<Provider, string> = { gemini: "Gemini", openai: "OpenAI", claude: "Claude" };
const keyOfProvider = (p: Provider) => env(p === "gemini" ? "GEMINI_API_KEY" : p === "openai" ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY");
const modelOf = (p: Provider) => p === "gemini" ? env("GEMINI_MODEL") || "gemini-3.5-flash-lite"
  : p === "openai" ? env("OPENAI_MODEL") || "gpt-6-luna" : env("CLAUDE_MODEL") || env("AI_MODEL") || "claude-haiku-5-5";
const order = (): Provider[] => {
  const list = (env("AI_ORDER") || "gemini,openai,claude").toLowerCase().split(/[\s,]+/)
    .map((x) => (x === "chatgpt" || x === "gpt" ? "openai" : x === "anthropic" ? "claude" : x)).filter((x): x is Provider => x === "gemini" || x === "openai" || x === "claude");
  return [...new Set(list)].filter((p) => !!keyOfProvider(p));
};
// Skipped models (memory of this server; a restart tries them all again)
const down = new Map<Provider, { until: number; why: string }>();
const isDown = (p: Provider) => { const d = down.get(p); if (d && d.until > Date.now()) return d; if (d) down.delete(p); return null; };

let ready: Promise<unknown> | null = null;
function sql() {
  const q = neon(dbUrl());
  if (!ready) {
    ready = Promise.all([
      q`create table if not exists ai_reads (
        key text primary key, asin text not null, result jsonb not null, model text not null default '', read_at timestamptz not null default now()
      )`,
      q`create table if not exists ai_usage (
        day date not null default current_date, provider text not null, model text not null, requests int not null default 0,
        listings int not null default 0, input_tokens bigint not null default 0, output_tokens bigint not null default 0,
        primary key (day, provider, model)
      )`,
    ]).catch((e) => { ready = null; throw e; });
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
- a multipack ("2x45g", "4 x 90g"): one unit = the WHOLE multipack. "2 x 45g" or "Twin Pack" = 1 unit, "24 x 45g" = 12;
- a count ("3pk", "15's", "10 pack"): one unit = one pack holding that many pieces (sachets, bags, sponges, rolls...).
The supplier's "pack" (case size) does NOT matter here: ignore it.

How to read titles:
- "6 × 185 ml", "6x185ml", "185ml x 6", "Pack of 6", "6-pack", "Multipack of 6" = 6 items.
- "3 x Zipper Bags (45 Bags)" for a 15's supplier = 3 units (3 boxes of 15 = 45 bags).
- "6 x 3 Vac Sacs" for a 3pk supplier = 6 units (6 packs of 3). "3 x 3 Vac Sacs" for 3pk = 3 units.
- "(Pack of 3 Satchets)" for a 3pk supplier = 1 unit (one pack of 3 is the supplier's unit).
- "Pack of 15" for a 15's supplier = 1 unit.
- "12 packs of 100 sheets" for a "100 sheets" supplier = 12 units; "12 x 10 rolls" for a 10pk = 12 units;
  "24 rolls (6 x 4)" for a 4pk = 6 units; "2 x Brand ... 140g x 12 Packs" = 24 items (2 x 12).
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

// A model that can't answer now: out = skip it for waitMs (key refused, no credit, quota or rate limit used up)
class ModelError extends Error {
  constructor(message: string, public waitMs: number) { super(message); }
}
function classify(p: Provider, status: number, message: string, retryAfter: string | null): ModelError {
  const m = `${NAMES[p]}: ${status} ${message}`.slice(0, 240);
  const hour = 60 * 60_000;
  if (status === 401 || status === 403) return new ModelError(`${m} (key refused)`, 6 * hour);
  if (status === 402 || /credit|billing|balance|insufficient_quota|payment/i.test(message)) return new ModelError(m, 6 * hour);
  if (status === 404) return new ModelError(`${m} (model name not found: check the model setting in Render)`, hour);
  if (status === 429) {
    if (/per\s*day|perday|daily|requests per day|RPD/i.test(message)) return new ModelError(`${m} (daily limit)`, hour);
    const secs = Number(retryAfter) || Number((message.match(/retry in (\d+(?:\.\d+)?)s/i) || [])[1]) || 60;
    return new ModelError(`${m} (rate limit)`, Math.min(10 * 60, Math.max(20, Math.ceil(secs))) * 1000);
  }
  if (status === 400 && /quota|exhausted|limit/i.test(message)) return new ModelError(m, hour);
  return new ModelError(m, 2 * 60_000); // server error or a refused request: try the next model, this one again soon
}

type Answer = { text: string; input: number; output: number };
async function callModel(p: Provider, user: string, n: number): Promise<Answer> {
  const key = keyOfProvider(p), model = modelOf(p);
  const signal = AbortSignal.timeout(45_000);
  let r: Response;
  try {
    if (p === "gemini") {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, signal,
        body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 8192, responseMimeType: "application/json" } }),
      });
    } else if (p === "openai") {
      r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, signal,
        body: JSON.stringify({ model, max_completion_tokens: 8000, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: user }] }),
      });
    } else {
      r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" }, signal,
        body: JSON.stringify({ model, max_tokens: Math.min(4096, 400 + n * 160), system: SYSTEM, messages: [{ role: "user", content: user }] }),
      });
    }
  } catch (e) {
    throw new ModelError(`${NAMES[p]}: ${(e as Error)?.name === "TimeoutError" ? "no answer in 45 s" : String((e as Error)?.message || e)}`, 2 * 60_000);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const j = (await r.json().catch(() => ({}))) as any;
  if (!r.ok) throw classify(p, r.status, String(j?.error?.message || j?.error?.status || j?.error?.code || "request failed"), r.headers.get("retry-after"));
  if (p === "gemini") {
    const text = (j?.candidates?.[0]?.content?.parts || []).map((x: { text?: string }) => x.text || "").join("");
    const u = j?.usageMetadata || {};
    return { text, input: Number(u.promptTokenCount) || 0, output: (Number(u.candidatesTokenCount) || 0) + (Number(u.thoughtsTokenCount) || 0) };
  }
  if (p === "openai") {
    return { text: String(j?.choices?.[0]?.message?.content || ""), input: Number(j?.usage?.prompt_tokens) || 0, output: Number(j?.usage?.completion_tokens) || 0 };
  }
  const text = ((j?.content || []) as Array<{ type: string; text?: string }>).filter((c) => c.type === "text").map((c) => c.text || "").join("");
  return { text, input: Number(j?.usage?.input_tokens) || 0, output: Number(j?.usage?.output_tokens) || 0 };
}

// Every {...} object in the reply is read, in an array or not (owner, 14 Dec 2026: a one-listing answer came back as a
// bare object and failed with "Unexpected end of JSON input")
function parseReads(text: string, by: string): Map<string, AiRead> {
  const arr = (text.match(/\{[^{}]*\}/g) || []).flatMap((o) => { try { return [JSON.parse(o) as Record<string, unknown>]; } catch { return []; } });
  const out = new Map<string, AiRead>();
  for (const a of arr) {
    const units = Math.round(Number(a.units));
    if (a.id == null || !Number.isFinite(units) || units < 1 || units > 500) continue;
    const confidence = a.confidence === "high" || a.confidence === "medium" ? a.confidence : "low";
    out.set(String(a.id ?? ""), { units, perItem: str(a.perItem, 60), sameSize: a.sameSize !== false, sameProduct: a.sameProduct !== false, confidence, reason: str(a.reason, 120), by });
  }
  return out;
}

type Db = ReturnType<typeof sql> | null;
async function logUsage(db: Db, p: Provider, listings: number, a: Answer) {
  if (!db) return;
  await db.q`insert into ai_usage (day, provider, model, requests, listings, input_tokens, output_tokens)
    values (current_date, ${p}, ${modelOf(p)}, 1, ${listings}, ${a.input}, ${a.output})
    on conflict (day, provider, model) do update set requests = ai_usage.requests + 1, listings = ai_usage.listings + excluded.listings,
      input_tokens = ai_usage.input_tokens + excluded.input_tokens, output_tokens = ai_usage.output_tokens + excluded.output_tokens`.catch(() => {});
}

// One group of listings: each model in turn until one gives a readable answer
async function readGroup(db: Db, supplier: { title: string; size: string }, part: Array<{ title: string; page: string }>):
  Promise<{ got: Map<string, AiRead>; by: string; error: string; allDown: boolean }> {
  const user = `Supplier product: ${supplier.title}\nSupplier unit size: ${supplier.size || "(not given)"}\n\nAmazon listings:\n` +
    part.map((l, k) => `- id ${k + 1}: ${l.title}${l.page ? `\n  product page: ${l.page}` : ""}`).join("\n");
  const errors: string[] = [];
  let tried = 0;
  for (const p of order()) {
    const d = isDown(p);
    if (d) { errors.push(`${d.why} - skipped until ${new Date(d.until).toISOString().slice(11, 16)} UTC`); continue; }
    tried++;
    for (let attempt = 0; attempt < 2; attempt++) { // one more try when the answer can't be read
      try {
        const a = await callModel(p, user, part.length);
        await logUsage(db, p, part.length, a);
        const by = `${NAMES[p]} ${modelOf(p)}`;
        const got = parseReads(a.text, by);
        if (got.size) return { got, by, error: "", allDown: false };
        if (attempt === 1) errors.push(`${NAMES[p]}: the answer could not be read: ${a.text.slice(0, 160)}`);
      } catch (e) {
        if (e instanceof ModelError) { down.set(p, { until: Date.now() + e.waitMs, why: e.message }); errors.push(e.message); }
        else errors.push(`${NAMES[p]}: ${String((e as Error)?.message || e).slice(0, 200)}`);
        break;
      }
    }
  }
  const allDown = order().every((p) => !!isDown(p));
  return { got: new Map(), by: "", error: (tried || errors.length ? errors : ["no AI key in Render (GEMINI_API_KEY, OPENAI_API_KEY or ANTHROPIC_API_KEY)"]).join(" | "), allDown };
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
  let db: Db = null;
  if (dbUrl()) {
    try {
      db = sql();
      await db.ready;
      const rows = (await db.q`select key, asin, result from ai_reads where key = any(${[...keys.values()]})`) as Array<{ key: string; asin: string; result: AiRead }>;
      for (const r of rows) reads[r.asin] = r.result;
    } catch { db = null; }
  }
  const todo = listings.filter((l) => !reads[l.asin]);
  if (!todo.length) return Response.json({ ok: true, reads });
  if (!order().length) return Response.json({ ok: false, reads, allDown: true, error: "No AI key in Render (GEMINI_API_KEY, OPENAI_API_KEY or ANTHROPIC_API_KEY): the AI title reader is off." });
  // 10 listings a request (owner, 15 Dec 2026: 6 of 40 products in a test got a cut-off or empty answer with more)
  let failed = "", allDown = false;
  const used = new Set<string>();
  for (let i = 0; i < todo.length; i += 10) {
    const part = todo.slice(i, i + 10);
    const g = await readGroup(db, supplier, part);
    if (!g.got.size) { failed = g.error; if (g.allDown) { allDown = true; break; } continue; }
    used.add(g.by);
    for (const [id, read] of g.got) {
      // "1", 1, "id 1": the number in it; a single listing takes the single answer
      const l = part[(parseInt(String(id).replace(/\D+/g, ""), 10) || (part.length === 1 ? 1 : 0)) - 1];
      if (!l) continue;
      reads[l.asin] = read;
      if (db) await db.q`insert into ai_reads (key, asin, result, model) values (${keys.get(l.asin)!}, ${l.asin}, ${JSON.stringify(read)}::jsonb, ${g.by})
        on conflict (key) do update set result = excluded.result, model = excluded.model, read_at = now()`.catch(() => {});
    }
  }
  const model = [...used].join(", ");
  if (failed && !todo.some((l) => reads[l.asin])) return Response.json({ ok: false, reads, model, allDown, error: failed });
  return Response.json({ ok: true, reads, model, allDown, ...(failed ? { error: failed } : {}) });
}

export async function GET() {
  const providers = (["gemini", "openai", "claude"] as Provider[]).map((p) => {
    const d = isDown(p);
    return { name: NAMES[p], model: modelOf(p), ready: !!keyOfProvider(p) && !d, hasKey: !!keyOfProvider(p), downUntil: d?.until ?? 0, why: d?.why ?? "" };
  });
  const first = order().find((p) => !isDown(p));
  let today: unknown[] = [];
  if (dbUrl()) {
    try {
      const db = sql(); await db.ready;
      today = (await db.q`select provider, model, requests, listings, input_tokens::float as input, output_tokens::float as output
        from ai_usage where day = current_date order by provider`) as unknown[];
    } catch { /* no usage table yet */ }
  }
  return Response.json({ ok: true, enabled: order().length > 0, model: first ? `${NAMES[first]} ${modelOf(first)}` : "", providers, today });
}
