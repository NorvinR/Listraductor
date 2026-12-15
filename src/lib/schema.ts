/** DDL used by the ingestion script and by tests. */

export const TABLES_SQL = `
CREATE TABLE entries (
  id INTEGER PRIMARY KEY,
  lemma TEXT NOT NULL,
  lemma_norm TEXT NOT NULL,
  pos TEXT NOT NULL,
  source_url TEXT NOT NULL
);

CREATE TABLE senses (
  id INTEGER PRIMARY KEY,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  sense_no INTEGER NOT NULL,
  gloss TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE examples (
  id INTEGER PRIMARY KEY,
  sense_id INTEGER NOT NULL REFERENCES senses(id) ON DELETE CASCADE,
  text TEXT NOT NULL
);

CREATE TABLE pronunciations (
  id INTEGER PRIMARY KEY,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  ipa TEXT,
  accent TEXT,
  audio_url TEXT
);

CREATE TABLE forms (
  id INTEGER PRIMARY KEY,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  form TEXT NOT NULL,
  form_norm TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE translations (
  id INTEGER PRIMARY KEY,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  word TEXT NOT NULL,
  sense_label TEXT,
  sense_no INTEGER,
  tags TEXT NOT NULL DEFAULT '[]'
);

-- One row per distinct normalized lemma: fast prefix ranges and fuzzy candidates.
CREATE TABLE lemmas (
  lemma_norm TEXT PRIMARY KEY,
  lemma TEXT NOT NULL
) WITHOUT ROWID;

CREATE VIRTUAL TABLE entries_fts USING fts5(
  lemma,
  glosses,
  tokenize = 'unicode61 remove_diacritics 2'
);
`;

export const INDEXES_SQL = `
CREATE INDEX idx_entries_norm ON entries(lemma_norm);
CREATE INDEX idx_entries_pos ON entries(pos);
CREATE INDEX idx_senses_entry ON senses(entry_id);
CREATE INDEX idx_examples_sense ON examples(sense_id);
CREATE INDEX idx_pron_entry ON pronunciations(entry_id);
CREATE INDEX idx_forms_norm ON forms(form_norm);
CREATE INDEX idx_translations_entry ON translations(entry_id);
`;
