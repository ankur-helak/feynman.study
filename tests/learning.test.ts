import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { POST } from "../src/app/api/learning/[id]/progress/route";
import { authentication } from "../src/lib/server/auth";
import { AppError } from "../src/lib/server/http";
import { listCourses, restoreCourse } from "../src/lib/server/learning-data";
import { course, learner, lesson } from "./fixtures";

const courseId = "11111111-1111-4111-8111-111111111111";
const sessionId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const attemptId = "44444444-4444-4444-8444-444444444444";
const position = { weekIndex: 1, lessonIndex: 0 };
const rowPosition = { week_index: 1, lesson_index: 0 };

afterEach(() => mock.restoreAll());

function setup(owner = true) {
  const writes: { table: string; values: Record<string, unknown>; conflict: string | null; preference: string | null }[] = [];
  const db = createClient("https://learning-test.invalid", "test-publishable-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1)!;
        const headers = new Headers(init?.headers);
        const filters = url.searchParams;
        if (init?.method === "POST") {
          writes.push({ table, values: JSON.parse(String(init.body)), conflict: filters.get("on_conflict"), preference: headers.get("prefer") });
          return new Response(null, { status: 201 });
        }
        assert.equal(filters.get("user_id"), `eq.${userId}`);
        if (table === "learning_artifacts" && filters.get("kind") === "eq.course") {
          return Response.json(owner ? [{ generation_id: courseId, session_id: sessionId, payload: { course, learner } }] : []);
        }
        if (table === "learning_artifacts") {
          assert.equal(filters.get("payload->>courseId"), `eq.${courseId}`);
          return Response.json([{ payload: { position, lesson } }]);
        }
        if (table === "generation_runs") return Response.json({ run_id: courseId });
        if (table === "learning_course_completion") return Response.json([{ course_id: courseId, completed: 1 }]);
        if (table === "learning_course_positions") return Response.json([rowPosition]);
        if (table === "learning_lesson_progress") return Response.json([{ ...rowPosition, notes: "My saved exercise", completed_at: "2026-12-13T00:00:00Z" }]);
        if (table === "learning_latest_quiz_attempts") return Response.json([{ ...rowPosition, id: attemptId, answers: [0, 1] }]);
        if (table === "learning_quiz_attempts") return Response.json(writes.some((write) => write.table === table) ? [{ id: attemptId }] : []);
        throw new Error(`Unexpected query for ${table}`);
      },
    },
  });
  return { identity: { userId, db }, writes };
}

function progress(body: unknown, expectedOrigin = "https://feynman.study") {
  return POST(new Request(`https://feynman.study/api/learning/${courseId}/progress`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: expectedOrigin },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ id: courseId }) });
}

test("dashboard and resume load saved content, cursor, notes, quiz and completion", async () => {
  const { identity } = setup();
  assert.deepEqual(await listCourses(identity), [{ id: courseId, title: course.title, total: 2, completed: 1 }]);
  const result = await restoreCourse(identity, courseId);
  assert.deepEqual(result.course, course);
  assert.deepEqual(result.learner, learner);
  assert.deepEqual(result.lastOpened, position);
  assert.deepEqual(result.lessons["1-0"], lesson);
  assert.deepEqual(result.progress["1-0"], {
    notes: "My saved exercise", completed: true, attempt: { id: attemptId, answers: [0, 1] },
  });
});

test("progress distinguishes cursor, notes, quiz and completion writes", async () => {
  const { identity, writes } = setup();
  mock.method(authentication, "requireUser", async () => identity);
  const mutate = (update: object) => progress({ ...position, ...update });
  assert.equal((await mutate({ kind: "open" })).status, 200);
  assert.equal((await mutate({ kind: "complete" })).status, 409);
  assert.equal((await mutate({ kind: "notes", notes: "My saved exercise", user_id: "forged" })).status, 200);
  assert.equal((await mutate({ kind: "quiz", attemptId, answers: [0, 1, 2] })).status, 400);
  assert.equal((await mutate({ kind: "quiz", attemptId, answers: [0, 1] })).status, 200);
  assert.equal((await mutate({ kind: "complete" })).status, 200);
  assert.deepEqual(writes.map(({ table }) => table), [
    "learning_course_positions", "learning_lesson_progress", "learning_quiz_attempts", "learning_lesson_progress",
  ]);
  const [cursor, notes, quiz, completion] = writes;
  assert.equal(cursor.conflict, "user_id,course_id");
  assert.equal(notes.values.user_id, userId);
  assert.equal(notes.values.notes, "My saved exercise");
  assert.ok(!("completed_at" in notes.values));
  assert.equal(quiz.values.id, attemptId);
  assert.equal(quiz.conflict, "user_id,course_id,id");
  assert.match(quiz.preference ?? "", /resolution=ignore-duplicates/);
  assert.equal(typeof completion.values.completed_at, "string");
  assert.ok(!("notes" in completion.values));
});

test("progress denies expired sessions, cross-origin writes and missing owned courses", async () => {
  const { identity, writes } = setup(false);
  const expired = mock.method(authentication, "requireUser", async () => { throw new AppError(401, "Please sign in to continue."); });
  const change = { ...position, kind: "notes", notes: "Private" };
  assert.equal((await progress(change, "https://unrelated.invalid")).status, 403);
  assert.equal(expired.mock.callCount(), 0);
  const rejected = await progress(change);
  assert.equal(rejected.status, 401);
  assert.equal(rejected.headers.get("cache-control"), "no-store");
  expired.mock.restore();
  mock.method(authentication, "requireUser", async () => identity);
  assert.equal((await progress(change)).status, 404);
  assert.equal(writes.length, 0);
});
