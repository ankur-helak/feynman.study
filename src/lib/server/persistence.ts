// Explicit compile-time boundary: Next replaces NODE_ENV when building. The
// production branch has no dependency on the local SQLite/filesystem module.
// Keep an if/else so webpack removes the unselected import from its graph.
async function backend() {
  if (process.env.NODE_ENV === "production") {
    return import("./trace-supabase");
  } else {
    if (process.env.PERSISTENCE_BACKEND === "supabase") return import("./trace-supabase");
    return import("./trace-store");
  }
}
export type { TraceContext } from "./trace-store";
import type * as Local from "./trace-store";
export async function createSession(input: unknown) { return (await backend()).createSession(input); }
export async function getSession(id: string) { return (await backend()).getSession(id); }
export async function listSessions(query = "") { return (await backend()).listSessions(query); }
export async function sessionSteps(id: string) { return (await backend()).sessionSteps(id); }
export async function sessionArtifacts(id: string) { return (await backend()).sessionArtifacts(id); }
export async function readResume(session: string, artifact: string) { return (await backend()).readResume(session,artifact); }
export async function saveResume(...args: Parameters<typeof Local.saveResume>) { return (await backend()).saveResume(...args); }
export async function recordEvent(...args: Parameters<typeof Local.recordEvent>) { return (await backend()).recordEvent(...args); }
export async function startStep(...args: Parameters<typeof Local.startStep>) { return (await backend()).startStep(...args); }
export async function finishStep(...args: Parameters<typeof Local.finishStep>) { return (await backend()).finishStep(...args); }
export function validId(id: string) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id); }
