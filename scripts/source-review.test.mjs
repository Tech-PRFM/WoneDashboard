import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import crypto from "node:crypto";
import ts from "typescript";

function load(path, dependencies = {}, globals = {}) {
  const source = fs.readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
  const module = { exports: {} };
  new Function("require", "module", "exports", ...Object.keys(globals), outputText)((name) => {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, module, module.exports, ...Object.values(globals));
  return module.exports;
}
const model = load("../lib/source-review.ts");
const version = "a".repeat(64);
const row = (overrides = {}) => ({ id: "source-1", raceTitle: "Race", year: 2026, raceEditionId: "edition-1", waitingRunners: 2,
  waitingEntries: 3, url: "https://timer.example/results", reviewStatus: "PROPOSED", status: "FOUND", version, evidence: {}, ...overrides });
const body = (overrides = {}) => ({ reviewStatus: "CONFIRMED", expectedReviewStatus: "PROPOSED", note: "Official timing page checked", version, ...overrides });

test("links allow only HTTP(S), without embedded credentials", () => {
  for (const url of ["javascript:alert(1)", "data:text/html,test", "file:///secret", "https://user:pass@example.com", "//example.com", null]) assert.equal(model.safeSourceUrl(url), null);
  assert.equal(model.safeSourceUrl("https://example.com/results"), "https://example.com/results");
});
test("all filters combine and unknown counts sort after known counts", () => {
  const rows = [row({ id: "unknown", waitingRunners: null }), row({ id: "low", waitingRunners: 0 }), row({ id: "high", waitingRunners: 8 })];
  const filters = { query: "", confidence: "", host: "", edition: "" };
  assert.deepEqual(model.filterSources(rows, filters).map((r) => r.id), ["high", "low", "unknown"]);
  const candidate = row({ confidence: "STRONG", host: "timer.example" });
  assert.equal(model.filterSources([candidate], { query: "2026", confidence: "STRONG", host: "timer.example", edition: "present" }).length, 1);
  assert.equal(model.filterSources([candidate], { ...filters, edition: "missing" }).length, 0);
  assert.equal(model.filterSources([row({ reviewStatus: "CONFIRMED" }), row({ url: " " })], filters).length, 0);
});
test("list contains more than 100 sources without silently truncating", () => {
  assert.equal(model.filterSources(Array.from({ length: 162 }, (_, i) => row({ id: String(i) })), { query: "", confidence: "", host: "", edition: "" }).length, 162);
});
test("missing edition blocks confirmation but permits rejection", () => {
  assert.match(model.reviewBlock(row({ raceEditionId: null }), "CONFIRMED"), /Assign an edition/);
  assert.equal(model.reviewBlock(row({ raceEditionId: null }), "REJECTED"), null);
});
test("recent search blocks decisions; expired claims do not", () => {
  const now = Date.parse("2026-09-20T10:00:00Z");
  assert.match(model.reviewBlock(row({ searchStartedAt: "2026-09-20T09:30:00Z" }), "REJECTED", now), /Searching/);
  assert.equal(model.reviewBlock(row({ searchStartedAt: "2026-09-20T09:00:00Z" }), "CONFIRMED", now), null);
  assert.equal(model.searchInProgress({ searchStartedAt: "invalid" }, now), false);
});
test("already reviewed and unusable links cannot confirm", () => {
  assert.match(model.reviewBlock(row({ reviewStatus: "CONFIRMED" }), "CONFIRMED"), /already/);
  assert.match(model.reviewBlock(row({ url: "javascript:alert(1)" }), "CONFIRMED"), /HTTP/);
});
test("review validation rejects missing notes, stale tokens, bad URLs and unknown fields", () => {
  for (const input of [null, {}, [], body({ note: " " }), body({ note: "x".repeat(2001) }), body({ version: "" }), body({ reviewStatus: "PROPOSED" }), body({ url: "javascript:bad" }), body({ raceEditionId: "other" }), body({ reviewStatus: "REJECTED", url: "https://example.com" })]) assert.equal(model.validateSourceReview(input).ok, false);
  assert.equal(model.validateSourceReview(body()).ok, true);
  assert.equal(model.validateSourceReview(body({ url: "https://example.com" })).ok, true);
});

const dbModel = load("../lib/source-review-db.ts", { "server-only": {}, "node:crypto": crypto, "./db": {}, "./source-review": model });
test("nameKey never supplies title; page evidence is labelled", () => {
  const source = dbModel.sourceFromDb({ ...row(), nameKey: undefined, catalogTitle: null, evidence: {} });
  assert.equal(source.raceTitle, "Race awaiting identification");
  assert.equal(source.titleOrigin, "unavailable");
  const fromPage = dbModel.sourceFromDb({ ...row(), evidence: { ai: { eventNameOnPage: "Page race" } } });
  assert.equal(fromPage.raceTitle, "Page race");
  assert.equal(fromPage.titleOrigin, "page evidence");
});
test("proposal version changes when URL, edition or evidence changes", () => {
  const original = dbModel.sourceFromDb(row()).version;
  for (const changes of [{ url: "https://other.example" }, { raceEditionId: null }, { evidence: { timeCount: 4 } }, { reviewStatus: "CONFIRMED" }]) assert.notEqual(dbModel.sourceFromDb(row(changes)).version, original);
});
test("source query uses edition IDs, never SQL name normalization or a 100-row cap", () => {
  assert.match(dbModel.SOURCE_REVIEW_SQL, /count\(DISTINCT "userId"\)/);
  assert.match(dbModel.SOURCE_REVIEW_SQL, /THEN NULL/);
  assert.doesNotMatch(dbModel.SOURCE_REVIEW_SQL, /nameKey|regexp_replace|LIMIT 100/i);
});

function route({ denial = null, enabled = true, sources = [row()], upstream = { status: 200, payload: { ok: true } } } = {}) {
  const calls = [];
  const prefix = "../../../../../../lib/";
  const { POST } = load("../app/api/ops/sources/[id]/review/route.ts", {
    [prefix + "ops-api"]: { requireOpsApi: async () => denial, forwardMainApp: (r) => Response.json(r.payload, { status: r.status }) },
    [prefix + "main-app"]: { callMainApp: async (...args) => { calls.push(args); return upstream; } },
    [prefix + "source-review-db"]: { readSources: async () => sources },
    [prefix + "source-review"]: model,
  }, { process: { env: { OPS_SOURCE_REVIEW_ENABLED: String(enabled) } } });
  const run = (value = body()) => POST(new Request("https://ops.example/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) }), { params: Promise.resolve({ id: "source/test" }) });
  return { run, calls, POST };
}
for (const status of [401, 403]) test(`review auth ${status} cannot reach upstream`, async () => {
  const r = route({ denial: Response.json({}, { status }) }); assert.equal((await r.run()).status, status); assert.equal(r.calls.length, 0);
});
test("disabled review never makes an upstream call", async () => {
  const r = route({ enabled: false }); assert.equal((await r.run()).status, 503); assert.equal(r.calls.length, 0);
});
test("invalid JSON never reaches upstream", async () => {
  const r = route(); assert.equal((await r.POST(new Request("https://ops.example/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" }), { params: Promise.resolve({ id: "x" }) })).status, 422); assert.equal(r.calls.length, 0);
});
test("cross-origin simple POST content types cannot submit reviews", async () => {
  const r = route(); assert.equal((await r.POST(new Request("https://ops.example/api", { method: "POST", body: JSON.stringify(body()) }), { params: Promise.resolve({ id: "x" }) })).status, 415); assert.equal(r.calls.length, 0);
});
for (const [title, sources, status] of [
  ["missing", [], 404], ["stale", [row({ version: "b".repeat(64) })], 409],
  ["already reviewed", [row({ reviewStatus: "CONFIRMED" })], 409], ["no edition", [row({ raceEditionId: null })], 409],
]) test(`${title} source cannot be confirmed`, async () => {
  const r = route({ sources }); assert.equal((await r.run()).status, status); assert.equal(r.calls.length, 0);
});
test("valid review forwards documented fields only, not the local version", async () => {
  const r = route(); assert.equal((await r.run()).status, 200);
  assert.deepEqual(r.calls, [["/api/admin/sources/source%2Ftest/review", { method: "POST", body: { reviewStatus: "CONFIRMED", expectedReviewStatus: "PROPOSED", note: body().note } }]]);
});
test("expectedReviewStatus is mandatory and cannot be spoofed from another review lane", () => {
  for (const value of [undefined, "CONFIRMED", "REJECTED", null]) assert.equal(model.validateSourceReview(body({ expectedReviewStatus: value })).ok, false);
});
test("SOURCE_CHANGED preserves upstream row and removes settled proposals without retrying", async () => {
  const payload = { ok: false, error: { code: "SOURCE_CHANGED", source: { id: "source-1", reviewStatus: "CONFIRMED" } } };
  const r = route({ upstream: { status: 409, payload } });
  const response = await r.run();
  assert.equal(response.status, 409); assert.deepEqual(await response.json(), payload); assert.equal(r.calls.length, 1);
  assert.deepEqual(model.applySourceConflict([row()], "source-1", payload), []);
});
test("a changed proposal keeps unrelated rows and invalidates its local revision", () => {
  const rows = [row(), row({ id: "other" })];
  const payload = { error: { source: { id: "source-1", reviewStatus: "PROPOSED", url: "https://new.example" } } };
  const updated = model.applySourceConflict(rows, "source-1", payload);
  assert.equal(updated[0].url, "https://new.example"); assert.equal(updated[0].version, ""); assert.deepEqual(updated[1], rows[1]);
  assert.deepEqual(model.applySourceConflict(rows, "other", payload), rows);
});
test("upstream conflict is not converted into success", async () => {
  const r = route({ upstream: { status: 409, payload: { ok: false, error: { code: "IN_PROGRESS" } } } });
  assert.equal((await r.run()).status, 409);
});
test("list endpoint is authenticated and no-store", async () => {
  for (const denial of [Response.json({}, { status: 403 }), null]) {
    let reads = 0;
    const { GET } = load("../app/api/ops/sources/route.ts", {
      "../../../../lib/ops-api": { requireOpsApi: async () => denial },
      "../../../../lib/source-review-db": { readSources: async () => { reads++; return [row()]; } },
    }, { process: { env: {} } });
    const response = await GET();
    assert.equal(reads, denial ? 0 : 1);
    if (!denial) { assert.match(response.headers.get("Cache-Control"), /no-store/); assert.equal((await response.json()).reviewEnabled, false); }
  }
});
