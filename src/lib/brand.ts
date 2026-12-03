import { BRANDS } from "@/lib/brands-data";

// Same brand rule as the search runner (extension/runner.js findBrand): known multi-word brands first, "X / BRAND" ->
// the part after the slash, a weak or very short first word takes the next word too, otherwise the first word.
const norm = (s: string) => (s || "").toUpperCase().replace(/’/g, "'").replace(/[^A-Z0-9&'.+\- ]/g, " ").replace(/\s+/g, " ").trim();
const brandList = BRANDS.multiWordBrands.map(norm).sort((a, b) => b.length - a.length);
const weak = new Set(BRANDS.weakFirstWords.map(norm));

export function brandFromTitle(title: string): string {
  const head = (title || "").split(" - ")[0];
  const named = head.includes("/") ? head.split("/").pop() + " " + (title || "").slice(head.length) : title;
  const words = norm((named || "").replace(/\([^)]*\)/g, " ")).split(" ").filter((w) => w && w !== "-");
  if (!words.length) return "";
  const text = words.join(" ");
  for (const b of brandList) if (text === b || text.startsWith(b + " ")) return b;
  if ((weak.has(words[0]) || words[0].length <= 2) && words[1] && !/\d/.test(words[1])) return `${words[0]} ${words[1]}`;
  return words[0];
}
