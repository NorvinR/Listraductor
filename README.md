# Listraductor

Offline **English dictionary web app** with **Spanish translations**, built with **Astro (SSR) + Tailwind CSS v4 + `node:sqlite` (FTS5)**. It searches English words only and shows definitions, examples, pronunciation and forms in English, plus the Spanish translation of the word. Reference engine for **LisTranslator**.

Data comes from [Wiktionary](https://en.wiktionary.org/) through [Wiktextract/Kaikki](https://kaikki.org/dictionary/English/) and is licensed **CC BY-SA 4.0**.

> 📖 **Documentación completa en español:** [DOCUMENTACION.md](DOCUMENTACION.md) (requisitos, scripts de arranque, guía de uso, arquitectura, API y solución de problemas).

## Features

- Exact lookup, inflection/alternative-form resolution (`dictionaries` → `dictionary`), prefix suggestions, full-text search inside definitions, and fuzzy "did you mean…?" suggestions.
- Each entry: part-of-speech tabs, numbered senses, examples, IPA (UK/US), pronunciation audio (streamed from Wikimedia on demand), inflected forms, and a **Spanish** translation line.
- Autocomplete under the search box (debounced, min. 2 characters, last query wins).
- Server-rendered results (`/?q=run`), works without JavaScript for basic lookups.
- Single page, responsive, light/dark following the system theme. Favicon: gold fleur-de-lis on navy.
- Zero native dependencies: SQLite with FTS5 is provided by Node's built-in `node:sqlite`.

## Requirements (local)

| Requirement | Detail |
|---|---|
| **Node.js 24+** | Mandatory (runs TypeScript directly; `node:sqlite` includes FTS5). No C compiler, Python or system SQLite needed. Pinned in `.nvmrc` and `engines`. |
| **npm** | Ships with Node.js (tested with 11.x). |
| **OS** | Windows 10/11 x64 or Linux x64. |
| **Free port** | `4321` by default (override with `PORT`). |
| **Disk** | ~600 MB with `data/dict.db` included; ~5 GB free to build from scratch (3.4 GB JSONL + 814 MB DB + temp files). |
| **RAM** | ~1 GB recommended. |
| **Network** | First run only (data download if the DB is missing, `npm install`) and for pronunciation audio. Everything else works offline. |
| **Time** | From scratch: download 2–10 min + DB build ~4 min + build ~15 s. Later starts: seconds. |

## Quick start (one command)

Launchers check requirements, update dependencies, build the database if missing, build the app and start the local server:

```powershell
# Windows (cmd or double-click)
run.cmd                 # full setup + production server → http://localhost:4321
run.cmd --sample        # quick sample database (~120 MB download, ~1,500 entries)
run.cmd --dev           # development server (hot reload)
run.cmd --no-start      # prepare everything, do not start
run.cmd --rebuild-db    # force rebuilding data\dict.db
```

```bash
# Linux / macOS / Git Bash
chmod +x run.sh
./run.sh                # full setup + production server → http://localhost:4321
./run.sh --sample       # quick sample database (~120 MB download)
./run.sh --dev          # development server (hot reload)
./run.sh --no-start     # prepare everything, do not start
./run.sh --rebuild-db   # force rebuilding data/dict.db
```

Environment variables: `HOST` (default `127.0.0.1`), `PORT` (default `4321`), `LISTRADUCTOR_DB` (default `data/dict.db`).

## Manual setup

```bash
npm install

# 1. Data (choose one)
npm run download          # full Kaikki English JSONL (~3.4 GB) → data/raw/kaikki-en.jsonl
# or a quick sample:
#   node scripts/download.ts --limit-bytes 120000000 --out data/raw/sample.jsonl
#   npm run build:db -- --input data/raw/sample.jsonl --sample 1500

# 2. Build the database (data/dict.db, atomic swap)
npm run build:db          # full build (~1.5M entries, ~814 MB, ~4 min)

# 3. Run
npm run dev               # http://localhost:4321
# production:
npm run build && npm start
```

`npm run db:sample` builds a small `data/sample.db` from `data/raw/sample.jsonl` (useful for tests/demos). To run the app against it, set `LISTRADUCTOR_DB`:

```powershell
# PowerShell
$env:LISTRADUCTOR_DB = ".\data\sample.db"; npm run dev
```

## Scripts

| Command | Description |
|---|---|
| `npm run download` | Download the Kaikki English JSONL (resumable). Flags: `--raw` (raw Wiktextract `.jsonl.gz`, all languages, filtered at ingest), `--out FILE`, `--limit-bytes N`, `--force` |
| `npm run build:db` | Stream-ingest the JSONL into `data/dict.db`. Flags: `--sample N`, `--input FILE`, `--output FILE`, `--batch N` |
| `npm run dev` | Astro dev server on `http://localhost:4321` |
| `npm run build` / `npm start` | Production SSR build and server (`dist/server/entry.mjs`) |
| `npm test` | Unit and search-contract tests (`node --test`) |

Environment variable `LISTRADUCTOR_DB` can point to an alternative database file.

## How it works

```
Kaikki JSONL ──stream──▶ scripts/build-db.ts ──▶ data/dict.db (SQLite + FTS5)
                                                       ▲
src/pages/index.astro (SSR) ──▶ src/lib/search.ts ─────┘
src/pages/api/{search,suggest,random}.ts ──▶ src/lib/search.ts
```

- **Ingest** (`src/lib/ingest.ts`): keeps only `lang_code === "en"` records; normalizes POS names (`adj` → `adjective`, …); extracts senses (gloss + tags + up to 3 examples), pronunciations (IPA + accent + audio URL), forms, and **only Spanish translations**. Writes in batched transactions, creates indexes at the end, optimizes the FTS index and vacuums.
- **Database tables**: `entries`, `senses`, `examples`, `pronunciations`, `forms`, `translations`, `lemmas` (distinct normalized lemmas for prefix/fuzzy lookups), `entries_fts` (FTS5 over lemma + glosses, BM25 with lemma weighted ×10).
- **Query cascade** (`src/lib/search.ts`): exact lemma → inflection form → prefix suggestions → full-text → fuzzy (edit distance ≤ 2, time-budgeted) → none. The response always reports the `strategy` used. `mode=fulltext` jumps straight to definitions search.
- **Normalization** (`src/lib/normalize.ts`) is shared by ingest and queries: trim, lowercase, unify apostrophes, strip edge punctuation, fold diacritics; FTS queries are quoted token by token.

## HTTP API

| Route | Description |
|---|---|
| `GET /?q=word` | HTML page; optional `&mode=fulltext` |
| `GET /api/search?q=word[&mode=fulltext][&limit=20]` | JSON `SearchResult` (`strategy`, `entries`, `suggestions`, `formOf`, `total`, `truncated`, `elapsedMs`) |
| `GET /api/suggest?q=prefix` | JSON `{ query, suggestions }` (prefix only, no full-text/fuzzy) |
| `GET /api/random` | JSON `{ entry }` — random entry with a Spanish translation when available |

## Tests

`npm test` covers normalization, ingest filtering, exact/form/prefix/full-text/fuzzy strategies, translation attachment, homographs, truncation, SQL-ish input and edit distance.

## Copyright, credits and license

- **Original idea, concept and product design:** © 2026 NorvinR.
- **Code:** generated with assistance from DeepSeek V4.1 Flash 1214 (provider `deepseek`, model ID `deepseek-flash`); released under the [MIT License](LICENSE).
- **Dictionary content:** © Wiktionary contributors, available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The app shows this attribution in the footer and links every entry to its Wiktionary page. If you redistribute the database or a modified version of it, it must remain under CC BY-SA 4.0.
- **Stack:** Astro, Tailwind CSS and Node.js under their respective licenses.
