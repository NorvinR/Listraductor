import type { APIRoute } from "astro";
import { dbStatus, getDb } from "../../lib/db.ts";
import { suggest } from "../../lib/search.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export const GET: APIRoute = ({ url }) => {
  const q = (url.searchParams.get("q") ?? "").trim();
  if (q.length < 1) return json({ query: q, suggestions: [] });

  const status = dbStatus();
  if (!status.ok) return json({ query: q, suggestions: [], error: "db_not_ready" }, 503);

  try {
    return json({ query: q, suggestions: suggest(getDb(), q, 12) });
  } catch (err) {
    return json(
      { query: q, suggestions: [], error: "suggest_failed", message: err instanceof Error ? err.message : String(err) },
      500,
    );
  }
};
