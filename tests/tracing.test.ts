import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { POST as create } from "../src/app/api/sessions/route";
import { POST as analyze } from "../src/app/api/profile/route";
import { POST as plan } from "../src/app/api/course/route";
import { POST as teach } from "../src/app/api/lesson/route";
import { GET as exportTrace } from "../src/app/api/debug/sessions/[sessionId]/route";
import { GET as downloadResume } from "../src/app/api/debug/sessions/[sessionId]/resumes/[artifactId]/route";
import { closeTraceStores, createSession, getSession, listSessions, readResume, sanitizeTrace, sessionArtifacts, sessionSteps } from "../src/lib/server/trace-store";
import { summarizeSteps } from "../src/lib/tracing";
import { course, extraction, learner, lesson, providerResponse } from "./fixtures";

const previous = { directory: process.env.TRACE_DATA_DIR, key: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL, nodeEnv: process.env.NODE_ENV };
let directory: string;
beforeEach(() => {
  process.env.ENABLE_DEBUG_TRACING = "true";
  process.env.ENABLE_LOCAL_RESUME_RETENTION = "true";
  directory = mkdtempSync(join(tmpdir(), "nextstep-trace-test-"));
  process.env.TRACE_DATA_DIR = directory; process.env.GEMINI_API_KEY = "trace-test-secret"; delete process.env.GEMINI_MODEL;
  Reflect.set(process.env, "NODE_ENV", "development");
  mock.method(console, "info", () => {});
});
afterEach(() => {
  closeTraceStores(); rmSync(directory, { recursive: true, force: true }); mock.restoreAll();
  for (const [key, value] of [["TRACE_DATA_DIR", previous.directory], ["GEMINI_API_KEY", previous.key], ["GEMINI_MODEL", previous.model], ["NODE_ENV", previous.nodeEnv]]) {
    if (value === undefined) delete process.env[key!]; else Reflect.set(process.env, key!, value);
  }
});
function jsonRequest(path: string, body: unknown, sessionId?: string) {
  return new Request(`http://localhost:3000/api/${path}`, { method: "POST", headers: {
    "Content-Type": "application/json", Origin: "http://localhost:3000", "X-Trace-Consent": "true", ...(sessionId ? { "X-Session-Id": sessionId } : {}),
  }, body: JSON.stringify(body) });
}
function localRequest(path: string) { return new Request(`http://localhost:3000${path}`, { headers: { Host: "localhost:3000" } }); }
const pdf = "%PDF-1.7\nA fictional resume for tracing tests only\n%%EOF";
test("raw payloads and PDF retention are independently opt-in", async () => {
  process.env.ENABLE_DEBUG_TRACING = "false";
  process.env.ENABLE_LOCAL_RESUME_RETENTION = "false";
  const session = createSession({ private: "fictional resume details" });
  mock.method(globalThis, "fetch", async () => providerResponse(extraction));
  const response = await analyze(pdfRequest(session.id));
  assert.equal(response.status, 200);
  assert.equal(sessionArtifacts(session.id).length, 0);
  assert.equal(getSession(session.id)?.initialInput, null);
  const steps = sessionSteps(session.id);
  assert.ok(steps.length > 0);
  assert.ok(steps.every((step) => step.input === null && step.output === null && step.error === null));
  assert.ok(steps.some((step) => step.kind === "generation" && step.usage?.totalTokens));
  assert.equal((await exportTrace(localRequest("/api/debug/sessions/"+session.id), { params: Promise.resolve({sessionId:session.id}) })).status,404);
});
function pdfRequest(sessionId: string) {
  return new Request("http://localhost:3000/api/profile", { method: "POST", headers: {
    "Content-Type": "application/pdf", "X-Resume-Consent": "true", "X-Session-Id": sessionId,
    "X-Resume-Filename": encodeURIComponent("Résumé test.pdf"),
  }, body: pdf });
}

test("one session preserves PDF, user inputs, profile edits, final course and lessons across restarts", async () => {
  const initialInput = { targetRole: learner.targetRole, pace: learner.pace, resume: { filename: "Résumé test.pdf", bytes: Buffer.byteLength(pdf) } };
  const creation = await create(jsonRequest("sessions", initialInput));
  assert.equal(creation.status, 201);
  const { sessionId } = await creation.json();
  const outputs = [extraction, course, lesson];
  mock.method(globalThis, "fetch", async () => providerResponse(outputs.shift()));
  const profileResponse = await analyze(pdfRequest(sessionId));
  assert.equal(profileResponse.status, 200); assert.equal(profileResponse.headers.get("x-session-id"), sessionId);
  const updatedLearner = { ...learner, profile: { ...learner.profile, industry: "Fashion retail" } };
  const courseResponse = await plan(jsonRequest("course", updatedLearner, sessionId));
  assert.equal(courseResponse.status, 200);
  const lessonRequest = jsonRequest("lesson", { ...updatedLearner, course, weekIndex: 0, lessonIndex: 0 }, sessionId);
  lessonRequest.headers.set("x-course-run-id", courseResponse.headers.get("x-run-id")!);
  const lessonResponse = await teach(lessonRequest);
  assert.equal(lessonResponse.status, 200);
  const steps = sessionSteps(sessionId);
  const generations = steps.filter((step) => step.kind === "generation");
  assert.equal(generations.length, 3);
  assert.ok(generations.every((step) => step.provider === "google" && step.model === "gemini-3.8-flash" && step.metadata.modelReportedByProvider));
  assert.ok(generations.every((step) => step.durationMs !== null && step.durationMs >= 0));
  assert.ok(generations.every((step) => step.usage?.reasoningTokens === 40));
  assert.ok(generations.every((step) => step.cost?.status === "estimated" && step.cost.pricing?.checkedAt === "2026-12-12"));
  assert.equal(new Set(generations.map((step) => step.runId)).size, 3);
  assert.equal(steps.find((step) => step.name === "profile_confirmed")?.input && JSON.stringify(steps.find((step) => step.name === "profile_confirmed")?.input).includes('"before":"Retail","after":"Fashion retail"'), true);
  assert.deepEqual(steps.find((step) => step.kind === "request" && step.name === "course")?.output, { course });
  const totals = summarizeSteps(steps);
  assert.equal(totals.totalTokens, 900); assert.equal(totals.inputTokens, 300); assert.equal(totals.outputTokens, 600);
  assert.ok(Math.abs(totals.knownCostUsd - 3 * generations[0].cost!.usd!) < 1e-10);
  assert.equal(totals.unknownCostCalls, 0);
  const [artifact] = sessionArtifacts(sessionId);
  assert.equal(artifact.filename, "Résumé test.pdf");
  assert.equal(readResume(sessionId, artifact.id)?.bytes.toString(), pdf);
  assert.equal(readdirSync(join(directory, "resumes")).length, 1);
  assert.equal(JSON.stringify(steps).includes(Buffer.from(pdf).toString("base64")), false);
  assert.equal(JSON.stringify(steps).includes("trace-test-secret"), false);
  closeTraceStores();
  assert.deepEqual(getSession(sessionId)?.initialInput, initialInput);
  assert.equal(sessionSteps(sessionId).length, steps.length);
  assert.equal(listSessions(sessionId.slice(0, 8))[0]?.id, sessionId);
  assert.equal(listSessions("%' OR 1=1 --").length, 0);
});

test("corrective attempts both contribute usage and cost without replacing their outputs", async () => {
  const { id } = createSession(learner);
  const bad = structuredClone(course); bad.weeks[0].lessons[0].durationMinutes = 61;
  let calls = 0;
  mock.method(globalThis, "fetch", async () => providerResponse(calls++ ? course : bad));
  assert.equal((await plan(jsonRequest("course", learner, id))).status, 200);
  const steps = sessionSteps(id);
  const generations = steps.filter((step) => step.kind === "generation");
  assert.deepEqual(generations.map((step) => step.attempt), [1, 2]);
  assert.equal(generations[0].runId, generations[1].runId);
  assert.notDeepEqual(generations[0].output, generations[1].output);
  assert.ok(steps.some((step) => step.name === "schedule_validation" && step.status === "rejected"));
  assert.ok(Math.abs(summarizeSteps(steps).knownCostUsd - generations[0].cost!.usd! - generations[1].cost!.usd!) < 1e-10);
  assert.equal(summarizeSteps(steps).calls, 2);
});

test("one session persists Gemini model prices and counts calls with unknown pricing", async () => {
  const { id } = createSession(learner);
  const models = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];
  mock.method(globalThis, "fetch", async (url: string) => {
    const model = url.split("/").at(-1)!.split(":")[0];
    return providerResponse(course, model);
  });
  for (const model of models) {
    process.env.GEMINI_MODEL = model;
    assert.equal((await plan(jsonRequest("course", learner, id))).status, 200);
  }
  const calls = sessionSteps(id).filter((step) => step.kind === "generation");
  assert.deepEqual(calls.map((call) => call.model), models);
  assert.equal(calls[0].cost?.pricing?.model, models[0]);
  assert.equal(calls[0].cost?.status, "estimated");
  assert.equal(calls[1].cost?.status, "unknown");
  closeTraceStores();
  const persisted = sessionSteps(id);
  const total = summarizeSteps(persisted);
  assert.equal(total.calls, 2);
  assert.equal(total.totalTokens, 600);
  assert.equal(total.unknownCostCalls, 1);
  assert.equal(total.knownCostUsd, calls[0].cost?.usd);
  assert.deepEqual(persisted.filter((step) => step.kind === "generation").map((call) => call.cost), calls.map((call) => call.cost));
});

test("refusals still retain billable usage, provider IDs, and raw errors", async () => {
  const { id } = createSession(learner);
  const body = await providerResponse(null).json();
  body.candidates = [{ finishReason: "SAFETY" }];
  mock.method(globalThis, "fetch", async () => Response.json(body, { headers: { "x-request-id": "req_test_123" } }));
  assert.equal((await analyze(pdfRequest(id))).status, 422);
  const generation = sessionSteps(id).find((step) => step.kind === "generation")!;
  assert.equal(generation.status, "error"); assert.equal(generation.providerRequestId, "req_test_123");
  assert.equal(generation.providerResponseId, "resp_test"); assert.equal(generation.usage?.totalTokens, 300);
  assert.ok(generation.cost?.usd && generation.cost.usd > 0); assert.deepEqual(generation.output, body);
});

test("failed transport is unknown cost, never a zero-cost call", async () => {
  const { id } = createSession(learner);
  mock.method(globalThis, "fetch", async () => { throw new TypeError("network unavailable"); });
  assert.equal((await plan(jsonRequest("course", learner, id))).status, 502);
  const steps = sessionSteps(id); const generation = steps.find((step) => step.kind === "generation")!;
  assert.equal(generation.cost?.usd, null); assert.equal(generation.usage?.inputTokens, null);
  assert.equal(summarizeSteps(steps).unknownCostCalls, 1);
});

test("known sessions retain origin-check failures without making a Gemini call", async () => {
  const { id } = createSession(learner);
  const request = jsonRequest("course", learner, id); request.headers.set("origin", "https://other.example");
  assert.equal((await plan(request)).status, 403);
  const steps = sessionSteps(id); assert.equal(steps.length, 1); assert.equal(steps[0].status, "error");
  assert.match(JSON.stringify(steps[0].error), /Please make this request/);
});

test("local trace export and resume download enforce session ownership and production restrictions", async () => {
  const { id } = createSession(learner);
  mock.method(globalThis, "fetch", async () => providerResponse(extraction));
  await analyze(pdfRequest(id));
  const [artifact] = sessionArtifacts(id);
  const exportResponse = await exportTrace(localRequest(`/api/debug/sessions/${id}?download=1`), { params: Promise.resolve({ sessionId: id }) });
  assert.equal(exportResponse.status, 200); assert.equal(exportResponse.headers.get("cache-control"), "no-store");
  assert.match(exportResponse.headers.get("content-disposition")!, /attachment/);
  assert.equal((await exportResponse.json()).summary.calls, 1);
  const response = await downloadResume(localRequest("/api/debug/resume"), { params: Promise.resolve({ sessionId: id, artifactId: artifact.id }) });
  assert.equal(response.status, 200); assert.equal(await response.text(), pdf);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  const otherSession = createSession({});
  assert.equal((await downloadResume(localRequest("/api/debug/resume"), { params: Promise.resolve({ sessionId: otherSession.id, artifactId: artifact.id }) })).status, 404);
  const crossSite = localRequest("/api/debug/session"); crossSite.headers.set("sec-fetch-site", "cross-site");
  assert.equal((await exportTrace(crossSite, { params: Promise.resolve({ sessionId: id }) })).status, 403);
  Reflect.set(process.env, "NODE_ENV", "production");
  assert.equal((await exportTrace(localRequest("/api/debug/session"), { params: Promise.resolve({ sessionId: id }) })).status, 404);
  assert.equal((await downloadResume(localRequest("/api/debug/resume"), { params: Promise.resolve({ sessionId: id, artifactId: artifact.id }) })).status, 404);
});

test("secrets are redacted recursively, while PDF bytes use artifact references", () => {
  assert.deepEqual(sanitizeTrace({ Authorization: "Bearer secret", "x-goog-api-key": "other", input: [{ text: "echo trace-test-secret", api_key: "other" }], file_data: "base64" }), {
    Authorization: "[REDACTED]", "x-goog-api-key": "[REDACTED]", input: [{ text: "echo [REDACTED]", api_key: "[REDACTED]" }], file_data: "[PDF bytes stored in the session's resume artifact]",
  });
});

test("invalid session IDs are rejected and do not reach the provider", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => { throw new Error("Must not call"); });
  assert.equal((await analyze(pdfRequest("../../some-file"))).status, 400);
  assert.equal(fetchMock.mock.callCount(), 0);
});
