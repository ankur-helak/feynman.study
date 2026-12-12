import { closeTraceStores, getSession, listSessions, sessionArtifacts, sessionSteps } from "../src/lib/server/trace-store";
import { formatDuration, formatUsd, summarizeSteps } from "../src/lib/tracing";

// CLI access uses the same private database as the viewer, including in cases
// where the development server is stopped. No external service is required.
const id = process.argv[2];
try {
  if (!id) console.table(listSessions().map(({ id, createdAt, updatedAt }) => ({ id, createdAt, updatedAt })));
  else {
    const session = getSession(id);
    if (!session) { console.error("Session not found."); process.exitCode = 1; }
    else {
      const steps = sessionSteps(id);
      const summary = summarizeSteps(steps);
      if (process.argv.includes("--json")) console.log(JSON.stringify({ schemaVersion: 1, session, summary, artifacts: sessionArtifacts(id), steps }, null, 2));
      else {
        console.log({ sessionId: id, ...summary });
        console.table(steps.map((step) => ({
          sequence: step.sequence, operation: step.name, status: step.status,
          provider: step.provider ?? "—", model: step.model ?? "—", attempt: step.attempt ?? "—",
          inputTokens: step.usage?.inputTokens ?? "—", outputTokens: step.usage?.outputTokens ?? "—",
          estimatedUsd: step.kind === "generation" ? formatUsd(step.cost?.usd ?? null) : "—",
          duration: formatDuration(step.durationMs),
        })));
      }
    }
  }
} finally { closeTraceStores(); }
