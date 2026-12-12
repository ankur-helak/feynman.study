import { requireLocalDebug } from "@/lib/server/debug-access";
import { AppError, errorResponse } from "@/lib/server/http";
import { getSession, sessionArtifacts, sessionSteps } from "@/lib/server/persistence";
import { summarizeSteps } from "@/lib/tracing";

export const runtime = "nodejs";
export async function GET(request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    requireLocalDebug(request.headers);
    const { sessionId } = await params;
    const session = await getSession(sessionId);
    if (!session) throw new AppError(404, "Session not found.");
    const steps = await sessionSteps(sessionId);
    const data = { schemaVersion: 1, session, summary: summarizeSteps(steps), artifacts: await sessionArtifacts(sessionId), steps };
    return new Response(JSON.stringify(data, null, 2), { headers: {
      "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
      ...(new URL(request.url).searchParams.has("download") ? { "Content-Disposition": `attachment; filename="trace-${sessionId}.json"` } : {}),
    } });
  } catch (error) { return errorResponse(error); }
}
