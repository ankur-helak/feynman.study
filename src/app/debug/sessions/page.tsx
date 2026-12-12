import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { requireLocalDebug } from "@/lib/server/debug-access";
import { listSessions, sessionSteps } from "@/lib/server/persistence";
import { formatDuration, formatUsd, summarizeSteps } from "@/lib/tracing";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function SessionsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  try { requireLocalDebug(await headers()); } catch { notFound(); }
  const { q = "" } = await searchParams;
  const sessions = await listSessions(typeof q === "string" ? q : "");
  return <main className="trace-page">
    <div className="trace-topline"><Link href="/">← Back to Feynman.study</Link><span>Local development · Private data</span></div>
    <span className="eyebrow">Observe the whole learning journey</span><h1>Session traces</h1>
    <p className="trace-description">Inspect submitted inputs, saved resumes, profile corrections, generated courses, and individual model calls. Records survive application restarts.</p>
    <form className="trace-search" method="get"><label htmlFor="session-search">Find a session by ID</label><div><input id="session-search" name="q" defaultValue={q} placeholder="Paste a full session ID or a few characters…" maxLength={100} /><button className="button primary" type="submit">Search</button></div></form>
    {!sessions.length ? <div className="trace-empty"><h2>{q ? "No matching sessions" : "No sessions recorded yet"}</h2><p>{q ? "Check the ID, or clear your search." : "Start a new resume upload in the app. Earlier journeys cannot be reconstructed automatically."}</p></div> : <>
      <p className="field-hint">Showing up to 100 most recently active sessions. Reload this page to see new events.</p>
      <div className="trace-table-scroll"><table className="trace-table"><thead><tr><th>Session ID / Last activity (UTC)</th><th>Model calls</th><th>Recorded tokens</th><th>Known estimated cost</th><th>Active request time</th></tr></thead><tbody>
        {await Promise.all(sessions.map(async (session) => {
          const summary = summarizeSteps(await sessionSteps(session.id));
          return <tr key={session.id}><td><Link href={`/debug/sessions/${session.id}`}><code>{session.id}</code></Link><small>{session.updatedAt}</small></td><td>{summary.calls}</td><td>{summary.totalTokens.toLocaleString()}{summary.unknownUsageCalls > 0 && <small>{summary.unknownUsageCalls} with unknown usage</small>}</td><td>{formatUsd(summary.knownCostUsd)}{summary.unknownCostCalls > 0 && <small>+ {summary.unknownCostCalls} unpriced calls</small>}</td><td>{formatDuration(summary.requestDurationMs)}</td></tr>;
        }))}
      </tbody></table></div>
    </>}
    <p className="trace-footnote">Model costs are estimates in USD using saved pricing snapshots. Missing usage or prices are shown as unknown; they are never treated as free calls.</p>
  </main>;
}
