# Sources awaiting review (Part 1)

The Sources review tab is separate from Results queue. Existing dashboard tabs are unchanged.

## Implemented

- Admin-authenticated, no-store GET /api/ops/sources, backed by read-only SELECTs.
- Every PROPOSED source with a nonblank page URL is loaded, including records beyond 100.
- Search, confidence, host and edition filters; 25-row pages; known waiting-runner counts sorted descending.
- Evidence cards: page type, finish-time count, name coverage, city/year, AI verdict, owner, held-back reason, provider and recorded auto-confirm checks.
- Alternate pages, search cost/history, rejected pages and raw evidence inspectors.
- Admin-only safe HTTP(S) links, with no referrer sent to the source page.
- Confirm/reject dialogs with review note, inspection acknowledgement, optional confirmation URL override.
- J/K navigation, C/R review dialogs, auto-next only after an audited successful response.
- 30-second visible-tab refresh; failed reads disable decisions; stale local proposal checks.
- POST /api/ops/sources/:id/review forwards documented fields to the main app with the administrator's Clerk token. No source/entry/audit DB writes occur in this project.

## September 20 API contract update

The updated shared document states Phase 7 is live. Source reviews send the required expectedReviewStatus (PROPOSED for this screen). The main app compares that state transactionally and returns 409 SOURCE_CHANGED with error.source when another reviewer wins. The dashboard displays the current state, closes the stale decision, refreshes, and never automatically retries the write. Its additional local version preflight also detects URL/evidence changes before forwarding; it is not an atomic cross-service revision check.

Repository access is no longer needed to implement the documented review contract. OPS_SOURCE_REVIEW_ENABLED=false remains an explicit operator pause; otherwise actions are enabled when MAIN_APP_URL is configured. Authenticated production confirm/reject has not been executed during this change. Local contract tests are not a substitute for that release check.

Sources without an edition have NULL (unknown) runner/entry counts. The dashboard does not recreate nameKeyOf, build cluster keys, or fuzzy-join imported race names. These require the main app's authoritative cluster listing API; its route/response are not specified in the document. Supply that API contract to finish these counts and original display names. Current fallback shows catalogue title where linked, otherwise explicitly labelled page evidence; where unavailable, it shows a recorded search query without claiming it is the race title.

Waiting counts for linked editions count distinct userId and active PENDING/IN_REVIEW entries without a saved result and not VERIFIED. They are edition-level counts, not a guess about name-only clusters.

## Validation

Run `node --test scripts/source-review.test.mjs scripts/ops-request.test.mjs scripts/ops-endpoints.test.mjs`, `npm run typecheck`, and `npm run build`.

`node scripts/source-review-preview.mjs` starts a localhost-only synthetic-data UI on port 3051. It does not read credentials, databases, or call the main application. Never deploy this preview.

Read-only live check on September 20, 2026: 162 proposed pages, 11 edition-linked, 151 without editions. These are a point-in-time verification, not hardcoded UI counts.

No production source was confirmed or rejected. No deployment was performed for this change.

## Release checks

1. Obtain the authoritative cluster-list API contract; the updated document still lists edition-candidates but no route that lists API-issued cluster keys.
2. Add cluster enrichment without client-generated cluster keys, then verify runner counts against main-app responses.
3. Verify the documented expectedReviewStatus / SOURCE_CHANGED behavior with an isolated approved sample.
4. With an isolated agreed test source, exercise confirm, reject, URL override, no-edition refusal and concurrent worker changes. Check main-app audit records and entry transitions.
5. Check MAIN_APP_URL and any explicit OPS_SOURCE_REVIEW_ENABLED=false pause before deployment. Deploy the dashboard separately.

The document's edition-assignment screen, locate-queue monitor and phase-6 agent queue are Parts 2-4 and are not implemented by this Part 1 change.
