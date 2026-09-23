// Local-only UI fixture. No production credentials, databases or API calls.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "..");
const temp = fs.mkdtempSync(path.join(root, ".source-review-preview-"));
const webpack = require("next/dist/compiled/webpack/webpack").webpack;
const loader = path.join(temp, "loader.cjs");
fs.writeFileSync(loader, `const ts=require(${JSON.stringify(require.resolve("typescript"))});module.exports=function(source){return ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText};`);
const cssLoader = path.join(temp, "css.cjs"); fs.writeFileSync(cssLoader, 'module.exports=function(){return ""}');
const entry = path.join(temp, "entry.jsx");
fs.writeFileSync(entry, `import React from 'react';import {createRoot} from 'react-dom/client';import SourcesView from ${JSON.stringify(path.join(root, "components/SourcesView.tsx").replaceAll("\\", "/"))};function Preview(){const [query,setQuery]=React.useState('');return <main style={{padding:24}}><h1>Sources review / SYNTHETIC DATA ONLY</h1><label>Search <input value={query} onChange={e=>setQuery(e.target.value)}/></label><SourcesView query={query}/></main>}createRoot(document.getElementById('root')).render(<Preview/>);`);
await new Promise((resolve, reject) => webpack({ mode: "development", devtool: false, entry, output: { path: temp, filename: "bundle.js" },
  resolve: { extensions: [".tsx", ".ts", ".jsx", ".js"], modules: [path.join(root, "node_modules"), "node_modules"] },
  module: { rules: [{ test: /\.[jt]sx?$/, exclude: /node_modules/, use: loader }, { test: /\.css$/, use: cssLoader }] },
}, (error, stats) => error || stats.hasErrors() ? reject(error || new Error(stats.toString({ all: false, errors: true }))) : resolve()));
let rows = Array.from({ length: 31 }, (_, i) => ({ id: `fixture-${i}`, raceEditionId: i % 4 ? `edition-${i}` : null,
  raceTitle: i % 4 ? `Sample Trail Race ${i}` : "Race awaiting identification", titleOrigin: i % 4 ? "catalog" : "unavailable", year: 2026,
  waitingRunners: i % 4 ? 31 - i : null, waitingEntries: i % 4 ? 35 - i : null,
  status: "FOUND", reviewStatus: "PROPOSED", origin: i === 3 ? "USER_LINK" : "LOCATE", url: "https://example.com/results", host: "example.com",
  confidence: i % 2 ? "STRONG" : "PLAUSIBLE", providerKey: "fixture", providerStatus: "ACTIVE",
  evidence: { pageType: "RESULTS_LIST", timeCount: 420, raceTokens: { ratio: 1 }, cityFound: true, yearFound: true, hostClass: "OFFICIAL",
    queries: [`Sample Trail Race ${i} 2026 results`], ai: { pageType: "RESULTS_LIST", raceMatches: "yes", yearMatches: "yes", pageOwner: "EVENT_OR_TIMER" },
    rule: { aiFull: true, aiRace: true, aiYear: true }, confirmHeldBack: i % 4 ? null : "NO_EDITION" },
  candidates: [{ url: "https://example.com/alternate", score: 98, pageType: "RACE_INFO" }], runs: [{ at: "2026-09-20T08:00:00Z", status: "FOUND", host: "example.com", ms: 1500, cost: { fetches: 2 } }],
  rejectedUrls: [], searchStartedAt: null, updatedAt: "2026-09-20T08:00:00Z", version: "a".repeat(64),
}));
const server = http.createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.url === "/bundle.js") { res.setHeader("Content-Type", "text/javascript"); res.end(fs.readFileSync(path.join(temp, "bundle.js"))); return; }
  if (req.url === "/styles.css") { res.setHeader("Content-Type", "text/css"); res.end(fs.readFileSync(path.join(root, "components/sources.css"))); return; }
  if (req.url === "/api/ops/sources") { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ ok: true, sources: rows, reviewEnabled: true, fetchedAt: new Date().toISOString() })); return; }
  const match = req.url?.match(/^\/api\/ops\/sources\/(fixture-\d+)\/review$/);
  if (match && req.method === "POST") {
    let data = ""; for await (const chunk of req) data += chunk;
    const body = JSON.parse(data); const source = rows.find((row) => row.id === match[1]);
    res.setHeader("Content-Type", "application/json");
    if (!source || body.version !== source.version) { res.statusCode = 409; res.end(JSON.stringify({ ok: false, error: { code: "STALE_SOURCE" } })); return; }
    rows = rows.filter((row) => row !== source);
    res.end(JSON.stringify({ ok: true, source: { id: source.id, reviewStatus: body.reviewStatus }, entriesReady: 2, audit: { id: "synthetic-audit" } })); return;
  }
  if (req.url !== "/") { res.statusCode = 404; res.end("Not found"); return; }
  res.setHeader("Content-Type", "text/html");
  res.end('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sources UI fixture</title><link rel="stylesheet" href="/styles.css"><style>body{font-family:Georgia,serif;background:#f6eee0;margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');
});
server.listen(3051, "127.0.0.1", () => console.log("Synthetic-only UI preview: http://127.0.0.1:3051"));
