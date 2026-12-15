import test from "node:test";
import assert from "node:assert/strict";
import { clean, escapeHtml, foldDiacritics, ftsQuery, normalize, normalizeGloss } from "../src/lib/normalize.ts";

test("normalize lowercases and trims", () => {
  assert.equal(normalize("  RUN  "), "run");
  assert.equal(normalize("Run"), "run");
});

test("normalize unifies typographic apostrophes", () => {
  assert.equal(normalize("don’t"), "don't");
  assert.equal(normalize("don`t"), "don't");
  assert.equal(normalize("o‘clock"), "o'clock");
});

test("normalize strips edge punctuation but keeps inner hyphens/apostrophes", () => {
  assert.equal(normalize("¿run?"), "run");
  assert.equal(normalize('"well-known."'), "well-known");
  assert.equal(normalize("mother-in-law!"), "mother-in-law");
});

test("normalize folds diacritics", () => {
  assert.equal(normalize("café"), "cafe");
  assert.equal(normalize("naïve"), "naive");
  assert.equal(foldDiacritics("Über"), "Uber");
});

test("normalize collapses whitespace", () => {
  assert.equal(normalize("look    up"), "look up");
  assert.equal(clean("  A   B  "), "a b");
});

test("normalizeGloss trims trailing punctuation", () => {
  assert.equal(normalizeGloss("To move swiftly on foot."), "to move swiftly on foot");
});

test("ftsQuery quotes tokens and escapes quotes", () => {
  assert.equal(ftsQuery("run fast"), '"run" "fast"');
  assert.equal(ftsQuery('run "fast"'), '"run" "fast"');
  assert.equal(ftsQuery("run run"), '"run"');
  assert.equal(ftsQuery("   "), "");
  assert.equal(ftsQuery("'; DROP TABLE entries;--"), '"drop" "table" "entries"');
});

test("escapeHtml escapes markup", () => {
  assert.equal(escapeHtml("<b>&\"x\"</b>"), "&lt;b&gt;&amp;&quot;x&quot;&lt;/b&gt;");
});
