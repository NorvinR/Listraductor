#!/usr/bin/env node
/**
 * Build data/dict.db from a Kaikki/Wiktextract JSONL file.
 *
 *   node scripts/build-db.ts                       # Full English build from data/raw/kaikki-en.jsonl (or raw .jsonl.gz)
 *   node scripts/build-db.ts --sample 1500         # Only the first 1500 valid English entries (quick sample)
 *   node scripts/build-db.ts --input file.jsonl --output data/other.db
 *
 * The database is built in a temporary file and swapped in atomically when finished.
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { createGunzip } from "node:zlib";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { finalizeDb, parseRecord, prepareInserts } from "../src/lib/ingest.ts";
import { TABLES_SQL } from "../src/lib/schema.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv: string[]) {
  const args = { sample: 0, input: null as string | null, output: path.join(ROOT, "data", "dict.db"), batch: 2000, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--help" || a === "-h") args.help = true;
    else if (a === "--sample") args.sample = Number(argv[++i] ?? 0);
    else if (a === "--input" || a === "-i") args.input = argv[++i] ?? null;
    else if (a === "--output" || a === "-o") args.output = path.resolve(argv[++i] ?? "");
    else if (a === "--batch") args.batch = Math.max(100, Number(argv[++i] ?? 2000));
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!Number.isFinite(args.sample) || args.sample < 0) throw new Error("--sample needs a positive integer");
  if (!Number.isFinite(args.batch) || args.batch < 1) throw new Error("--batch needs a positive integer");
  return args;
}

function resolveInput(explicit: string | null): string {
  if (explicit) return path.resolve(explicit);
  const candidates = [
    path.join(ROOT, "data", "raw", "kaikki-en.jsonl"),
    path.join(ROOT, "data", "raw", "sample.jsonl"),
    path.join(ROOT, "data", "raw", "raw-wiktextract-data.jsonl.gz"),
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error(
    `No input file found. Run "npm run download" first, or pass --input <file.jsonl[.gz]>.\nLooked in: ${candidates.join(", ")}`,
  );
}

function fmtBytes(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + " GB";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + " MB";
  return (n / 1e3).toFixed(0) + " KB";
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      [
        "Usage: node scripts/build-db.ts [--sample N] [--input FILE] [--output FILE] [--batch N]",
        "",
        "  --sample N      Build from the first N valid English entries",
        "  --input FILE    Source .jsonl or .jsonl.gz (default: data/raw/kaikki-en.jsonl, else raw-wiktextract-data.jsonl.gz)",
        "  --output FILE   Destination database (default: data/dict.db)",
        "  --batch N       Rows per transaction (default: 2000)",
      ].join("\n"),
    );
    return;
  }

  const input = resolveInput(args.input);
  if (!fs.existsSync(input)) throw new Error(`Input file not found: ${input}`);
  const output = args.output;
  const tmp = output + ".tmp";
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.rmSync(tmp, { force: true });

  console.log(`Input:  ${input}`);
  console.log(`Output: ${output}${args.sample ? `  (sample: first ${args.sample} English entries)` : ""}`);

  const startedAt = Date.now();
  const db = new DatabaseSync(tmp);
  let entries = 0;
  let skipped = 0;
  let invalid = 0;
  let senses = 0;
  let lines = 0;
  let inTx = false;

  const commit = () => {
    if (inTx) {
      db.exec("COMMIT");
      inTx = false;
    }
  };

  try {
    db.exec("PRAGMA journal_mode = OFF");
    db.exec("PRAGMA synchronous = OFF");
    db.exec("PRAGMA temp_store = MEMORY");
    db.exec("PRAGMA cache_size = -200000");
    db.exec("PRAGMA foreign_keys = OFF");
    db.exec(TABLES_SQL);
    const stmts = prepareInserts(db);

    const isGzip = input.toLowerCase().endsWith(".gz");
    const fileStream = fs.createReadStream(input);
    const stream = isGzip ? fileStream.pipe(createGunzip()) : fileStream;
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

    try {
      for await (const rawLine of rl) {
        lines++;
        const line = rawLine.trim();
        if (!line) continue;
        let rec: unknown;
        try {
          rec = JSON.parse(line);
        } catch {
          invalid++; // e.g. truncated last line of a partial sample download
          continue;
        }
        const parsed = parseRecord(rec);
        if (!parsed) {
          skipped++;
          continue;
        }
        if (!inTx) {
          db.exec("BEGIN");
          inTx = true;
        }
        senses += stmts.insert(parsed).senses;
        entries++;
        if (entries % args.batch === 0) {
          commit();
          const elapsed = (Date.now() - startedAt) / 1000;
          process.stdout.write(`\r  ${entries.toLocaleString("en-US")} entries  (${senses.toLocaleString("en-US")} senses)  ${elapsed.toFixed(0)}s   `);
        }
        if (args.sample > 0 && entries >= args.sample) break;
      }
    } finally {
      rl.close();
      fileStream.destroy();
      stream.destroy();
    }
    commit();

    process.stdout.write(`\r  Finalizing indexes and FTS…${" ".repeat(40)}`);
    finalizeDb(db);
  } finally {
    db.close();
  }

  fs.rmSync(output, { force: true });
  fs.renameSync(tmp, output);
  const elapsed = (Date.now() - startedAt) / 1000;
  const size = fs.statSync(output).size;
  console.log(
    [
      "",
      `Built ${output}`,
      `  entries: ${entries.toLocaleString("en-US")}`,
      `  senses:  ${senses.toLocaleString("en-US")}`,
      `  skipped (non-English or empty): ${skipped.toLocaleString("en-US")}`,
      `  invalid lines: ${invalid}`,
      `  lines read: ${lines.toLocaleString("en-US")}`,
      `  size: ${fmtBytes(size)}`,
      `  time: ${elapsed.toFixed(1)}s`,
    ].join("\n"),
  );
}

main().catch((err) => {
  console.error("\n" + (err instanceof Error ? err.message : String(err)));
  process.exitCode = 1;
});
