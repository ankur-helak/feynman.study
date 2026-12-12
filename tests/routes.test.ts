import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { POST as create } from "../src/app/api/sessions/route";
import { POST as analyze } from "../src/app/api/profile/route";
import { POST as plan } from "../src/app/api/course/route";
import { POST as teach } from "../src/app/api/lesson/route";
import { generateStructured } from "../src/lib/server/gemini";
import { extractionSchema } from "../src/lib/schemas";
import { AppError, readBody } from "../src/lib/server/http";
import { course, extraction, learner, lesson, providerResponse } from "./fixtures";
import { closeTraceStores } from "../src/lib/server/trace-store";

const originalKey = process.env.GEMINI_API_KEY;
const originalModel = process.env.GEMINI_MODEL;
const originalTraceDirectory = process.env.TRACE_DATA_DIR;
let traceDirectory: string;
beforeEach(() => {
  process.env.ENABLE_DEBUG_TRACING = "true";
  process.env.ENABLE_LOCAL_RESUME_RETENTION = "true";
  process.env.GEMINI_API_KEY = "test-placeholder-key"; delete process.env.GEMINI_MODEL;
  traceDirectory = mkdtempSync(join(tmpdir(), "nextstep-route-test-")); process.env.TRACE_DATA_DIR = traceDirectory;
  mock.method(console, "info", () => {});
});
afterEach(() => {
  closeTraceStores(); rmSync(traceDirectory, { recursive: true, force: true });
  mock.restoreAll();
  for (const [name, value] of [["GEMINI_API_KEY", originalKey], ["GEMINI_MODEL", originalModel], ["TRACE_DATA_DIR", originalTraceDirectory]]) {
    if (value === undefined) delete process.env[name!]; else process.env[name!] = value;
  }
});

function request(path: string, data: unknown) {
  return new Request(`http://localhost:3000/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" }, body: JSON.stringify(data) });
}
function pdfRequest(body = "%PDF-1.7\nFictional resume test bytes\n%%EOF", consent = true) {
  return new Request("http://localhost:3000/api/profile", { method: "POST", headers: { "Content-Type": "application/pdf", "X-Resume-Consent": String(consent) }, body });
}

test("session creation checks the browser's exact loopback origin even when Next.js uses the bind address", async () => {
  for (const [host, origin, expectedStatus] of [
    ["localhost:3000", "http://localhost:3000", 201],
    ["127.0.0.1:3000", "http://127.0.0.1:3000", 201],
    ["localhost:3000", "http://127.0.0.1:3000", 403],
    ["localhost:3000", "http://localhost:3001", 403],
    ["localhost:3000", "https://localhost:3000", 403],
    ["localhost:3000", "https://other.example", 403],
    ["other.example:3000", "http://other.example:3000", 403],
  ] as const) {
    const request = new Request("http://127.0.0.1:3000/api/sessions", {
      method: "POST",
      headers: { Host: host, Origin: origin, "Content-Type": "application/json", "X-Trace-Consent": "true" },
      body: JSON.stringify({ targetRole: learner.targetRole, pace: learner.pace, resume: null }),
    });
    const response = await create(request);
    assert.equal(response.status, expectedStatus, `${origin} → ${host}`);
  }
});

test("PDF → confirmed profile → course → lesson uses real route contracts", async () => {
  const outputs = [extraction, course, lesson];
  const calls: Array<{ contents: Array<{ parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> }> }> = [];
  const fetchMock = mock.method(globalThis, "fetch", async (url: unknown, init: RequestInit) => {
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
    assert.equal((init.headers as Record<string, string>)["x-goog-api-key"], "test-placeholder-key");
    const payload = JSON.parse(init.body as string);
    assert.equal(payload.generationConfig.responseMimeType, "application/json");
    assert.equal(payload.generationConfig.responseJsonSchema.type, "object");
    assert.ok(payload.systemInstruction.parts[0].text);
    calls.push(payload);
    return providerResponse(outputs.shift());
  });
  const profileResponse = await analyze(pdfRequest());
  assert.equal(profileResponse.status, 200);
  assert.equal(profileResponse.headers.get("cache-control"), "no-store");
  assert.deepEqual((await profileResponse.json()).profile, extraction);
  const courseResponse = await plan(request("course", learner));
  assert.equal(courseResponse.status, 200);
  assert.deepEqual((await courseResponse.json()).course, course);
  const lessonResponse = await teach(request("lesson", { ...learner, course, weekIndex: 0, lessonIndex: 0 }));
  assert.equal(lessonResponse.status, 200);
  const lessonBody = await lessonResponse.json();
  assert.deepEqual(lessonBody.lesson, lesson);
  assert.equal(fetchMock.mock.callCount(), 3);
  const pdf = calls[0].contents[0].parts[1].inlineData;
  assert.equal(pdf?.mimeType, "application/pdf");
  assert.equal(Buffer.from(pdf!.data, "base64").toString(), "%PDF-1.7\nFictional resume test bytes\n%%EOF");
  assert.equal(calls[1].contents[0].parts.length, 1);
  assert.equal(calls[2].contents[0].parts.length, 1);
  const courseInput = calls[1].contents[0].parts[0].text!;
  assert.deepEqual(JSON.parse(courseInput).pace, { hoursPerWeek: 1, weeks: 2 });
  assert.equal(JSON.parse(courseInput).totalHours, 2);
  assert.equal(JSON.stringify(lessonBody).includes("test-placeholder-key"), false);
});

test("PDF checks and consent fail before any provider call", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => { throw new Error("Must not call Gemini"); });
  assert.equal((await analyze(pdfRequest(undefined, false))).status, 400);
  assert.equal((await analyze(pdfRequest("not a PDF"))).status, 400);
  assert.equal((await analyze(pdfRequest("%PDF-1.7\ntruncated"))).status, 400);
  assert.equal((await analyze(pdfRequest("%PDF-1.7\n" + "x".repeat(3_000_000) + "%%EOF"))).status, 413);
  const nonPdf = new Request("http://localhost:3000/api/profile", { method: "POST", headers: { "Content-Type": "text/plain", "X-Resume-Consent": "true" }, body: "resume" });
  assert.equal((await analyze(nonPdf)).status, 415);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("non-resume and unreadable PDFs do not create a profile", async () => {
  mock.method(globalThis, "fetch", async () => providerResponse({ ...extraction, isResume: false }));
  assert.equal((await analyze(pdfRequest())).status, 422);
});

test("an invalid schedule gets one corrective attempt and then returns a valid course", async () => {
  const bad = structuredClone(course); bad.weeks[0].lessons[0].durationMinutes = 61;
  let calls = 0;
  mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    calls++;
    if (calls === 2) assert.match(init.body as string, /scheduleCorrection/);
    return providerResponse(calls === 1 ? bad : course);
  });
  const response = await plan(request("course", learner));
  assert.equal(response.status, 200); assert.equal(calls, 2);
  assert.deepEqual((await response.json()).course, course);
});

test("the Gemini course schema omits costly bounds while local validation still enforces them", async () => {
  const bad = structuredClone(course);
  bad.weeks[0].lessons[0].durationMinutes = 4;
  mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    const { responseJsonSchema } = JSON.parse(init.body as string).generationConfig;
    const weeks = responseJsonSchema.properties.weeks;
    const lessons = weeks.items.properties.lessons;
    const duration = lessons.items.properties.durationMinutes;
    assert.ok(responseJsonSchema.required.includes("weeks"));
    assert.equal(weeks.maxItems, undefined);
    assert.equal(lessons.maxItems, undefined);
    assert.deepEqual(duration, { type: "integer" });
    return providerResponse(bad);
  });
  const response = await plan(request("course", learner));
  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /did not pass validation/);
});

test("Gemini schema complexity errors identify the response format", async () => {
  mock.method(globalThis, "fetch", async () => Response.json({
    error: { message: "The specified schema produces a constraint that has too many states for serving." },
  }, { status: 400 }));
  const response = await plan(request("course", learner));
  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /schema is too complex/);
});

test("a repeatedly invalid course is rejected after two attempts", async () => {
  const bad = structuredClone(course); bad.weeks.pop();
  const fetchMock = mock.method(globalThis, "fetch", async () => providerResponse(bad));
  const response = await plan(request("course", learner));
  assert.equal(response.status, 502); assert.equal(fetchMock.mock.callCount(), 2);
  assert.equal((await response.json()).course, undefined);
});

test("invalid pace, invalid lesson selections, and cross-origin requests are rejected", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => { throw new Error("Must not call Gemini"); });
  assert.equal((await plan(request("course", { ...learner, pace: { weeks: 2, hoursPerWeek: 0 } }))).status, 400);
  assert.equal((await teach(request("lesson", { ...learner, course, weekIndex: 9, lessonIndex: 0 }))).status, 400);
  const foreign = request("course", learner); foreign.headers.set("origin", "https://other.example");
  assert.equal((await plan(foreign)).status, 403);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("GEMINI_MODEL selects the Gemini endpoint model", async () => {
  process.env.GEMINI_MODEL = "gemini-3.5-flash-lite";
  mock.method(globalThis, "fetch", async (url: unknown, init: RequestInit) => {
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
    assert.equal(JSON.parse(init.body as string).generationConfig.thinkingConfig, undefined);
    return providerResponse(extraction, "gemini-3.5-flash-lite");
  });
  assert.equal((await analyze(pdfRequest())).status, 200);
});

test("missing credentials produce a clear server configuration error", async () => {
  delete process.env.GEMINI_API_KEY;
  const response = await analyze(pdfRequest());
  assert.equal(response.status, 503); assert.match((await response.json()).error, /\.env/);
});

test("provider errors are safe, actionable, and do not expose response bodies", async () => {
  const privateMessage = "private provider body with sensitive data";
  for (const status of [400, 401, 403, 404, 429, 500]) {
    mock.method(globalThis, "fetch", async () => new Response(privateMessage, { status }));
    const response = await plan(request("course", learner));
    assert.equal(response.status, status === 429 ? 429 : 502);
    const body = await response.text(); assert.equal(body.includes(privateMessage), false);
    assert.equal(body.includes("test-placeholder-key"), false);
    mock.restoreAll();
  }
});

test("refusals, incomplete output, and invalid structured output are handled", async () => {
  const cases = [
    { promptFeedback: { blockReason: "SAFETY" } },
    { candidates: [{ finishReason: "MAX_TOKENS" }] },
    { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "invalid JSON" }] } }] },
    { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "{}" }] } }] },
  ];
  for (const [index, output] of cases.entries()) {
    mock.method(globalThis, "fetch", async () => Response.json(output));
    await assert.rejects(() => generateStructured({ name: "test", schema: extractionSchema, systemInstruction: "", prompt: "", maxOutputTokens: 1000 }), (error: unknown) => error instanceof AppError && error.status === (index === 0 ? 422 : 502));
    mock.restoreAll();
  }
});

test("network failures receive a useful message", async () => {
  mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  const response = await plan(request("course", learner));
  assert.equal(response.status, 502); assert.match((await response.json()).error, /Could not reach Gemini/);
});

test("stream size is bounded even when Content-Length is absent", async () => {
  const request = new Request("http://localhost/", { method: "POST", body: "123456" });
  await assert.rejects(() => readBody(request, 5), (error: unknown) => error instanceof AppError && error.status === 413);
});
