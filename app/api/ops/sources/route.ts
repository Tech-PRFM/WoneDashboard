import { requireOpsApi } from "../../../../lib/ops-api";
import { readSources } from "../../../../lib/source-review-db";

export const dynamic = "force-dynamic";
export async function GET() {
  const denied = await requireOpsApi();
  if (denied) return denied;
  try {
    const sources = await readSources();
    return Response.json({ ok: true, sources, total: sources.length, fetchedAt: new Date().toISOString(),
      reviewEnabled: process.env.OPS_SOURCE_REVIEW_ENABLED !== "false" && !!process.env.MAIN_APP_URL?.trim(),
      notice: "Races without an edition need the main app's cluster API for their original names and exact waiting-runner counts. Those counts are unknown, not zero.",
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ ok: false, error: { code: "SOURCE_READ_FAILED", message: "Could not load source proposals. Check the database connection and read-only access to race_result_sources." } },
      { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
