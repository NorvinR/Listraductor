/**
 * Shared normalization between ingestion and queries.
 * Both sides MUST use these functions so lookup keys match.
 */

const APOSTROPHES = /[\u2018\u2019\u201B\u2032\u0060\u00B4]/g;
const EDGE_JUNK = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/** Lowercase, unify apostrophes, collapse whitespace, strip edge punctuation. */
export function clean(input: string): string {
  return input
    .normalize("NFKC")
    .replace(APOSTROPHES, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .replace(EDGE_JUNK, "");
}

/** Remove combining diacritics so "café" and "cafe" collide. */
export function foldDiacritics(input: string): string {
  return input.normalize("NFD").replace(/\p{M}+/gu, "").normalize("NFC");
}

/** Canonical lookup key. */
export function normalize(input: string): string {
  return foldDiacritics(clean(input)).normalize("NFC");
}

/** Normalize a multi-word gloss/definition for comparisons. */
export function normalizeGloss(input: string): string {
  return clean(input).replace(/[.,;:!?]+$/g, "").trim();
}

/**
 * Turn a free-text query into a safe FTS5 MATCH expression.
 * Each token is quoted and tokens are implicitly ANDed.
 */
export function ftsQuery(input: string): string {
  const tokens = normalize(input).match(/[\p{L}\p{N}']+/gu) ?? [];
  const unique = [...new Set(tokens)].filter((t) => t.length > 0);
  return unique.map((t) => `"${t.replace(/"/g, '""')}"`).join(" ");
}

/** Basic HTML escaping, used before inserting highlight markers. */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
