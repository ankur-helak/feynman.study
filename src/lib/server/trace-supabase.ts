// Production persistence adapter. Never import SQLite or filesystem modules here.
import type { TraceContext } from "@/lib/server/trace-store";
import type { TraceStep, TraceSession } from "../tracing";
import { serverClient } from "../supabase/server";
import { AppError } from "./http";
export type { TraceContext } from "@/lib/server/trace-store";
export function validId(id: string) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id); }
function check(error: unknown) { if (error) throw new AppError(503, "Learning data could not be saved. Check Supabase configuration and migrations."); }
export async function createSession(input: unknown): Promise<TraceSession> {
  const db = await serverClient();
  const { data: auth, error: authError } = await db.auth.getUser();
  if (authError || !auth.user || auth.user.is_anonymous) throw new AppError(401, "Please sign in to continue.");
  const value = input as { targetRole?: string; pace?: unknown };
  const initialInput = { targetRole: value?.targetRole, pace: value?.pace };
  const { data, error } = await db.from("learning_sessions").insert({ user_id: auth.user.id, initial_input: initialInput }).select().single();
  check(error);
  return { id: data.id, createdAt: data.created_at, updatedAt: data.updated_at, initialInput };
}
export async function getSession(id: string): Promise<TraceSession | null> {
  if (!validId(id)) return null;
  const db = await serverClient();
  const { data, error } = await db.from("learning_sessions").select("id,created_at,updated_at,initial_input").eq("id", id).maybeSingle();
  check(error);
  return data ? { id: data.id, createdAt: data.created_at, updatedAt: data.updated_at, initialInput: data.initial_input } : null;
}
export async function startStep(context: Omit<TraceContext,"stepId">, options: {
  name: string; kind: TraceStep["kind"]; input?: unknown; parentId?: string; attempt?: number;
  provider?: TraceStep["provider"]; model?: string; metadata?: Record<string,unknown>;
}): Promise<TraceStep> {
  const step: TraceStep = {
    sequence: 0, id: crypto.randomUUID(), sessionId: context.sessionId, runId: context.runId,
    parentId: options.parentId ?? null, name: options.name, kind: options.kind,
    attempt: options.attempt ?? null, status: "started", startedAt: new Date().toISOString(), endedAt: null, durationMs: null,
    provider: options.provider ?? null, requestedModel: options.model ?? null, model: options.model ?? null,
    providerRequestId: null, providerResponseId: null, input: null, output: null, error: null,
    metadata: {}, usage: null, cost: null,
  };
  const db = await serverClient();
  const { error } = await db.rpc("start_learning_run", { p_id: step.id, p_session: step.sessionId, p_run: step.runId,
    p_parent: step.parentId, p_kind: step.kind, p_operation: step.name, p_model: step.model, p_attempt: step.attempt });
  check(error);
  return step;
}
export async function finishStep(step: TraceStep, patch: Partial<Pick<TraceStep,
  "status"|"output"|"error"|"metadata"|"usage"|"cost"|"providerRequestId"|"providerResponseId"|"model"
>>, durationMs: number) {
  // Explicit allow-list: no provider requests, raw responses, error bodies, PDFs,
  // filenames, credentials, or user inputs in operational metadata.
  const metadata = { model: patch.model ?? step.model, provider: step.provider,
    promptVersion: typeof patch.metadata?.promptVersion === "string" ? patch.metadata.promptVersion : null,
    usage: patch.usage ?? null, estimatedCost: patch.cost ?? null,
    status: patch.status, durationMs, attempt: step.attempt };
  const db = await serverClient();
  const { error } = await db.rpc("finish_learning_run", { p_id: step.id, p_status: patch.status ?? "error", p_metadata: metadata,
    p_payload: step.kind === "request" && patch.status === "completed" ? patch.output ?? null : null });
  check(error);
}
// Local viewer is inaccessible in production; it must never read raw content.
export function sessionSteps(_id: string): TraceStep[] { return []; }
export function listSessions(_query = ""): TraceSession[] { return []; }
export function sessionArtifacts(_id: string) { return []; }
export function readResume(_session: string, _artifact: string) { return null; }
export async function recordEvent(context: TraceContext, name: string, input: unknown, _status?: TraceStep["status"]) {
  if (name !== "profile_confirmed") return;
  const db = await serverClient();
  const { error } = await db.from("learning_sessions").update({ confirmed_profile: (input as { profile: unknown }).profile }).eq("id",context.sessionId);
  check(error);
}
export function saveResume(_session: string, _bytes: Uint8Array, _filename: string): never { throw new Error("Production never retains raw resumes."); }
