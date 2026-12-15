import type { APIRoute } from "astro";
import { dbStatus, getDb } from "../../lib/db.ts";
import { search } from "../../lib/search.ts";
import type { SearchMode } from "../../lib/types.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export const GET: APIRoute = ({ url }) => {
  const status = dbStatus();
  if (!status.ok) return json({ error: "db_not_ready", message: status.message }, 503);

  const q = url.searchParams.get("q") ?? "";
  const mode: SearchMode = url.searchParams.get("mode") === "fulltext" ? "fulltext" : "auto";
  const limitRaw = Number(url.searchParams.get("limit") ?? 20);
  const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, Math.floor(limitRaw))) : 20;

  try {
    const result = search(getDb(), q, { mode, limit });
    return json(result);
  } catch (err) {
    return json({ error: "search_failed", message: err instanceof Error ? err.message : String(err) }, 500);
  }
};
