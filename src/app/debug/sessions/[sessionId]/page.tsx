import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { requireLocalDebug } from "@/lib/server/debug-access";
import { getSession, sessionArtifacts, sessionSteps } from "@/lib/server/persistence";
import { formatDuration, formatUsd, summarizeSteps, type TraceStep } from "@/lib/tracing";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function JsonDetail({ label, value, open = false }: { label: string; value: unknown; open?: boolean }) {
  return <details className="trace-json" open={open}><summary>{label}<span>JSON</span></summary><pre>{JSON.stringify(value, null, 2) ?? "No data recorded."}</pre></details>;
}

function StepView({ step, allSteps }: { step: TraceStep; allSteps: TraceStep[] }) {
  const runSummary = summarizeSteps(allSteps.filter((entry) => entry.runId === step.runId));
  return <article className={`trace-step ${step.kind}`}>
    <div className="trace-step-title"><div><span className="eyebrow">#{step.sequence} · {step.kind}{step.attempt ? ` · attempt ${step.attempt}` : ""}</span><h3>{step.name.replaceAll("_", " ")}</h3></div><span className={`trace-status ${step.status}`}>{step.status === "started" ? "Unfinished / in progress" : step.status}</span></div>
    <p className="trace-timestamp">{step.startedAt} · {formatDuration(step.durationMs)}<br /><span>Run: {step.runId}</span></p>
    {step.kind === "request" && <p className="trace-run-summary">{runSummary.calls} model calls · {runSummary.totalTokens.toLocaleString()} recorded tokens · {formatUsd(runSummary.knownCostUsd)} known estimated cost{runSummary.unknownCostCalls > 0 ? ` + ${runSummary.unknownCostCalls} unpriced calls` : ""}. Includes all attempts in this operation.</p>}
    {step.kind === "generation" && <>
      <p className="trace-model"><strong>{step.provider}</strong> / {step.model}{step.metadata.modelReportedByProvider === false && <small>Requested model; provider did not report the actual model.</small>}{step.requestedModel !== step.model && <small>Requested: {step.requestedModel}</small>}</p>
      <dl className="trace-metrics">
        <div><dt>Input tokens</dt><dd>{step.usage?.inputTokens?.toLocaleString() ?? "Unknown"}</dd></div>
        <div><dt>Cached input</dt><dd>{step.usage?.cachedInputTokens?.toLocaleString() ?? "Unknown"}</dd></div>
        <div><dt>Cache writes</dt><dd>{step.usage?.cacheWriteTokens?.toLocaleString() ?? "Unknown"}</dd></div>
        <div><dt>Output tokens</dt><dd>{step.usage?.outputTokens?.toLocaleString() ?? "Unknown"}</dd></div>
        <div><dt>Reasoning (within output)</dt><dd>{step.usage?.reasoningTokens?.toLocaleString() ?? "Unknown"}</dd></div>
        <div><dt>Total tokens</dt><dd>{step.usage?.totalTokens?.toLocaleString() ?? "Unknown"}</dd></div>
        <div><dt>Estimated model cost</dt><dd>{formatUsd(step.cost?.usd ?? null)}</dd></div>
        <div><dt>Model call time</dt><dd>{formatDuration(step.durationMs)}</dd></div>
      </dl>
      {step.cost?.reason && <p className="trace-unknown">{step.cost.reason}</p>}
      <JsonDetail label="Usage, cost calculation, and saved rates" value={{ usage: step.usage, cost: step.cost }} />
    </>}
    <JsonDetail label={step.kind === "generation" ? "Exact model request (PDF bytes referenced separately)" : "Inputs / event data"} value={step.input} />
    {step.output != null && <JsonDetail label={step.kind === "generation" ? "Raw provider response" : "Final application response"} value={step.output} />}
    {step.error != null && <JsonDetail label="Error" value={step.error} open />}
    <JsonDetail label="Correlation and metadata" value={{ stepId: step.id, parentId: step.parentId, providerRequestId: step.providerRequestId, providerResponseId: step.providerResponseId, ...step.metadata }} />
  </article>;
}

export default async function SessionPage({ params }: { params: Promise<{ sessionId: string }> }) {
  try { requireLocalDebug(await headers()); } catch { notFound(); }
  const { sessionId } = await params;
  const session = await getSession(sessionId);
  if (!session) notFound();
  const steps = await sessionSteps(sessionId);
  const artifacts = await sessionArtifacts(sessionId);
  const totals = summarizeSteps(steps);
  const models = [...new Set(steps.filter((step) => step.kind === "generation").map((step) => `${step.provider} / ${step.model}`))];
  return <main className="trace-page">
    <div className="trace-topline"><Link href="/debug/sessions">← All sessions</Link><a href={`/api/debug/sessions/${sessionId}?download=1`}>Export full trace JSON ↓</a></div>
    <span className="eyebrow">Local development trace</span><h1>Session detail</h1><code className="trace-session-id">{session.id}</code>
    <p className="trace-description">Started {session.createdAt} · Last activity {session.updatedAt}<br />All timestamps are UTC. Reload to see new events.</p>
    <dl className="trace-summary">
      <div><dt>Model calls</dt><dd>{totals.calls}</dd></div><div><dt>Recorded tokens</dt><dd>{totals.totalTokens.toLocaleString()}</dd></div>
      <div><dt>Known estimated cost</dt><dd>{formatUsd(totals.knownCostUsd)}</dd></div><div><dt>Active request time</dt><dd>{formatDuration(totals.requestDurationMs)}</dd></div>
    </dl>
    <p className="trace-footnote">{models.join(" · ") || "No model calls yet."}<br />Model call time: {formatDuration(totals.modelDurationMs)}. Active request time includes processing and model calls, excludes time spent reviewing the form, and counts each request once.</p>
    {(totals.unknownCostCalls > 0 || totals.unknownUsageCalls > 0) && <p className="trace-unknown">{totals.unknownCostCalls} calls have unknown cost; {totals.unknownUsageCalls} have missing input/output usage. Totals above include known amounts only and may be incomplete.</p>}
    <JsonDetail label="Original user submission" value={session.initialInput} open />
    <section className="trace-artifacts"><h2>Saved PDF resumes</h2>{artifacts.length ? artifacts.map((artifact) => <div key={artifact.id}><a href={`/api/debug/sessions/${sessionId}/resumes/${artifact.id}`}>{artifact.filename} ↓</a><span>{(artifact.bytes / 1000).toFixed(1)} KB · {artifact.createdAt}</span><code>SHA-256: {artifact.sha256}</code></div>) : <p>No PDF was saved in this session.</p>}</section>
    <h2 className="trace-timeline-heading">Operation timeline</h2>
    {!steps.length && <p className="trace-description">Waiting for the first application request.</p>}
    {steps.map((step) => <StepView key={step.id} step={step} allSteps={steps} />)}
    <p className="trace-footnote">Costs are estimates using provider-reported usage and the saved rate snapshot, including cache writes and corrective attempts. They exclude taxes, account credits, and hosting. An interrupted call may be charged even if no usage response was received.</p>
  </main>;
}
