import { requireOpsApi, forwardMainApp } from "../../../../../../lib/ops-api";
import { callMainApp } from "../../../../../../lib/main-app";
import { readSources } from "../../../../../../lib/source-review-db";
import { reviewBlock, validateSourceReview } from "../../../../../../lib/source-review";

const failure = (status: number, code: string, message: string) => Response.json({ ok: false, error: { code, message } },
  { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireOpsApi();
  if (denied) return denied;
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return failure(415, "JSON_REQUIRED", "Review requests require application/json.");
  const validated = validateSourceReview(await request.json().catch(() => null));
  if (!validated.ok) return failure(422, "VALIDATION", validated.message);
  if (process.env.OPS_SOURCE_REVIEW_ENABLED === "false") return failure(503, "REVIEW_NOT_ENABLED", "Source review is disabled by dashboard configuration. No changes were made.");
  const { id } = await context.params;
  try {
    const [source] = await readSources(id);
    if (!source) return failure(404, "SOURCE_NOT_FOUND", "This source no longer exists. Refresh the list.");
    if (source.version !== validated.version) return failure(409, "STALE_SOURCE", "This proposal changed since you opened it. Refresh and inspect it again.");
    if (source.reviewStatus !== validated.body.expectedReviewStatus) return failure(409, "STALE_SOURCE", "The review state changed. Refresh and inspect it again.");
    const blocked = reviewBlock({ ...source, url: validated.body.url || source.url }, validated.body.reviewStatus);
    if (blocked) return failure(409, "REVIEW_BLOCKED", blocked);
    return forwardMainApp(await callMainApp(`/api/admin/sources/${encodeURIComponent(id)}/review`, { method: "POST", body: validated.body }));
  } catch {
    return failure(503, "SOURCE_CHECK_FAILED", "Could not check the latest source. Refresh before retrying.");
  }
}
