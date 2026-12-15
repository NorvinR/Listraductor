import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

let cached: DatabaseSync | null = null;
let cachedPath: string | null = null;
let cachedStamp: string | null = null;

function fileStamp(dbPath: string): string | null {
  try {
    const st = fs.statSync(dbPath);
    return `${dbPath}|${st.mtimeMs}|${st.size}`;
  } catch {
    return null;
  }
}

export function resolveDbPath(): string {
  if (process.env.LISTRADUCTOR_DB) return path.resolve(process.env.LISTRADUCTOR_DB);
  const cwdPath = path.resolve(process.cwd(), "data", "dict.db");
  if (fs.existsSync(cwdPath)) return cwdPath;

  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "..", "..", "data", "dict.db"),
    path.resolve(here, "..", "..", "..", "data", "dict.db"),
    path.resolve(here, "..", "..", "..", "..", "data", "dict.db"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return cwdPath;
}

/** Open a database file in strict read-only mode. */
export function openDb(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  db.exec("PRAGMA query_only = ON");
  db.exec("PRAGMA cache_size = -131072");
  try {
    db.exec("PRAGMA mmap_size = 536870912");
  } catch {
    /* memory mapping is an optimization only */
  }
  return db;
}

/** Connection status for the web layer. */
export function dbStatus(): { ok: boolean; path: string; message?: string } {
  const dbPath = resolveDbPath();
  if (!fs.existsSync(dbPath)) {
    return {
      ok: false,
      path: dbPath,
      message:
        "Dictionary database not found. Run `npm run download` and then `npm run build:db` (or `npm run db:sample` for a quick sample).",
    };
  }
  return { ok: true, path: dbPath };
}

/** Lazy shared read-only connection (throws if the DB is missing). */
export function getDb(): DatabaseSync {
  const dbPath = resolveDbPath();
  const stamp = fileStamp(dbPath);
  if (stamp === null) {
    closeDb();
    throw new Error(
      `Dictionary database not found at ${dbPath}. Run "npm run download" and "npm run build:db".`,
    );
  }
  // Reopen when the file was replaced or rebuilt (path, mtime or size changed).
  if (cached && (cachedPath !== dbPath || cachedStamp !== stamp)) closeDb();
  if (cached) return cached;
  cached = openDb(dbPath);
  cachedPath = dbPath;
  cachedStamp = stamp;
  return cached;
}

/** Reset the cached connection (used by tests or after rebuilding the DB). */
export function closeDb(): void {
  if (cached) {
    try {
      cached.close();
    } catch {
      /* ignore */
    }
  }
  cached = null;
  cachedPath = null;
  cachedStamp = null;
}

export function currentDbPath(): string | null {
  return cachedPath;
}
