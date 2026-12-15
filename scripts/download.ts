#!/usr/bin/env node
/**
 * Download the Wiktionary extract used to build the dictionary database.
 *
 *   node scripts/download.ts                 # Kaikki English JSONL (~3.4 GB, pre-filtered to English)
 *   node scripts/download.ts --raw           # Raw Wiktextract JSONL.GZ (~2.9 GB, all languages; filtered at ingest)
 *   node scripts/download.ts --limit-bytes 50000000   # Only the first N bytes (quick sample)
 *
 * Downloads are resumable: a ".part" file is kept and continued with a Range request.
 */
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const SOURCES = {
  kaikki: {
    url: "https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl",
    out: path.join(ROOT, "data", "raw", "kaikki-en.jsonl"),
  },
  raw: {
    url: "https://kaikki.org/dictionary/raw-wiktextract-data.jsonl.gz",
    out: path.join(ROOT, "data", "raw", "raw-wiktextract-data.jsonl.gz"),
  },
} as const;

function parseArgs(argv: string[]) {
  const args = { raw: false, out: null as string | null, limitBytes: 0, force: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--raw") args.raw = true;
    else if (a === "--force") args.force = true;
    else if (a === "--help" || a === "-h") args.help = true;
    else if (a === "--out") args.out = argv[++i] ?? null;
    else if (a === "--limit-bytes") {
      const n = Number(argv[++i]);
      if (!Number.isFinite(n) || n <= 0) throw new Error("--limit-bytes needs a positive number");
      args.limitBytes = Math.floor(n);
    } else if (!a.startsWith("--")) {
      // Allow `--raw` style source name as positional for convenience.
      if (a === "raw") args.raw = true;
      else if (a === "kaikki") args.raw = false;
      else throw new Error(`Unknown argument: ${a}`);
    } else throw new Error(`Unknown argument: ${a}`);
  }
  return args;
}

function fmtBytes(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + " GB";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + " MB";
  if (n >= 1e3) return (n / 1e3).toFixed(0) + " KB";
  return n + " B";
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      [
        "Usage: node scripts/download.ts [--raw] [--out FILE] [--limit-bytes N] [--force]",
        "",
        "  (default)         Kaikki English JSONL (~3.4 GB)",
        "  --raw             Raw Wiktextract JSONL.GZ (~2.9 GB, all languages)",
        "  --out FILE        Destination file",
        "  --limit-bytes N   Download only the first N bytes (sample)",
        "  --force           Overwrite an existing complete file",
      ].join("\n"),
    );
    return;
  }

  const src = args.raw ? SOURCES.raw : SOURCES.kaikki;
  const dest = args.out ? path.resolve(args.out) : src.out;
  const part = dest + ".part";

  fs.mkdirSync(path.dirname(dest), { recursive: true });

  if (fs.existsSync(dest) && !args.force) {
    const size = fs.statSync(dest).size;
    console.log(`Already downloaded: ${dest} (${fmtBytes(size)}). Use --force to download again.`);
    return;
  }
  if (fs.existsSync(dest) && args.force) fs.rmSync(dest, { force: true });
  if (args.limitBytes > 0) fs.rmSync(part, { force: true });

  console.log(`Source: ${src.url}`);
  console.log(`Target: ${dest}`);

  let attempt = 0;
  while (attempt < 6) {
    attempt++;
    const existing = fs.existsSync(part) ? fs.statSync(part).size : 0;
    let rangeStart = existing;
    let rangeEnd: number | null = null;
    if (args.limitBytes > 0) {
      if (existing >= args.limitBytes) break;
      rangeEnd = args.limitBytes - 1;
    }

    const headers: Record<string, string> = {
      "User-Agent": "Listraductor/1.0 (personal offline dictionary; Node.js)",
      Accept: "*/*",
      // Keep the byte stream identical to the file on disk so Range resume stays correct.
      "Accept-Encoding": "identity",
    };
    if (existing > 0 || rangeEnd !== null) headers.Range = `bytes=${rangeStart}-${rangeEnd ?? ""}`;

    let res: Response;
    try {
      res = await fetch(src.url, { headers, redirect: "follow" });
    } catch (err) {
      console.error(`Network error (attempt ${attempt}): ${(err as Error).message}`);
      if (attempt >= 6) throw err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      continue;
    }

    if (res.status === 416) {
      // Nothing more to fetch: our partial file already covers the range.
      break;
    }
    if (res.status === 200 && existing > 0) {
      // Server ignored our Range header: restart from scratch.
      console.log("Server does not support resume; restarting download.");
      fs.rmSync(part, { force: true });
      rangeStart = 0;
    } else if (res.status !== 200 && res.status !== 206) {
      console.error(`Unexpected HTTP ${res.status} ${res.statusText} (attempt ${attempt})`);
      if (attempt >= 6) throw new Error(`Download failed with HTTP ${res.status}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      continue;
    }
    if (!res.body) throw new Error("Empty response body");

    const contentLength = Number(res.headers.get("content-length") ?? 0);
    const total = args.limitBytes > 0 ? args.limitBytes : (res.status === 206 ? rangeStart + contentLength : contentLength);
    let received = rangeStart;
    let lastPrint = 0;
    let lastBytes = rangeStart;
    let lastTime = Date.now();
    const startedAt = Date.now();

    const counter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        const now = Date.now();
        if (now - lastPrint > 3000) {
          lastPrint = now;
          const speed = ((received - lastBytes) / Math.max(1, now - lastTime)) * 1000;
          lastBytes = received;
          lastTime = now;
          const pct = total > 0 ? ` (${((received / total) * 100).toFixed(1)}%)` : "";
          const eta = total > 0 && speed > 0 ? ` ETA ${Math.max(0, Math.round((total - received) / speed))}s` : "";
          process.stdout.write(`\r  ${fmtBytes(received)} / ${total > 0 ? fmtBytes(total) : "?"}${pct}  ${fmtBytes(speed)}/s${eta}   `);
        }
        controller.enqueue(chunk);
      },
    });

    const writeStream = fs.createWriteStream(part, { flags: rangeStart > 0 ? "a" : "w" });
    try {
      await pipeline(Readable.fromWeb(res.body as any), counter, writeStream);
    } catch (err) {
      // Keep the .part file and retry from its current size.
      console.error(`\nInterrupted: ${(err as Error).message}`);
      if (attempt >= 6) throw err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      continue;
    }

    const expectedSize = total > 0 ? total : 0;
    const actualSize = fs.statSync(part).size;
    const done = args.limitBytes > 0 ? actualSize >= args.limitBytes : expectedSize === 0 || actualSize >= expectedSize;
    if (!done) {
      console.error(`\nIncomplete download (${fmtBytes(actualSize)} of ${fmtBytes(expectedSize)}). Retrying...`);
      continue;
    }
    const elapsed = (Date.now() - startedAt) / 1000;
    console.log(`\nDone: ${fmtBytes(actualSize)} in ${elapsed.toFixed(1)}s`);
    break;
  }

  if (!fs.existsSync(part)) throw new Error("Download produced no file");
  fs.rmSync(dest, { force: true });
  fs.renameSync(part, dest);
  console.log(`Saved to ${dest}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
