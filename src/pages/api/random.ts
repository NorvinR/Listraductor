import type { APIRoute } from "astro";
import { dbStatus, getDb } from "../../lib/db.ts";
import { randomEntry } from "../../lib/search.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export const GET: APIRoute = () => {
  const status = dbStatus();
  if (!status.ok) return json({ error: "db_not_ready", message: status.message }, 503);
  try {
    const entry = randomEntry(getDb());
    if (!entry) return json({ error: "empty_dictionary" }, 404);
    return json({ entry });
  } catch (err) {
    return json({ error: "random_failed", message: err instanceof Error ? err.message : String(err) }, 500);
  }
};
