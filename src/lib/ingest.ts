import { DatabaseSync } from "node:sqlite";
import { normalize } from "./normalize.ts";
import { INDEXES_SQL, TABLES_SQL } from "./schema.ts";
import type { ParsedEntry } from "./types.ts";

type Raw = Record<string, any>;

const MAX_FORMS = 40;
const MAX_TRANSLATIONS = 120;
const MAX_EXAMPLES_PER_SENSE = 3;
const MAX_EXAMPLE_CHARS = 400;

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
}

const POS_MAP: Record<string, string> = {
  adj: "adjective",
  adv: "adverb",
  intj: "interjection",
  num: "numeral",
  prep: "preposition",
  pron: "pronoun",
  det: "determiner",
  conj: "conjunction",
  name: "proper noun",
  prep_phrase: "prepositional phrase",
  phrase: "phrase",
  proverb: "proverb",
  particle: "particle",
  article: "article",
  contraction: "contraction",
  prefix: "prefix",
  suffix: "suffix",
  symbol: "symbol",
  character: "character",
  punct: "punctuation",
};

export function normalizePos(pos: unknown): string {
  if (typeof pos !== "string" || !pos.trim()) return "unknown";
  const p = pos.trim();
  return POS_MAP[p.toLowerCase()] ?? p;
}

/** Map Wiktionary sound tags to a short accent label. */
export function accentFromTags(value: unknown): string | null {
  const tags = asStringArray(value);
  if (tags.length === 0) return null;
  const lower = tags.map((t) => t.toLowerCase());
  if (
    lower.includes("us") ||
    lower.includes("general-american") ||
    lower.includes("american") ||
    lower.includes("california")
  ) {
    return "US";
  }
  if (
    lower.includes("uk") ||
    lower.includes("received-pronunciation") ||
    lower.includes("rp") ||
    lower.includes("british") ||
    lower.includes("southern-england")
  ) {
    return "UK";
  }
  if (lower.includes("australia") || lower.includes("australian")) return "AU";
  return tags[0] ?? null;
}

function parseSounds(sounds: unknown): ParsedEntry["pronunciations"] {
  if (!Array.isArray(sounds)) return [];
  const out: ParsedEntry["pronunciations"] = [];
  const seen = new Set<string>();
  for (const s of sounds as Raw[]) {
    if (!s || typeof s !== "object") continue;
    const ipa = typeof s.ipa === "string" && s.ipa.trim() ? s.ipa.trim() : null;
    const accent = accentFromTags(s.tags);
    let audioUrl: string | null = null;
    for (const key of ["mp3_url", "ogg_url", "wav_url", "flac_url"]) {
      if (typeof s[key] === "string" && s[key].startsWith("http")) {
        audioUrl = s[key];
        break;
      }
    }
    if (!audioUrl && typeof s.audio === "string" && s.audio.startsWith("http")) audioUrl = s.audio;
    if (!ipa && !audioUrl) continue;
    const key = `${ipa ?? ""}|${accent ?? ""}|${audioUrl ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ipa, accent, audioUrl });
  }
  return out;
}

function parseForms(forms: unknown, lemmaNorm: string): ParsedEntry["forms"] {
  if (!Array.isArray(forms)) return [];
  const out: ParsedEntry["forms"] = [];
  const seen = new Set<string>();
  for (const f of forms as Raw[]) {
    if (!f || typeof f.form !== "string") continue;
    const form = f.form.trim();
    if (!form) continue;
    const formNorm = normalize(form);
    if (!formNorm || formNorm === lemmaNorm) continue;
    const tags = asStringArray(f.tags);
    const key = `${formNorm}|${tags.join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ form, formNorm, tags });
    if (out.length >= MAX_FORMS) break;
  }
  return out;
}

/**
 * Extract Spanish translations from a list of Wiktionary translation objects.
 * `senseNo` is the 1-based sense number when the list belongs to a sense, or null for entry-level lists.
 * Returns at most `budget` items.
 */
export function parseSpanishTranslations(
  translations: unknown,
  senseNo: number | null,
  budget = MAX_TRANSLATIONS,
  seen: Set<string> = new Set(),
): ParsedEntry["translations"] {
  if (!Array.isArray(translations) || budget <= 0) return [];
  const out: ParsedEntry["translations"] = [];
  for (const t of translations as Raw[]) {
    if (!t || typeof t !== "object") continue;
    const isSpanish = t.code === "es" || t.lang_code === "es" || t.lang === "Spanish";
    if (!isSpanish) continue;
    const word = typeof t.word === "string" ? t.word.trim() : "";
    if (!word) continue;
    const senseLabel = typeof t.sense === "string" && t.sense.trim() ? t.sense.trim() : null;
    const key = `${word}|${senseLabel ?? ""}|${senseNo ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ word, senseLabel, senseNo, tags: asStringArray(t.tags) });
    if (out.length >= budget) break;
  }
  return out;
}

/** Convert one Kaikki/Wiktextract record into our model. Returns null if not an English entry or empty. */
export function parseRecord(rec: unknown): ParsedEntry | null {
  if (!rec || typeof rec !== "object") return null;
  const r = rec as Raw;
  if (r.lang_code && r.lang_code !== "en") return null;
  if (typeof r.word !== "string" || !r.word.trim()) return null;
  const lemma = r.word.trim();
  const lemmaNorm = normalize(lemma);
  if (!lemmaNorm) return null;
  const pos = normalizePos(r.pos);

  const senses: ParsedEntry["senses"] = [];
  const translations: ParsedEntry["translations"] = [];
  const seenTranslations = new Set<string>();

  // Entry-level translations: used by some records (older layout, e.g. "dictionary").
  translations.push(
    ...parseSpanishTranslations(r.translations, null, MAX_TRANSLATIONS, seenTranslations),
  );

  for (const s of Array.isArray(r.senses) ? (r.senses as Raw[]) : []) {
    if (!s || typeof s !== "object") continue;
    const gloss = asStringArray(s.glosses).join(" ").trim();
    if (!gloss) continue;
    const examples: string[] = [];
    for (const ex of Array.isArray(s.examples) ? (s.examples as Raw[]) : []) {
      if (!ex || typeof ex.text !== "string") continue;
      const text = ex.text.trim();
      if (!text) continue;
      examples.push(text.length > MAX_EXAMPLE_CHARS ? text.slice(0, MAX_EXAMPLE_CHARS - 1) + "…" : text);
      if (examples.length >= MAX_EXAMPLES_PER_SENSE) break;
    }
    senses.push({ gloss, tags: asStringArray(s.tags), examples });

    // Current layout: translations live inside each sense (senses[].translations).
    // senseNo is the 1-based index among kept senses, matching senses.sense_no.
    const senseNo = senses.length;
    const remaining = MAX_TRANSLATIONS - translations.length;
    if (remaining > 0) {
      translations.push(
        ...parseSpanishTranslations(s.translations, senseNo, remaining, seenTranslations),
      );
    }
  }
  if (senses.length === 0) return null;

  return {
    lemma,
    lemmaNorm,
    pos,
    sourceUrl: `https://en.wiktionary.org/wiki/${encodeURIComponent(lemma.replace(/ /g, "_"))}`,
    senses,
    pronunciations: parseSounds(r.sounds),
    forms: parseForms(r.forms, lemmaNorm),
    translations,
    searchText: senses.map((s) => s.gloss).join(" "),
  };
}

export interface InsertStatements {
  entry: ReturnType<DatabaseSync["prepare"]>;
  sense: ReturnType<DatabaseSync["prepare"]>;
  example: ReturnType<DatabaseSync["prepare"]>;
  pron: ReturnType<DatabaseSync["prepare"]>;
  form: ReturnType<DatabaseSync["prepare"]>;
  translation: ReturnType<DatabaseSync["prepare"]>;
  fts: ReturnType<DatabaseSync["prepare"]>;
  insert(e: ParsedEntry): { senses: number };
}

export function prepareInserts(db: DatabaseSync): InsertStatements {
  const entry = db.prepare("INSERT INTO entries (lemma, lemma_norm, pos, source_url) VALUES (?, ?, ?, ?)");
  const sense = db.prepare("INSERT INTO senses (entry_id, sense_no, gloss, tags) VALUES (?, ?, ?, ?)");
  const example = db.prepare("INSERT INTO examples (sense_id, text) VALUES (?, ?)");
  const pron = db.prepare("INSERT INTO pronunciations (entry_id, ipa, accent, audio_url) VALUES (?, ?, ?, ?)");
  const form = db.prepare("INSERT INTO forms (entry_id, form, form_norm, tags) VALUES (?, ?, ?, ?)");
  const translation = db.prepare(
    "INSERT INTO translations (entry_id, word, sense_label, sense_no, tags) VALUES (?, ?, ?, ?, ?)",
  );
  const fts = db.prepare("INSERT INTO entries_fts (rowid, lemma, glosses) VALUES (?, ?, ?)");

  return {
    entry,
    sense,
    example,
    pron,
    form,
    translation,
    fts,
    insert(e: ParsedEntry) {
      const entryId = Number(entry.run(e.lemma, e.lemmaNorm, e.pos, e.sourceUrl).lastInsertRowid);
      let senseCount = 0;
      e.senses.forEach((s, i) => {
        const senseId = Number(
          sense.run(entryId, i + 1, s.gloss, JSON.stringify(s.tags)).lastInsertRowid,
        );
        senseCount++;
        for (const text of s.examples) example.run(senseId, text);
      });
      for (const p of e.pronunciations) pron.run(entryId, p.ipa, p.accent, p.audioUrl);
      for (const f of e.forms) form.run(entryId, f.form, f.formNorm, JSON.stringify(f.tags));
      for (const t of e.translations) {
        translation.run(entryId, t.word, t.senseLabel, t.senseNo, JSON.stringify(t.tags));
      }
      fts.run(entryId, e.lemma, e.searchText);
      return { senses: senseCount };
    },
  };
}

/** Finalize a freshly built database: indexes, lemma table, FTS optimize, vacuum, durable journal mode. */
export function finalizeDb(db: DatabaseSync): void {
  db.exec(INDEXES_SQL);
  // One row per distinct normalized lemma, bulk-built in sorted order (fast B-tree fill).
  db.exec(
    "INSERT OR IGNORE INTO lemmas (lemma_norm, lemma) SELECT lemma_norm, MIN(lemma) FROM entries GROUP BY lemma_norm ORDER BY lemma_norm",
  );
  db.exec("INSERT INTO entries_fts(entries_fts) VALUES('optimize')");
  db.exec("PRAGMA journal_mode = DELETE");
  db.exec("VACUUM");
  db.exec("PRAGMA optimize");
}

/**
 * Build a complete database file from an iterable of raw records.
 * Records are written in transactions of `batchSize`.
 */
export function buildDbFromRecords(
  records: Iterable<unknown>,
  outPath: string,
  options: { batchSize?: number; startFresh?: boolean; onProgress?: (count: number) => void } = {},
): { entries: number; skipped: number; senses: number } {
  const batchSize = options.batchSize ?? 2000;
  const db = new DatabaseSync(outPath);
  try {
    db.exec("PRAGMA journal_mode = OFF");
    db.exec("PRAGMA synchronous = OFF");
    db.exec("PRAGMA temp_store = MEMORY");
    db.exec("PRAGMA cache_size = -200000");
    db.exec("PRAGMA foreign_keys = OFF");
    db.exec(TABLES_SQL);

    const stmts = prepareInserts(db);
    let count = 0;
    let skipped = 0;
    let senses = 0;
    let inTx = false;

    const begin = () => {
      if (!inTx) {
        db.exec("BEGIN");
        inTx = true;
      }
    };
    const commit = () => {
      if (inTx) {
        db.exec("COMMIT");
        inTx = false;
      }
    };

    for (const rec of records) {
      const parsed = parseRecord(rec);
      if (!parsed) {
        skipped++;
        continue;
      }
      begin();
      senses += stmts.insert(parsed).senses;
      count++;
      if (count % batchSize === 0) {
        commit();
        options.onProgress?.(count);
      }
    }
    commit();
    options.onProgress?.(count);
    finalizeDb(db);
    return { entries: count, skipped, senses };
  } finally {
    db.close();
  }
}
