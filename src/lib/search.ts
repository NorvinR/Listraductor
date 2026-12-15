import type { DatabaseSync } from "node:sqlite";
import { escapeHtml, ftsQuery, normalize, normalizeGloss } from "./normalize.ts";
import type {
  Entry,
  Form,
  Pronunciation,
  SearchOptions,
  SearchResult,
  Sense,
  Strategy,
} from "./types.ts";

const MARK_START = "\u0001";
const MARK_END = "\u0002";

function posRankSql(column = "pos"): string {
  return `CASE ${column}
    WHEN 'noun' THEN 1
    WHEN 'proper noun' THEN 2
    WHEN 'verb' THEN 3
    WHEN 'adjective' THEN 4
    WHEN 'adverb' THEN 5
    WHEN 'pronoun' THEN 6
    WHEN 'preposition' THEN 7
    WHEN 'conjunction' THEN 8
    WHEN 'interjection' THEN 9
    WHEN 'determiner' THEN 10
    WHEN 'numeral' THEN 11
    ELSE 12 END`;
}

function parseTags(value: unknown): string[] {
  if (typeof value !== "string" || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

function placeholders(n: number): string {
  return Array.from({ length: n }, () => "?").join(", ");
}

/** Load full entries (senses, examples, pronunciations, forms, translations) for the given ids, preserving order. */
export function loadEntries(
  db: DatabaseSync,
  ids: number[],
  extra: Map<number, { matchedForm?: string; snippetHtml?: string }> = new Map(),
): Entry[] {
  if (ids.length === 0) return [];
  const ph = placeholders(ids.length);

  const entryRows = db
    .prepare(`SELECT id, lemma, pos, source_url FROM entries WHERE id IN (${ph})`)
    .all(...ids) as any[];
  const entryById = new Map<number, Entry>();
  for (const r of entryRows) {
    entryById.set(r.id, {
      id: r.id,
      lemma: r.lemma,
      pos: r.pos,
      sourceUrl: r.source_url,
      pronunciations: [],
      senses: [],
      forms: [],
      translations: [],
      ...(extra.get(r.id) ?? {}),
    });
  }

  const senseRows = db
    .prepare(
      `SELECT id, entry_id, sense_no, gloss, tags FROM senses WHERE entry_id IN (${ph}) ORDER BY entry_id, sense_no`,
    )
    .all(...ids) as any[];
  const senseById = new Map<number, Sense>();
  for (const r of senseRows) {
    const sense: Sense = { no: r.sense_no, gloss: r.gloss, tags: parseTags(r.tags), examples: [], translations: [] };
    senseById.set(r.id, sense);
    entryById.get(r.entry_id)?.senses.push(sense);
  }

  if (senseById.size > 0) {
    const sids = [...senseById.keys()];
    const sph = placeholders(sids.length);
    const exampleRows = db
      .prepare(`SELECT sense_id, text FROM examples WHERE sense_id IN (${sph}) ORDER BY id`)
      .all(...sids) as any[];
    for (const r of exampleRows) senseById.get(r.sense_id)?.examples.push(r.text);
  }

  const pronRows = db
    .prepare(
      `SELECT entry_id, ipa, accent, audio_url FROM pronunciations WHERE entry_id IN (${ph}) ORDER BY id`,
    )
    .all(...ids) as any[];
  for (const r of pronRows) {
    const p: Pronunciation = { ipa: r.ipa, accent: r.accent, audioUrl: r.audio_url };
    entryById.get(r.entry_id)?.pronunciations.push(p);
  }

  const formRows = db
    .prepare(`SELECT entry_id, form, tags FROM forms WHERE entry_id IN (${ph}) ORDER BY id`)
    .all(...ids) as any[];
  for (const r of formRows) {
    const f: Form = { form: r.form, tags: parseTags(r.tags) };
    entryById.get(r.entry_id)?.forms.push(f);
  }

  const trRows = db
    .prepare(
      `SELECT entry_id, word, sense_label, sense_no, tags FROM translations WHERE entry_id IN (${ph}) ORDER BY id`,
    )
    .all(...ids) as any[];

  // Legacy entry-level translations carry a "sense" label that may match a gloss;
  // current ones are linked directly to a sense through sense_no.
  const senseByEntryAndGloss = new Map<string, Sense[]>();
  const senseByEntryAndNo = new Map<string, Sense>();
  for (const entry of entryById.values()) {
    for (const sense of entry.senses) {
      const key = `${entry.id}|${normalizeGloss(sense.gloss)}`;
      const list = senseByEntryAndGloss.get(key) ?? [];
      list.push(sense);
      senseByEntryAndGloss.set(key, list);
      senseByEntryAndNo.set(`${entry.id}|${sense.no}`, sense);
    }
  }

  for (const r of trRows) {
    const entry = entryById.get(r.entry_id);
    if (!entry) continue;
    const word = String(r.word).trim();
    if (!word) continue;
    if (!entry.translations.includes(word)) entry.translations.push(word);

    // Current layout: translations live inside senses[].translations → linked by sense_no.
    if (r.sense_no !== null && r.sense_no !== undefined) {
      const sense = senseByEntryAndNo.get(`${r.entry_id}|${r.sense_no}`);
      if (sense && !sense.translations.includes(word)) sense.translations.push(word);
      continue;
    }

    // Legacy entry-level translations: try to match a sense by its gloss label.
    if (typeof r.sense_label === "string" && r.sense_label.trim()) {
      const matches = senseByEntryAndGloss.get(`${r.entry_id}|${normalizeGloss(r.sense_label)}`);
      if (matches) {
        for (const s of matches) {
          if (!s.translations.includes(word)) s.translations.push(word);
        }
      }
    }
  }

  return ids.map((id) => entryById.get(id)!).filter(Boolean);
}

function queryExactIds(db: DatabaseSync, norm: string, limit: number): number[] {
  // Entries with at least one Spanish translation come first, then by POS rank (noun, proper noun, verb…).
  const rows = db
    .prepare(
      `SELECT id FROM entries
       WHERE lemma_norm = ?
       ORDER BY (NOT EXISTS (SELECT 1 FROM translations t WHERE t.entry_id = entries.id)), ${posRankSql()}, id
       LIMIT ?`,
    )
    .all(norm, limit) as any[];
  return rows.map((r) => r.id);
}

function queryFormMatches(
  db: DatabaseSync,
  norm: string,
  limit: number,
): { id: number; form: string }[] {
  const rows = db
    .prepare(
      `SELECT f.entry_id AS id, f.form AS form, e.lemma AS lemma
       FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form_norm = ?
       ORDER BY length(e.lemma), ${posRankSql("e.pos")}, f.id
       LIMIT ?`,
    )
    .all(norm, limit * 3) as any[];
  const seen = new Set<number>();
  const out: { id: number; form: string }[] = [];
  for (const r of rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push({ id: r.id, form: r.form });
    if (out.length >= limit) break;
  }
  return out;
}

/** Lemmas that start with the normalized prefix, shortest first then alphabetical. */
export function prefixLemmas(db: DatabaseSync, norm: string, limit = 20): string[] {
  if (!norm) return [];
  const upper = norm + "\uFFFF";
  const rows = db
    .prepare(
      `SELECT lemma
       FROM lemmas
       WHERE lemma_norm >= ? AND lemma_norm < ?
       ORDER BY length(lemma_norm), lemma_norm
       LIMIT ?`,
    )
    .all(norm, upper, limit) as any[];
  return rows.map((r) => r.lemma);
}

function queryFulltext(
  db: DatabaseSync,
  norm: string,
  limit: number,
): { id: number; snippetHtml: string }[] {
  const match = ftsQuery(norm);
  if (!match) return [];
  try {
    const rows = db
      .prepare(
        `SELECT rowid AS id,
                snippet(entries_fts, 1, ?, ?, '…', 18) AS snip
         FROM entries_fts
         WHERE entries_fts MATCH ?
         ORDER BY bm25(entries_fts, 10.0, 1.0)
         LIMIT ?`,
      )
      .all(MARK_START, MARK_END, match, limit) as any[];
    return rows.map((r) => ({
      id: r.id,
      snippetHtml: escapeHtml(String(r.snip ?? ""))
        .replaceAll(MARK_START, "<mark>")
        .replaceAll(MARK_END, "</mark>"),
    }));
  } catch {
    return [];
  }
}

/** Optimal string alignment distance (Levenshtein + adjacent transpositions). */
export function editDistance(a: string, b: string, max = 3): number {
  const al = a.length;
  const bl = b.length;
  if (Math.abs(al - bl) > max) return max + 1;
  if (al === 0) return bl;
  if (bl === 0) return al;

  let prev2: number[] = [];
  let prev: number[] = Array.from({ length: bl + 1 }, (_, j) => j);
  for (let i = 1; i <= al; i++) {
    const cur: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prev2[j - 2] + 1);
      }
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[bl]!;
}

/** "Did you mean" candidates within a small edit distance (time-budgeted). */
export function fuzzyLemmas(db: DatabaseSync, norm: string, limit = 5, budgetMs = 150): string[] {
  if (norm.length < 3) return [];
  const t0 = performance.now();
  const first = norm[0]!;
  const maxDist = norm.length <= 4 ? 1 : 2;
  // Only lemmas in the same first-letter bucket whose length is within maxDist.
  const rows = db
    .prepare(
      `SELECT lemma, lemma_norm FROM lemmas
       WHERE lemma_norm >= ? AND lemma_norm < ?
         AND length(lemma_norm) BETWEEN ? AND ?
       LIMIT 20000`,
    )
    .all(first, first + "\uFFFF", Math.max(1, norm.length - maxDist), norm.length + maxDist) as any[];

  const scored: { lemma: string; dist: number; lenDiff: number }[] = [];
  for (let i = 0; i < rows.length; i++) {
    if ((i & 511) === 0 && performance.now() - t0 > budgetMs) break;
    const r = rows[i];
    const cand = String(r.lemma_norm);
    if (cand === norm) continue;
    const d = editDistance(norm, cand, maxDist);
    if (d <= maxDist) {
      scored.push({ lemma: r.lemma, dist: d, lenDiff: Math.abs(cand.length - norm.length) });
    }
  }
  scored.sort(
    (x, y) => x.dist - y.dist || x.lenDiff - y.lenDiff || x.lemma.localeCompare(y.lemma),
  );
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of scored) {
    const key = s.lemma.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s.lemma);
    if (out.length >= limit) break;
  }
  return out;
}

// Candidate pool for randomEntry, cached per open connection (a reopened DB is a new object).
const randomPools = new WeakMap<DatabaseSync, number[]>();

function randomCandidateIds(db: DatabaseSync): number[] {
  const cached = randomPools.get(db);
  if (cached) return cached;
  const rows = db
    .prepare(
      `SELECT e.id AS id FROM entries e
       WHERE e.pos IN ('noun','verb','adjective','adverb') AND length(e.lemma_norm) BETWEEN 3 AND 14
         AND e.id IN (SELECT t.entry_id FROM translations t)
       ORDER BY e.id`,
    )
    .all() as any[];
  const ids = rows.map((r) => Number(r.id));
  randomPools.set(db, ids);
  return ids;
}

/** Pick a random entry that has at least one Spanish translation (falls back to any entry). */
export function randomEntry(db: DatabaseSync): Entry | null {
  const maxRow = db.prepare("SELECT MAX(id) AS maxId FROM entries").get() as any;
  const maxId = Number(maxRow?.maxId ?? 0);
  if (!maxId) return null;

  // Uniform pick from the cached pool of translated entries in common parts of speech.
  const pool = randomCandidateIds(db);
  if (pool.length > 0) {
    const id = pool[Math.floor(Math.random() * pool.length)]!;
    return loadEntries(db, [id])[0] ?? null;
  }

  // Fallback for dictionaries without any translated common entry: any entry from a random point.
  const start = 1 + Math.floor(Math.random() * maxId);
  const any = db.prepare("SELECT id FROM entries WHERE id >= ? ORDER BY id LIMIT 1").get(start) as any;
  const fallback = any ?? (db.prepare("SELECT id FROM entries ORDER BY id LIMIT 1").get() as any);
  const id = fallback ? Number(fallback.id) : null;
  if (id === null) return null;
  return loadEntries(db, [id])[0] ?? null;
}

function emptyResult(rawQuery: string, normalized: string): SearchResult {
  return {
    query: rawQuery,
    normalized,
    strategy: "none",
    entries: [],
    suggestions: [],
    formOf: null,
    total: 0,
    truncated: false,
    elapsedMs: 0,
  };
}

/**
 * Main search entry point.
 * Cascade: exact → inflection form → prefix → full-text → fuzzy → none.
 * `mode: "fulltext"` jumps straight to the full-text strategy.
 */
export function search(db: DatabaseSync, rawQuery: string, options: SearchOptions = {}): SearchResult {
  const t0 = performance.now();
  const limit = options.limit ?? 20;
  const normalized = normalize(rawQuery);
  const result = emptyResult(rawQuery, normalized);

  const finish = (strategy: Strategy, patch: Partial<SearchResult> = {}): SearchResult => {
    Object.assign(result, { strategy, ...patch });
    result.elapsedMs = Math.round((performance.now() - t0) * 100) / 100;
    return result;
  };

  if (!normalized) return finish("none");

  // Explicit full-text search ("search in definitions").
  if (options.mode === "fulltext") {
    const hits = queryFulltext(db, normalized, limit);
    const entries = loadEntries(
      db,
      hits.map((h) => h.id),
      new Map(hits.map((h) => [h.id, { snippetHtml: h.snippetHtml }])),
    );
    return finish("fulltext", { entries, total: entries.length, truncated: entries.length >= limit });
  }

  // 1. Exact lemma.
  const exactIds = queryExactIds(db, normalized, limit);
  if (exactIds.length > 0) {
    const entries = loadEntries(db, exactIds);
    return finish("exact", { entries, total: entries.length, truncated: entries.length >= limit });
  }

  // 2. Inflection / alternative form.
  const formMatches = queryFormMatches(db, normalized, limit);
  if (formMatches.length > 0) {
    const extra = new Map<number, { matchedForm?: string }>();
    for (const m of formMatches) extra.set(m.id, { matchedForm: m.form });
    const entries = loadEntries(
      db,
      formMatches.map((m) => m.id),
      extra,
    );
    return finish("form", {
      entries,
      formOf: entries[0]?.lemma ?? null,
      total: entries.length,
      truncated: entries.length >= limit,
    });
  }

  // 3. Prefix suggestions.
  if (options.allowPrefix !== false) {
    const suggestions = prefixLemmas(db, normalized, 10);
    if (suggestions.length > 0) {
      return finish("prefix", { suggestions, total: suggestions.length });
    }
  }

  // 4. Full-text in definitions.
  const hits = queryFulltext(db, normalized, limit);
  if (hits.length > 0) {
    const entries = loadEntries(
      db,
      hits.map((h) => h.id),
      new Map(hits.map((h) => [h.id, { snippetHtml: h.snippetHtml }])),
    );
    return finish("fulltext", { entries, total: entries.length, truncated: entries.length >= limit });
  }

  // 5. Fuzzy "did you mean".
  if (options.allowFuzzy !== false) {
    const suggestions = fuzzyLemmas(db, normalized, 5);
    if (suggestions.length > 0) {
      return finish("fuzzy", { suggestions, total: suggestions.length });
    }
  }

  // 6. Nothing.
  return finish("none");
}

/** Autocomplete: prefix-only matching, no full-text, no fuzzy. */
export function suggest(db: DatabaseSync, rawPrefix: string, limit = 12): string[] {
  const normalized = normalize(rawPrefix);
  if (normalized.length < 1) return [];
  return prefixLemmas(db, normalized, limit);
}
