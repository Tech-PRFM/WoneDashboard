export type SourceReviewRow = {
  id: string;
  raceEditionId: string | null;
  raceTitle: string;
  titleOrigin: "catalog" | "page evidence" | "unavailable";
  year: number | null;
  waitingRunners: number | null;
  waitingEntries: number | null;
  status: string;
  reviewStatus: string;
  origin: string;
  url: string | null;
  host: string | null;
  confidence: string | null;
  providerKey: string | null;
  providerStatus: string | null;
  evidence: Record<string, unknown>;
  candidates: unknown[];
  runs: unknown[];
  rejectedUrls: string[];
  searchStartedAt: string | null;
  updatedAt: string;
  version: string;
};

export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function safeSourceUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function searchInProgress(source: Pick<SourceReviewRow, "searchStartedAt">, now = Date.now()) {
  if (!source.searchStartedAt) return false;
  const started = Date.parse(source.searchStartedAt);
  return Number.isFinite(started) && now - started < 45 * 60_000;
}

export function reviewBlock(source: SourceReviewRow, action: "CONFIRMED" | "REJECTED", now = Date.now()): string | null {
  if (source.reviewStatus !== "PROPOSED") return "This proposal has already been reviewed. Refresh the list.";
  if (searchInProgress(source, now)) return "Searching. Try again in a few minutes.";
  if (action === "CONFIRMED" && !source.raceEditionId) return "Assign an edition in the main app before confirming this source.";
  if (action === "CONFIRMED" && !safeSourceUrl(source.url)) return "A usable HTTP(S) source link is required.";
  return null;
}

export type SourceFilters = { query: string; confidence: string; host: string; edition: string };
export function filterSources(rows: SourceReviewRow[], filters: SourceFilters): SourceReviewRow[] {
  const query = filters.query.trim().toLowerCase();
  return rows.filter((row) => row.reviewStatus === "PROPOSED" && !!row.url?.trim()
    && (!query || [row.raceTitle, row.year, row.host, row.providerKey,
      ...(Array.isArray(row.evidence.queries) ? row.evidence.queries : []),
    ].join(" ").toLowerCase().includes(query))
    && (!filters.confidence || (row.confidence || "UNKNOWN") === filters.confidence)
    && (!filters.host || (row.host || "UNKNOWN") === filters.host)
    && (!filters.edition || (filters.edition === "present" ? !!row.raceEditionId : !row.raceEditionId)))
    .sort((a, b) => (b.waitingRunners ?? -1) - (a.waitingRunners ?? -1) || a.raceTitle.localeCompare(b.raceTitle) || a.id.localeCompare(b.id));
}

export function validateSourceReview(input: unknown) {
  const body = record(input);
  if (body.reviewStatus !== "CONFIRMED" && body.reviewStatus !== "REJECTED") return { ok: false as const, message: "Choose confirm or reject." };
  if (body.expectedReviewStatus !== "PROPOSED") return { ok: false as const, message: "Send the PROPOSED review state displayed on this screen." };
  if (typeof body.version !== "string" || !/^[a-f0-9]{64}$/.test(body.version)) return { ok: false as const, message: "Refresh the source before reviewing it." };
  if (typeof body.note !== "string" || !body.note.trim() || body.note.length > 2000) return { ok: false as const, message: "A review note of 1 to 2,000 characters is required." };
  if (Object.keys(body).some((key) => !["version", "reviewStatus", "expectedReviewStatus", "note", "url"].includes(key))) return { ok: false as const, message: "Unexpected review field." };
  if (body.url !== undefined && (body.reviewStatus !== "CONFIRMED" || !safeSourceUrl(body.url))) return { ok: false as const, message: "Only confirmation can include a valid HTTP(S) replacement URL." };
  return { ok: true as const, version: body.version, body: {
    reviewStatus: body.reviewStatus as "CONFIRMED" | "REJECTED", note: body.note.trim(),
    expectedReviewStatus: body.expectedReviewStatus,
    ...(body.url === undefined ? {} : { url: safeSourceUrl(body.url)! }),
  } };
}

export function applySourceConflict(rows: SourceReviewRow[], id: string, payload: unknown): SourceReviewRow[] {
  const source = record(record(record(payload).error).source);
  if (source.id !== id || !["PROPOSED", "CONFIRMED", "REJECTED"].includes(String(source.reviewStatus))) return rows;
  if (source.reviewStatus !== "PROPOSED") return rows.filter((row) => row.id !== id);
  return rows.map((row) => row.id !== id ? row : { ...row,
    url: typeof source.url === "string" || source.url === null ? source.url : row.url,
    host: typeof source.host === "string" || source.host === null ? source.host : row.host,
    // A full authenticated refresh must supply a new local revision before another decision.
    version: "",
  });
}
