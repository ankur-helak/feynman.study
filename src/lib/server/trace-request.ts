import { randomUUID } from "node:crypto";
import { AppError, errorResponse, guardRequest } from "./http";
import { createSession, finishStep, getSession, startStep, validId, type TraceContext } from "@/lib/server/persistence";
import { authentication } from "./auth";

// Each HTTP operation gets a run ID. Corrective calls remain separate child
// steps so retries never overwrite the response that caused the correction.
export async function tracedRequest(request: Request, operation: string, handler: (context: TraceContext) => Promise<Response>) {
  let root: Awaited<ReturnType<typeof startStep>> | null = null;
  const started = performance.now();
  try {
    if (process.env.NODE_ENV === "production" || process.env.PERSISTENCE_BACKEND === "supabase") await authentication.requireUser();
    const suppliedId = request.headers.get("x-session-id");
    if (suppliedId && (!validId(suppliedId) || !await getSession(suppliedId))) throw new AppError(400, "This learning session does not exist. Start a new resume upload.");
    // A known session can record a rejected origin/rate-limit check too. Requests
    // without a session are guarded first so rejected traffic cannot create data.
    if (!suppliedId) guardRequest(request, operation);
    const sessionId = suppliedId || (await createSession({ source: "direct_api_request" })).id;
    const runId = randomUUID();
    root = await startStep({ sessionId, runId }, { name: operation, kind: "request", input: {
      path: new URL(request.url).pathname, origin: request.headers.get("origin"), serverOrigin: new URL(request.url).origin,
    } });
    if (suppliedId) guardRequest(request, operation);
    const response = await handler({ sessionId, runId, stepId: root.id });
    const body = await response.clone().json().catch(() => null);
    await finishStep(root, { status: response.ok ? "completed" : "error", output: body }, performance.now() - started);
    response.headers.set("X-Session-Id", sessionId);
    response.headers.set("X-Run-Id", runId);
    response.headers.set("X-Artifact-Id", root.id);
    return response;
  } catch (error) {
    if (root) try { await finishStep(root, { status: "error", error: {
      name: error instanceof Error ? error.name : "unknown", message: error instanceof Error ? error.message : "Unknown error",
      status: error instanceof AppError ? error.status : 500,
    } }, performance.now() - started); } catch { console.error("Could not persist failed request status"); }
    const response = errorResponse(error);
    if (root) { response.headers.set("X-Session-Id", root.sessionId); response.headers.set("X-Run-Id", root.runId); }
    return response;
  }
}
