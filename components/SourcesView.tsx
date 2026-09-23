"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applySourceConflict, filterSources, record, reviewBlock, safeSourceUrl, searchInProgress, type SourceReviewRow } from "../lib/source-review";
import "./sources.css";

const label = (value: unknown) => value == null ? "Not recorded" : typeof value === "object" ? JSON.stringify(value) : String(value).replaceAll("_", " ");
const message = (payload: unknown) => {
  const error = record(record(payload).error);
  const known: Record<string, string> = {
    IN_PROGRESS: "Searching. Try again in a few minutes.",
    SOURCE_CONFIRMED: "This source was already confirmed. Refresh the list.",
    SOURCE_CHANGED: "Someone reviewed this source first. The latest source is being displayed; your decision was not submitted again.",
    SOURCE_NOT_FOUND: "This source no longer exists. Refreshing the list.",
    NOT_IN_QUEUE: "This source is no longer in the queue. Refresh the list.",
    EDITION_NOT_FOUND: "The edition no longer exists. Refresh before reviewing.",
  };
  return known[String(error.code)] || (typeof error.message === "string" ? error.message : "The request could not be completed. Refresh before retrying.");
};

function SourceLink({ url, children }: { url: unknown; children?: React.ReactNode }) {
  const safe = safeSourceUrl(url);
  return safe ? <a href={safe} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{children || safe}</a> : <span>Link unavailable or unsafe</span>;
}

function Evidence({ row }: { row: SourceReviewRow }) {
  const e = row.evidence;
  const ai = record(e.ai);
  const tokens = record(e.raceTokens);
  const rules = Object.entries(record(e.rule));
  return <>
    <div className="sources-signals">
      <div><small>Page type</small><strong>{label(e.pageType)}</strong></div>
      <div><small>Distinct finish times</small><strong>{label(e.timeCount)}</strong></div>
      <div><small>Race-name coverage</small><strong>{typeof tokens.ratio === "number" ? `${Math.round(tokens.ratio * 100)}%` : "Not recorded"}</strong></div>
    </div>
    <h3>Evidence, not a guarantee</h3>
    <dl className="sources-facts">
      {Object.entries({ "City found": e.cityFound, "Year found": e.yearFound, "Host class": e.hostClass,
        "AI page type": ai.pageType, "AI race match": ai.raceMatches, "AI year match": ai.yearMatches,
        "Page owner": ai.pageOwner, "Event name on page": ai.eventNameOnPage, "Event date on page": ai.eventDateOnPage,
        "Adapter mapping possible": e.mappingPossible, "Provider": row.providerKey, "Provider status": row.providerStatus,
      }).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{label(value)}</dd></div>)}
    </dl>
    {ai.reason != null && <p>{label(ai.reason)}</p>}
    <h3>Auto-confirm checks</h3>
    {rules.length ? <ul className="sources-checks">{rules.map(([key, value]) => <li key={key} data-state={typeof value === "boolean" ? String(value) : "unknown"}><b>{label(key)}</b><span>{typeof value === "boolean" ? value ? "Passed" : "Not passed" : label(value)}</span></li>)}</ul> : <p>No automatic checklist was recorded for this source.</p>}
    <details><summary>Other pages it looked at ({row.candidates.length})</summary>
      {row.candidates.map((value, index) => { const c = record(value); return <article className="sources-history" key={index}><SourceLink url={c.url} /><p>{label(c.pageType)} / Score: {label(c.score)} / Times: {label(c.timeCount)}</p></article>; })}
      {!row.candidates.length && <p>No alternate pages recorded.</p>}
    </details>
    <details><summary>Search history ({row.runs.length})</summary>
      {row.runs.map((value, index) => { const run = record(value); return <article className="sources-history" key={index}><b>{label(run.at)} / {label(run.status)}</b><p>{label(run.host)} / Duration: {label(run.ms)} ms</p><pre>{JSON.stringify(run.cost ?? {}, null, 2)}</pre></article>; })}
      {!row.runs.length && <p>No search history recorded.</p>}
    </details>
    <details><summary>Previously rejected pages ({row.rejectedUrls.length})</summary>{row.rejectedUrls.map((url, index) => <p key={index}><SourceLink url={url} /></p>)}</details>
    <details><summary>Full recorded evidence</summary><pre>{JSON.stringify(e, null, 2)}</pre></details>
  </>;
}

type ReviewIntent = { row: SourceReviewRow; action: "CONFIRMED" | "REJECTED" };
export default function SourcesView({ query }: { query: string }) {
  const [rows, setRows] = useState<SourceReviewRow[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fetchedAt, setFetchedAt] = useState("");
  const [confidence, setConfidence] = useState("");
  const [host, setHost] = useState("");
  const [edition, setEdition] = useState("");
  const [selected, setSelected] = useState("");
  const [page, setPage] = useState(0);
  const [intent, setIntent] = useState<ReviewIntent | null>(null);
  const [note, setNote] = useState("");
  const [replacement, setReplacement] = useState("");
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const mutationLock = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const abort = new AbortController(); controller.current = abort;
    const timer = setTimeout(() => abort.abort(), 25000);
    try {
      const response = await fetch("/api/ops/sources", { cache: "no-store", signal: abort.signal });
      const payload = await response.json();
      if (!response.ok || payload.ok !== true || !Array.isArray(payload.sources)) throw new Error(message(payload));
      if (controller.current !== abort) return;
      setRows(payload.sources); setEnabled(payload.reviewEnabled === true); setFetchedAt(payload.fetchedAt); setError("");
    } catch (e) {
      if (!abort.signal.aborted || controller.current === abort) setError(e instanceof Error && e.name !== "AbortError" ? e.message : "Source refresh timed out. The displayed data may be stale.");
    } finally { clearTimeout(timer); if (controller.current === abort) { busy.current = false; setLoading(false); } }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => { if (!document.hidden && !mutationLock.current) void refresh(); }, 30000);
    return () => { clearInterval(timer); const c = controller.current; controller.current = null; busy.current = false; c?.abort(); };
  }, [refresh]);
  const visible = useMemo(() => filterSources(rows, { query, confidence, host, edition }), [rows, query, confidence, host, edition]);
  const pages = Math.max(1, Math.ceil(visible.length / 25));
  const currentPage = Math.min(page, pages - 1);
  const displayed = visible.slice(currentPage * 25, currentPage * 25 + 25);
  const active = displayed.find((row) => row.id === selected) || displayed[0];
  useEffect(() => { setPage(0); }, [query, confidence, host, edition]);
  useEffect(() => {
    if (intent && !dialog.current?.open) { dialog.current?.showModal(); dialog.current?.querySelector("textarea")?.focus(); }
    if (!intent && dialog.current?.open) dialog.current.close();
  }, [intent]);
  const openReview = useCallback((row: SourceReviewRow, action: ReviewIntent["action"]) => {
    if (!enabled || error || reviewBlock(row, action)) return;
    setNote(""); setReplacement(""); setChecked(false); setIntent({ row, action }); setNotice("");
  }, [enabled, error]);
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || intent || saving || !active) return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, button, a, [contenteditable=true]")) return;
      const key = event.key.toLowerCase();
      if (key === "c" || key === "r") { event.preventDefault(); openReview(active, key === "c" ? "CONFIRMED" : "REJECTED"); }
      if (key === "j" || key === "k") {
        event.preventDefault();
        const next = visible.indexOf(active) + (key === "j" ? 1 : -1);
        if (visible[next]) { setPage(Math.floor(next / 25)); setSelected(visible[next].id); }
      }
    };
    window.addEventListener("keydown", handle); return () => window.removeEventListener("keydown", handle);
  }, [active, visible, intent, saving, openReview]);
  const stale = !!intent && rows.find((r) => r.id === intent.row.id)?.version !== intent.row.version;
  const submit = async () => {
    if (!intent || mutationLock.current || stale || !checked || !note.trim() || !enabled || error) return;
    mutationLock.current = true; setSaving(true);
    try {
      const response = await fetch(`/api/ops/sources/${encodeURIComponent(intent.row.id)}/review`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: intent.row.version, reviewStatus: intent.action, expectedReviewStatus: intent.row.reviewStatus, note, ...(replacement.trim() ? { url: replacement.trim() } : {}) }),
        signal: AbortSignal.timeout(120000),
      });
      const payload = await response.json();
      if (response.status === 409 && record(payload.error).code === "SOURCE_CHANGED") {
        setRows((previous) => applySourceConflict(previous, intent.row.id, payload));
        setNotice(message(payload)); setError("The source changed. Refreshing before another decision."); setIntent(null);
        return;
      }
      if (!response.ok || payload.ok !== true || record(payload.source).id !== intent.row.id || record(payload.source).reviewStatus !== intent.action || !record(payload.audit).id) throw new Error(message(payload));
      const next = visible[visible.findIndex((r) => r.id === intent.row.id) + 1];
      setRows((previous) => previous.filter((row) => row.id !== intent.row.id)); setSelected(next?.id || "");
      setNotice(`Source ${intent.action.toLowerCase()}. ${typeof payload.entriesReady === "number" ? `${payload.entriesReady} entries ready. ` : ""}${typeof payload.entriesReverted === "number" && payload.entriesReverted > 0 ? `${payload.entriesReverted} entries reverted. ` : ""}Audit saved by the main app.`);
      setIntent(null);
    } catch (e) { setNotice(e instanceof Error ? e.message : "Review failed. Inspect the latest source before retrying."); }
    finally { mutationLock.current = false; setSaving(false); await refresh(); }
  };

  return <section className="sources-view" aria-label="Sources awaiting review">
    <div className="sources-toolbar"><div><h2>{loading ? "Loading sources..." : `${visible.length} of ${rows.length} sources awaiting review`}</h2><p>Proposed pages only. Sorted by known waiting-runner count, highest first.</p></div><button onClick={() => void refresh()} disabled={saving}>Refresh sources</button></div>
    <p className="sources-meta">{fetchedAt ? `Last refreshed ${fetchedAt.replace("T", " ").slice(0, 19)} UTC. ` : ""}Refreshes every 30 seconds while visible. Links and evidence are administrator-only.</p>
    {!enabled && <div className="sources-banner">Review actions are disabled in this dashboard's configuration or MAIN_APP_URL is missing. Browsing is read-only.</div>}
    <div className="sources-banner">For sources without an edition, runner counts are unknown until the main app supplies its cluster data. Page-derived titles are explicitly labelled, never treated as confirmed race names.</div>
    {error && <p className="sources-error" role="alert">{error} Review actions are disabled until refresh succeeds.</p>}
    {notice && <p className="sources-banner" role="status">{notice}</p>}
    <div className="sources-filters">
      <label>Confidence<select value={confidence} onChange={(e) => setConfidence(e.target.value)}><option value="">All confidence levels</option>{Array.from(new Set(rows.map((r) => r.confidence || "UNKNOWN"))).sort().map((v) => <option key={v}>{v}</option>)}</select></label>
      <label>Host<select value={host} onChange={(e) => setHost(e.target.value)}><option value="">All hosts</option>{Array.from(new Set(rows.map((r) => r.host || "UNKNOWN"))).sort().map((v) => <option key={v}>{v}</option>)}</select></label>
      <label>Edition<select value={edition} onChange={(e) => setEdition(e.target.value)}><option value="">All editions</option><option value="present">Edition assigned</option><option value="missing">No edition assigned</option></select></label>
      <button onClick={() => { setConfidence(""); setHost(""); setEdition(""); }}>Reset source filters</button>
    </div>
    <div className="sources-layout"><div>
      <div className="sources-list">{displayed.map((row) => <button key={row.id} className={`sources-card ${active?.id === row.id ? "is-selected" : ""}`} onClick={() => setSelected(row.id)} aria-pressed={active?.id === row.id}>
        <small>{row.year ?? "Year unknown"} / {row.confidence || "Confidence unknown"}</small><strong>{row.raceTitle}</strong>
        {row.titleOrigin !== "catalog" && <small>Title: {row.titleOrigin}</small>}
        {row.titleOrigin === "unavailable" && Array.isArray(row.evidence.queries) && row.evidence.queries.length > 0 && <span>Recorded search: {label(row.evidence.queries[0])}</span>}
        <span>{row.host || "Host not recorded"}</span><span>{label(row.evidence.pageType)} / {label(row.evidence.timeCount)} finish times</span>
        <b>{row.waitingRunners == null ? "Waiting runners unknown" : `${row.waitingRunners} runners waiting (${row.waitingEntries} entries)`}</b>
        <small>{row.raceEditionId ? "Edition assigned" : "Needs edition"}{searchInProgress(row) ? " / Searching" : ""}</small>
        {row.evidence.confirmHeldBack != null && <small>Held: {label(row.evidence.confirmHeldBack)}</small>}
      </button>)}</div>
      {!loading && !visible.length && <p>No proposed pages match these filters.</p>}
      <nav className="sources-pagination" aria-label="Source pages"><button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button><span>Page {currentPage + 1} of {pages}</span><button disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Next</button></nav>
    </div>
    {active && <article className="sources-detail" key={active.id}>
      <small className="sources-meta">{active.origin === "USER_LINK" ? "PERSONAL RESULT LINK / ADMIN ONLY" : "SOURCE EVIDENCE / ADMIN ONLY"}</small>
      <h2>{active.raceTitle} / {active.year ?? "Year unknown"}</h2><p><SourceLink url={active.url}>Open source in a new tab</SourceLink></p>
      <div className="sources-banner">{active.evidence.confirmHeldBack ? `Confirmation held: ${label(active.evidence.confirmHeldBack)}` : "No hold reason recorded. Inspect the page before deciding."}</div>
      <Evidence row={active} />
      <div className="sources-actions"><button className="sources-primary" disabled={!enabled || !!error || !!reviewBlock(active, "CONFIRMED")} onClick={() => openReview(active, "CONFIRMED")}>Confirm source</button><button disabled={!enabled || !!error || !!reviewBlock(active, "REJECTED")} onClick={() => openReview(active, "REJECTED")}>Reject source</button></div>
      {reviewBlock(active, "CONFIRMED") && <p>{reviewBlock(active, "CONFIRMED")}</p>}
      <p className="sources-meta">Keyboard: J/K select, C/R open confirm/reject. Each decision requires a note and explicit submission. Success selects the next source.</p>
    </article>}
    </div>
    <dialog ref={dialog} className="sources-dialog" onCancel={(e) => { if (saving) e.preventDefault(); else setIntent(null); }}>
      {intent && <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <h2>{intent.action === "CONFIRMED" ? "Confirm" : "Reject"} this source?</h2><p>{intent.row.raceTitle} / {intent.row.year}</p><p><SourceLink url={intent.row.url} /></p>
        <p>{intent.action === "CONFIRMED" ? "The main app will record the review and make eligible entries source-ready. This does not verify runner results." : "The main app will retain the rejected page and schedule another search."}</p>
        {stale && <p role="alert" className="sources-error">This proposal changed. Close this dialog and inspect the latest version.</p>}
        <label>Review note<textarea autoFocus required maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} disabled={saving} /></label>
        {intent.action === "CONFIRMED" && <label>Replacement URL (optional)<input type="url" value={replacement} onChange={(e) => setReplacement(e.target.value)} disabled={saving} /></label>}
        <label className="sources-check"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} disabled={saving} />I inspected the source and its race/year evidence.</label>
        {notice && <p role="alert">{notice}</p>}
        <div className="sources-actions"><button type="button" disabled={saving} onClick={() => setIntent(null)}>Cancel</button><button className="sources-primary" disabled={saving || stale || !checked || !note.trim() || !!error || (!!replacement.trim() && !safeSourceUrl(replacement.trim()))}>{saving ? "Saving review..." : "Submit review"}</button></div>
      </form>}
    </dialog>
  </section>;
}
