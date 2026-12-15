#!/usr/bin/env bash
# Listraductor launcher for Linux/macOS/Git Bash:
# checks requirements, keeps dependencies up to date, builds the database if needed,
# builds the app and starts the local server.
#
#   ./run.sh                 full setup + production server (http://localhost:4321)
#   ./run.sh --sample        quick sample database (~120 MB download, ~1,500 entries)
#   ./run.sh --dev           development server with hot reload
#   ./run.sh --no-start      prepare everything but do not start the server
#   ./run.sh --rebuild-db    rebuild data/dict.db even if it already exists
#   ./run.sh --help          show this help

set -u

cd "$(dirname "$0")" || exit 1

SAMPLE=0
DEV=0
NO_START=0
REBUILD_DB=0

usage() {
  cat <<'EOF'
Usage: ./run.sh [options]

  (no options)     Install dependencies, build data/dict.db if missing, build the app and start it.
  --sample         Use a small sample dataset (~120 MB download, ~1,500 entries) instead of the full ~3.4 GB source.
  --dev            Start the Astro development server (hot reload) instead of the production build.
  --no-start       Prepare dependencies, database and build, but do not start the server.
  --rebuild-db     Delete and rebuild data/dict.db even if it already exists.
  -h, --help       Show this help.

Environment variables:
  PORT             Port to listen on (default: 4321)
  HOST             Address to bind (default: 127.0.0.1)
  LISTRADUCTOR_DB  Path to an alternative database file (default: data/dict.db)

Requirements: Node.js 24 or newer (with npm), ~5 GB free disk for the full build, internet on first run.
EOF
}

for arg in "$@"; do
  case "$arg" in
    --sample) SAMPLE=1 ;;
    --dev) DEV=1 ;;
    --no-start) NO_START=1 ;;
    --rebuild-db) REBUILD_DB=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; echo >&2; usage >&2; exit 2 ;;
  esac
done

say() { printf '\n[listraductor] %s\n' "$*"; }
fail() { printf '\nERROR: %s\n\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------------------
# 1. Requirements
# ---------------------------------------------------------------------------
say "Checking Node.js..."
if ! command -v node >/dev/null 2>&1; then
  fail "Node.js was not found. Install Node.js 24 or newer from https://nodejs.org/ (or with nvm: 'nvm install 24') and run this script again."
fi
NODE_RAW="$(node -v 2>/dev/null || true)"
NODE_VER="${NODE_RAW#v}"
NODE_MAJOR="${NODE_VER%%.*}"
case "$NODE_MAJOR" in
  ''|*[!0-9]*) fail "Could not detect the Node.js version (got '$NODE_RAW'). Install Node.js 24 or newer from https://nodejs.org/." ;;
esac
if [ "$NODE_MAJOR" -lt 24 ]; then
  fail "Node.js 24 or newer is required (found $NODE_RAW). Install it from https://nodejs.org/ or with nvm ('nvm install 24 && nvm use 24') and run this script again."
fi
echo "Node.js $NODE_RAW OK"
if ! command -v npm >/dev/null 2>&1; then
  fail "npm was not found. It normally ships with Node.js; reinstall Node.js 24 from https://nodejs.org/."
fi

# ---------------------------------------------------------------------------
# 2. Dependencies
# ---------------------------------------------------------------------------
say "Installing/updating dependencies (npm install)..."
npm install --no-fund --no-audit || fail "npm install failed. Check your internet connection and try again."

# ---------------------------------------------------------------------------
# 3. Database
# ---------------------------------------------------------------------------
DB="data/dict.db"

if [ "$REBUILD_DB" -eq 1 ]; then
  say "Removing existing database (--rebuild-db)..."
  rm -f "$DB" "$DB-wal" "$DB-shm" "$DB-journal"
fi

if [ -f "$DB" ]; then
  echo "Database already present: $DB (skipping download/build). Use --rebuild-db to rebuild it."
else
  mkdir -p data/raw
  if [ "$SAMPLE" -eq 1 ]; then
    say "Sample mode: preparing a small dataset (~120 MB)..."
    if [ ! -f data/raw/sample.jsonl ]; then
      node scripts/download.ts --limit-bytes 120000000 --out data/raw/sample.jsonl || fail "Sample download failed. Run the script again to resume."
    fi
    say "Building sample database..."
    node scripts/build-db.ts --input data/raw/sample.jsonl --output "$DB" --sample 1500 || fail "Database build failed."
  else
    if [ ! -f data/raw/kaikki-en.jsonl ] && [ ! -f data/raw/raw-wiktextract-data.jsonl.gz ]; then
      say "Downloading dictionary source (~3.4 GB). This only happens once; the download is resumable."
      node scripts/download.ts || fail "Download failed. Run this script again to resume."
    fi
    say "Building dictionary database (~4 min, ~815 MB)..."
    node scripts/build-db.ts || fail "Database build failed."
  fi
fi

# ---------------------------------------------------------------------------
# 4. Run
# ---------------------------------------------------------------------------
export HOST="${HOST:-127.0.0.1}"
export PORT="${PORT:-4321}"

if [ "$DEV" -eq 1 ]; then
  say "Starting development server (Astro, hot reload)..."
  echo "Open http://localhost:$PORT  (Ctrl+C to stop)"
  exec npm run dev
fi

say "Building the web app (Astro + Tailwind)..."
npm run build || fail "Build failed."

if [ "$NO_START" -eq 1 ]; then
  say "All set: dependencies, database and build are up to date (--no-start)."
  exit 0
fi

say "Starting Listraductor..."
echo "Open http://localhost:$PORT  (Ctrl+C to stop)"
exec npm start
