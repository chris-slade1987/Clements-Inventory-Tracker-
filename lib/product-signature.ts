// Product-name signatures for duplicate detection. Pure + dependency-free so both
// Catalog Review (lib/catalog-review.ts) and the read-only Inventory Data Review
// (lib/inventory-data-review-core.ts) group look-alike products the same way.

const BRAND_PREFIX = /^(lesco|bwi|siteone|site one|pbi gordon|pbi|gordon|qualipro|quali-pro)\s+/i;

/** Duplicate-detection signature: drop a leading brand word, strip digits/sizes and
 *  punctuation, collapse to letters, take the first 8 — so "CrossCheck Plus",
 *  "Crosscheck 0.069% Plus", and "LESCO CROSSCHECK PLUS LIQUID 1 GAL" all share a
 *  signature and cluster together for review (the human decides same vs. different). */
export function dupSignature(name: string): string {
  let s = (name ?? "").trim();
  s = s.replace(BRAND_PREFIX, "");
  s = s.toLowerCase().replace(/[0-9]/g, "").replace(/[^a-z]/g, "");
  return s.slice(0, 8);
}

// Size / packaging / unit words dropped when tokenizing a name for duplicate
// detection, so "Archer IGR" and "Archer IGR Insecticide 1 qt" compare on their
// meaningful words only.
const SIZE_UNIT_TOKENS = new Set([
  "gal", "gallon", "gallons", "qt", "qts", "quart", "quarts", "oz", "ozs", "ounce", "ounces",
  "lb", "lbs", "pound", "pounds", "ml", "l", "g", "kg", "ct", "cts", "pk", "pack", "case", "cases",
  "bottle", "bottles", "jug", "jugs", "pail", "pails", "bag", "bags", "box", "boxes", "each", "ea",
  "liquid", "concentrate", "conc",
]);

/** Meaningful-word tokens of a product name (brand prefix, sizes/units, digits and
 *  punctuation removed) for near-duplicate detection. */
export function nameTokens(name: string): string[] {
  const s = (name ?? "").toLowerCase().replace(BRAND_PREFIX, "").replace(/[^a-z0-9\s]/g, " ");
  return s.split(/\s+/).filter((t) => t && !/\d/.test(t) && !SIZE_UNIT_TOKENS.has(t));
}

function isTokenSubset(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const bs = new Set(b);
  return a.every((t) => bs.has(t));
}

/** True when two products in a cluster look like the SAME product at different
 *  verbosity — one's meaningful-token set is contained in the other's. Catches
 *  "Archer IGR" ⊂ "Archer IGR Insecticide 1 qt" and "Avenue South Emergent
 *  Herbicide" ⊂ "Avenue South Post Emergent Liquid Herbicide 2.5 gal", so these
 *  surface in Catalog Review → Duplicates even after both rows were approved. */
export function hasNearDuplicatePair(ps: { name: string }[]): boolean {
  const toks = ps.map((p) => nameTokens(p.name));
  for (let i = 0; i < toks.length; i++) {
    for (let j = i + 1; j < toks.length; j++) {
      if (isTokenSubset(toks[i], toks[j]) || isTokenSubset(toks[j], toks[i])) return true;
    }
  }
  return false;
}
