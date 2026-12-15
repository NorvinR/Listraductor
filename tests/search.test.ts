import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { buildDbFromRecords, parseRecord } from "../src/lib/ingest.ts";
import { openDb } from "../src/lib/db.ts";
import { editDistance, randomEntry, search, suggest } from "../src/lib/search.ts";

const fixturePath = path.join(import.meta.dirname, "fixtures", "records.json");
const records: unknown[] = JSON.parse(fs.readFileSync(fixturePath, "utf-8"));

let dbPath: string;
let db: DatabaseSync;

before(() => {
  dbPath = path.join(os.tmpdir(), `listraductor-test-${process.pid}-${Date.now()}.db`);
  buildDbFromRecords(records, dbPath, { batchSize: 3 });
  db = openDb(dbPath);
});

after(() => {
  try {
    db.close();
  } catch {
    /* ignore */
  }
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    fs.rmSync(dbPath + suffix, { force: true });
  }
});

test("ingest skips non-English and empty records", () => {
  const count = (db.prepare("SELECT COUNT(*) AS c FROM entries").get() as any).c;
  assert.equal(count, 8); // 2 run + receive + car + 2 lead + dictionary + set
  const casa = db.prepare("SELECT COUNT(*) AS c FROM entries WHERE lemma = 'casa'").get() as any;
  assert.equal(casa.c, 0);
  const empty = db.prepare("SELECT COUNT(*) AS c FROM entries WHERE lemma = 'empty-entry'").get() as any;
  assert.equal(empty.c, 0);
});

test("parseRecord rejects records without lang_code (strict English filter)", () => {
  const missing = { word: "nolanguage", pos: "noun", senses: [{ glosses: ["No language code."] }] };
  assert.equal(parseRecord(missing), null);
  const nonEnglish = { ...missing, lang_code: "es" };
  assert.equal(parseRecord(nonEnglish), null);
  const english = { ...missing, lang_code: "en" };
  assert.ok(parseRecord(english));
});

test("parseRecord normalizes POS names and keeps only Spanish translations", () => {
  const parsed = parseRecord(records[0]);
  assert.ok(parsed);
  assert.equal(parsed.lemmaNorm, "run");
  assert.deepEqual(
    parsed.translations.map((t) => t.word),
    ["correr", "ejecutar"],
  );
  const adj = parseRecord({ word: "fast", lang_code: "en", pos: "adj", senses: [{ glosses: ["Quick."] }] });
  assert.equal(adj?.pos, "adjective");
});

test("exact search returns all POS entries, noun first, with translations and audio", () => {
  const r = search(db, "run");
  assert.equal(r.strategy, "exact");
  assert.equal(r.entries.length, 2);
  assert.deepEqual(
    r.entries.map((e) => e.pos),
    ["noun", "verb"],
  );
  const verb = r.entries.find((e) => e.pos === "verb")!;
  assert.deepEqual(verb.translations, ["correr", "ejecutar"]);
  assert.ok(verb.pronunciations.some((p) => p.accent === "UK" && p.ipa === "/ɹʌn/"));
  assert.ok(verb.pronunciations.some((p) => p.audioUrl?.endsWith(".mp3")));
  assert.equal(verb.senses.length, 2);
  assert.deepEqual(verb.senses[0]!.examples, ["I had to run to catch the bus."]);
  assert.deepEqual(verb.senses[1]!.tags, ["computing"]);
  assert.ok(verb.forms.some((f) => f.form === "running"));
});

test("translations attach to the sense whose gloss matches the translation label", () => {
  const r = search(db, "run");
  const verb = r.entries.find((e) => e.pos === "verb")!;
  assert.deepEqual(verb.senses[0]!.translations, ["correr"]);
  assert.deepEqual(verb.senses[1]!.translations, ["ejecutar"]);
});

test("per-sense Spanish translations (senses[].translations) attach to their sense and aggregate in the header", () => {
  const r = search(db, "car");
  assert.equal(r.strategy, "exact");
  const car = r.entries[0]!;
  assert.deepEqual(car.translations, ["coche", "auto", "vagón"]);
  assert.deepEqual(car.senses[0]!.translations, ["coche", "auto"]);
  assert.deepEqual(car.senses[1]!.translations, ["vagón"]);
  assert.ok(!car.translations.includes("voiture")); // non-Spanish translations are ignored

  const parsed = parseRecord(records.find((x: any) => x.word === "car"));
  assert.ok(parsed);
  assert.deepEqual(
    parsed.translations.map((t) => [t.word, t.senseNo]),
    [
      ["coche", 1],
      ["auto", 1],
      ["vagón", 2],
    ],
  );
});

test("case, whitespace and punctuation are normalized", () => {
  for (const q of ["  RUN  ", "Run", "run?"]) {
    const r = search(db, q);
    assert.equal(r.strategy, "exact", `query ${JSON.stringify(q)}`);
    assert.equal(r.entries.length, 2);
  }
});

test("inflected forms resolve to their lemma", () => {
  const r = search(db, "running");
  assert.equal(r.strategy, "form");
  assert.equal(r.formOf, "run");
  assert.equal(r.entries[0]!.lemma, "run");
  assert.equal(r.entries[0]!.matchedForm, "running");

  const r2 = search(db, "dictionaries");
  assert.equal(r2.strategy, "form");
  assert.equal(r2.formOf, "dictionary");
});

test("prefix suggestions when no exact or form match", () => {
  const r = search(db, "dict");
  assert.equal(r.strategy, "prefix");
  assert.deepEqual(r.suggestions, ["dictionary"]);
  assert.equal(r.entries.length, 0);
});

test("unknown words get a fuzzy 'did you mean' suggestion", () => {
  const r = search(db, "recieve");
  assert.equal(r.strategy, "fuzzy");
  assert.ok(r.suggestions.includes("receive"));
  assert.equal(r.entries.length, 0);
});

test("nonsense and empty queries produce no results", () => {
  assert.equal(search(db, "zzzz").strategy, "none");
  assert.equal(search(db, "   ").strategy, "none");
  assert.equal(search(db, "").strategy, "none");
});

test("full-text search finds words inside definitions", () => {
  const auto = search(db, "reference work");
  assert.equal(auto.strategy, "fulltext");
  assert.equal(auto.entries[0]!.lemma, "dictionary");
  assert.match(auto.entries[0]!.snippetHtml ?? "", /<mark>reference<\/mark>/);

  const explicit = search(db, "dictionary", { mode: "fulltext" });
  assert.equal(explicit.strategy, "fulltext");
  assert.equal(explicit.entries[0]!.lemma, "dictionary");
});

test("limit truncates results and sets truncated flag", () => {
  const r = search(db, "run", { limit: 1 });
  assert.equal(r.entries.length, 1);
  assert.equal(r.truncated, true);
  assert.equal(r.total, 1);
});

test("homographs keep their own pronunciations", () => {
  const r = search(db, "lead");
  assert.equal(r.strategy, "exact");
  assert.equal(r.entries.length, 2);
  const verb = r.entries.find((e) => e.pos === "verb")!;
  const noun = r.entries.find((e) => e.pos === "noun")!;
  assert.ok(verb.pronunciations.some((p) => p.ipa === "/liːd/"));
  assert.ok(noun.pronunciations.some((p) => p.ipa === "/lɛd/"));
  assert.deepEqual(noun.translations, ["plomo"]);
});

test("suggest returns prefix matches and handles empty input", () => {
  assert.deepEqual(suggest(db, "ru"), ["run"]);
  assert.deepEqual(suggest(db, "d"), ["dictionary"]);
  assert.deepEqual(suggest(db, ""), []);
  assert.deepEqual(suggest(db, "xyz"), []);
});

test("SQL-ish input is treated as literal text and the DB stays intact", () => {
  const r = search(db, "'; DROP TABLE entries;--");
  assert.equal(r.strategy, "none");
  const count = (db.prepare("SELECT COUNT(*) AS c FROM entries").get() as any).c;
  assert.equal(count, 8);
});

test("randomEntry returns a complete entry", () => {
  const e = randomEntry(db);
  assert.ok(e);
  assert.ok(e.lemma.length > 0);
  assert.ok(e.senses.length > 0);
});

test("randomEntry picks uniformly from translated common entries (cached pool)", () => {
  const seen = new Set<number>();
  for (let i = 0; i < 200; i++) {
    const e = randomEntry(db);
    assert.ok(e);
    assert.ok(e.translations.length > 0, `${e.lemma} has no Spanish translation`);
    assert.ok(["noun", "verb", "adjective", "adverb"].includes(e.pos));
    assert.ok(e.lemma.length >= 3 && e.lemma.length <= 14);
    seen.add(e.id);
  }
  assert.ok(seen.size >= 2, "randomEntry should not always return the same entry");

  // The candidate pool is cached per connection: a different connection rebuilds it.
  const other = openDb(dbPath);
  try {
    const e = randomEntry(other);
    assert.ok(e && e.translations.length > 0);
  } finally {
    other.close();
  }
});

test("editDistance handles substitutions, insertions and transpositions", () => {
  assert.equal(editDistance("receive", "recieve"), 1);
  assert.equal(editDistance("run", "runs"), 1);
  assert.equal(editDistance("cat", "dog"), 3);
  assert.equal(editDistance("run", "run"), 0);
});
