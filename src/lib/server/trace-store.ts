import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import type { ResumeArtifact, TraceSession, TraceStep } from "../tracing";

type TraceGlobal = typeof globalThis & { nextstepTraceStores?: Map<string, DatabaseSync> };
const traceGlobal = globalThis as TraceGlobal;
const stores = traceGlobal.nextstepTraceStores ??= new Map();

export function dataDirectory() { return resolve(process.env.TRACE_DATA_DIR || join(process.cwd(), ".data")); }

// Open lazily: importing a route during a build must not create a database.
// Reuse connections across Next development reloads; SQLite assigns the event
// sequence and serializes concurrent writes from overlapping requests.
function database() {
  const directory = dataDirectory();
  if (stores.has(directory)) return stores.get(directory)!;
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const filename = join(directory, "traces.sqlite");
  const db = new DatabaseSync(filename, { timeout: 5000 });
  chmodSync(filename, 0o600);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, initial_input_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS artifacts (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), filename TEXT NOT NULL,
      bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS trace_steps (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
      session_id TEXT NOT NULL REFERENCES sessions(id), run_id TEXT NOT NULL,
      parent_id TEXT REFERENCES trace_steps(id), kind TEXT NOT NULL, name TEXT NOT NULL,
      status TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT, duration_ms REAL,
      document_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS steps_by_session ON trace_steps(session_id, sequence);
    CREATE INDEX IF NOT EXISTS steps_by_run ON trace_steps(run_id, sequence);
  `);
  stores.set(directory, db);
  return db;
}

export function closeTraceStores() {
  for (const db of stores.values()) db.close();
  stores.clear();
}

// Requests/responses are intentionally retained, but authentication secrets and
// inline PDF bytes must never be copied into trace JSON. The PDF is a separate
// private artifact. Also redact configured keys if a provider echoes one in text.
export function sanitizeTrace(value: unknown): unknown {
  const keys = [process.env.GEMINI_API_KEY, process.env.YOUTUBE_API_KEY, process.env.OPENAI_API_KEY, process.env.OPEN_AI_KEY].filter((key): key is string => !!key?.trim()).map((key) => key.trim());
  function visit(item: unknown): unknown {
    if (typeof item === "string") {
      let text = item;
      for (const key of keys) text = text.split(key).join("[REDACTED]");
      return text;
    }
    if (Array.isArray(item)) return item.map(visit);
    if (item && typeof item === "object") return Object.fromEntries(Object.entries(item).map(([key, entry]) => {
      if (/^(authorization|api[_-]?key|open_?ai[_-]?key|gemini[_-]?api[_-]?key|x-goog-api-key|cookie|set-cookie|access_token|refresh_token)$/i.test(key)) return [key, "[REDACTED]"];
      if ((key === "inlineData" || key === "inline_data") && entry && typeof entry === "object" && "data" in entry) {
        return [key, visit({ ...entry, data: "[PDF bytes stored in the session's resume artifact]" })];
      }
      if (key === "file_data") return [key, "[PDF bytes stored in the session's resume artifact]"];
      return [key, visit(entry)];
    }));
    return item ?? null;
  }
  return visit(value);
}
function encode(value: unknown) { return JSON.stringify(sanitizeTrace(value)); }
function rawTracing() { return process.env.ENABLE_DEBUG_TRACING === "true"; }
export function validId(id: string) { return z.uuid().safeParse(id).success; }

export function createSession(initialInput: unknown): TraceSession {
  const now = new Date().toISOString();
  const session = { id: randomUUID(), createdAt: now, updatedAt: now, initialInput: rawTracing() ? sanitizeTrace(initialInput) : null };
  database().prepare("INSERT INTO sessions VALUES (?, ?, ?, ?)").run(session.id, now, now, encode(session.initialInput));
  return session;
}

export function getSession(id: string): TraceSession | null {
  if (!validId(id)) return null;
  const row = database().prepare("SELECT * FROM sessions WHERE id = ?").get(id);
  return row ? { id: String(row.id), createdAt: String(row.created_at), updatedAt: String(row.updated_at), initialInput: JSON.parse(String(row.initial_input_json)) } : null;
}

export function listSessions(query = ""): TraceSession[] {
  // Bound parameters and a literal substring search avoid SQL injection and
  // accidental LIKE wildcards when searching for a pasted session ID.
  const rows = database().prepare("SELECT * FROM sessions WHERE instr(lower(id), lower(?)) > 0 ORDER BY updated_at DESC LIMIT 100").all(query.slice(0, 100));
  return rows.map((row: Record<string, unknown>) => ({ id: String(row.id), createdAt: String(row.created_at), updatedAt: String(row.updated_at), initialInput: JSON.parse(String(row.initial_input_json)) }));
}

function touch(sessionId: string) { database().prepare("UPDATE sessions SET updated_at = ? WHERE id = ?").run(new Date().toISOString(), sessionId); }

export type TraceContext = { sessionId: string; runId: string; stepId: string };

export function startStep(context: Omit<TraceContext, "stepId">, options: {
  name: string; kind: TraceStep["kind"]; input?: unknown; parentId?: string;
  attempt?: number; provider?: TraceStep["provider"]; model?: string; metadata?: Record<string, unknown>;
}): TraceStep {
  const step: TraceStep = {
    sequence: 0, id: randomUUID(), sessionId: context.sessionId, runId: context.runId,
    parentId: options.parentId ?? null, name: options.name, kind: options.kind,
    attempt: options.attempt ?? null, status: "started", startedAt: new Date().toISOString(), endedAt: null, durationMs: null,
    provider: options.provider ?? null, requestedModel: options.model ?? null, model: options.model ?? null,
    providerRequestId: null, providerResponseId: null,
    input: rawTracing() ? options.input ?? null : null, output: null, error: null, metadata: options.metadata ?? {}, usage: null, cost: null,
  };
  const result = database().prepare("INSERT INTO trace_steps(id,session_id,run_id,parent_id,kind,name,status,started_at,document_json) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(step.id, step.sessionId, step.runId, step.parentId, step.kind, step.name, step.status, step.startedAt, encode(step));
  step.sequence = Number(result.lastInsertRowid);
  touch(step.sessionId);
  return step;
}

export function finishStep(step: TraceStep, patch: Partial<Pick<TraceStep,
  "status" | "output" | "error" | "metadata" | "usage" | "cost" | "providerRequestId" | "providerResponseId" | "model"
>>, durationMs: number) {
  const completed = { ...step, ...patch, ...(!rawTracing() ? { input: null, output: null, error: null } : {}), endedAt: new Date().toISOString(), durationMs };
  database().prepare("UPDATE trace_steps SET status=?,ended_at=?,duration_ms=?,document_json=? WHERE id=?")
    .run(completed.status, completed.endedAt, durationMs, encode(completed), step.id);
  touch(step.sessionId);
}

export function recordEvent(context: TraceContext, name: string, input: unknown, status: TraceStep["status"] = "completed") {
  const step = startStep(context, { name, kind: "event", input, parentId: context.stepId });
  finishStep(step, { status }, 0);
}

export function sessionSteps(sessionId: string): TraceStep[] {
  if (!validId(sessionId)) return [];
  return database().prepare("SELECT sequence, document_json FROM trace_steps WHERE session_id=? ORDER BY sequence").all(sessionId)
    .map((row: Record<string, unknown>) => ({ ...JSON.parse(String(row.document_json)), sequence: Number(row.sequence) }));
}

export function saveResume(sessionId: string, bytes: Uint8Array, originalName: string): ResumeArtifact {
  const artifact: ResumeArtifact = {
    id: randomUUID(), sessionId, filename: originalName.replace(/[\x00-\x1f\x7f/\\]/g, "_").slice(0, 180) || "resume.pdf",
    bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex"), createdAt: new Date().toISOString(),
  };
  const directory = join(dataDirectory(), "resumes");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  // Storage paths use our UUID, never the user-supplied filename.
  writeFileSync(join(directory, `${artifact.id}.pdf`), bytes, { mode: 0o600, flag: "wx" });
  database().prepare("INSERT INTO artifacts VALUES (?,?,?,?,?,?)").run(artifact.id, sessionId, artifact.filename, artifact.bytes, artifact.sha256, artifact.createdAt);
  return artifact;
}

export function sessionArtifacts(sessionId: string): ResumeArtifact[] {
  if (!validId(sessionId)) return [];
  return database().prepare("SELECT * FROM artifacts WHERE session_id=? ORDER BY created_at").all(sessionId).map((row: Record<string, unknown>) => ({
    id: String(row.id), sessionId: String(row.session_id), filename: String(row.filename), bytes: Number(row.bytes), sha256: String(row.sha256), createdAt: String(row.created_at),
  }));
}

export function readResume(sessionId: string, artifactId: string) {
  const artifact = sessionArtifacts(sessionId).find((entry) => entry.id === artifactId);
  if (!artifact || !validId(artifactId)) return null;
  return { artifact, bytes: readFileSync(join(dataDirectory(), "resumes", `${artifact.id}.pdf`)) };
}
