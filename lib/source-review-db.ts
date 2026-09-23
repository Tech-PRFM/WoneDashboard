import "server-only";
import { createHash } from "node:crypto";
import { getPool } from "./db";
import { record, type SourceReviewRow } from "./source-review";

export const SOURCE_REVIEW_SQL = `
  SELECT s.id, s."raceEditionId", s.year, s.status, s."reviewStatus", s.origin,
    s.url, s.host, s.confidence, s."providerKey", s."providerStatus", s.evidence,
    s.candidates, s.runs, s."rejectedUrls", s."searchStartedAt", s."updatedAt",
    COALESCE(NULLIF(e.title, ''), NULLIF(r.title, '')) AS "catalogTitle",
    CASE WHEN s."raceEditionId" IS NULL THEN NULL ELSE COALESCE(w.runners, 0) END AS "waitingRunners",
    CASE WHEN s."raceEditionId" IS NULL THEN NULL ELSE COALESCE(w.entries, 0) END AS "waitingEntries"
  FROM public.race_result_sources s
  LEFT JOIN public.race_editions e ON e.id = s."raceEditionId"
  LEFT JOIN public.races r ON r.id = e."raceId"
  LEFT JOIN (
    SELECT "matchedRaceEditionId", count(DISTINCT "userId")::int AS runners, count(*)::int AS entries
    FROM public.unmatched_race_entries
    WHERE status::text IN ('IN_REVIEW', 'PENDING') AND "matchedResultId" IS NULL
      AND "verificationStatus"::text IS DISTINCT FROM 'VERIFIED'
    GROUP BY "matchedRaceEditionId"
  ) w ON w."matchedRaceEditionId" = s."raceEditionId"
`;

const iso = (value: unknown) => value instanceof Date ? value.toISOString() : typeof value === "string" ? value : null;
export function sourceFromDb(row: Record<string, unknown>): SourceReviewRow {
  const evidence = record(row.evidence);
  const ai = record(evidence.ai);
  const pageTitle = [ai.eventNameOnPage, evidence.officialRaceName].find((v) => typeof v === "string" && v.trim());
  const raceTitle = String(row.catalogTitle || pageTitle || "Race awaiting identification");
  // nameKey is deliberately neither a display name nor a dashboard-generated cluster key.
  const version = createHash("sha256").update(JSON.stringify([
    row.id, iso(row.updatedAt), row.url, row.reviewStatus, row.raceEditionId, row.evidence, iso(row.searchStartedAt),
  ])).digest("hex");
  return {
    ...row, raceTitle, titleOrigin: row.catalogTitle ? "catalog" : pageTitle ? "page evidence" : "unavailable",
    evidence, candidates: Array.isArray(row.candidates) ? row.candidates : [],
    runs: Array.isArray(row.runs) ? row.runs : [],
    rejectedUrls: Array.isArray(row.rejectedUrls) ? row.rejectedUrls : [],
    searchStartedAt: iso(row.searchStartedAt), updatedAt: iso(row.updatedAt) || "", version,
  } as SourceReviewRow;
}

export async function readSources(id?: string): Promise<SourceReviewRow[]> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout = '15s'");
    const result = await client.query(SOURCE_REVIEW_SQL + (id
      ? " WHERE s.id = $1"
      : ` WHERE s."reviewStatus" = 'PROPOSED' AND NULLIF(BTRIM(s.url), '') IS NOT NULL ORDER BY s.id`), id ? [id] : []);
    await client.query("COMMIT");
    return result.rows.map(sourceFromDb);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
