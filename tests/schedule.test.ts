import assert from "node:assert/strict";
import { test } from "node:test";
import { courseRequestSchema, lessonSchema, scheduleErrors } from "../src/lib/schemas";
import { course, learner, lesson } from "./fixtures";

test("both learning dimensions are required and bounded", () => {
  for (const pace of [
    { hoursPerWeek: 0, weeks: 8 }, { hoursPerWeek: 5, weeks: 0 },
    { hoursPerWeek: 5, weeks: 2.5 }, { hoursPerWeek: 5, weeks: 53 },
    { hoursPerWeek: 31, weeks: 8 }, { hoursPerWeek: 0.75, weeks: 8 },
    { hoursPerWeek: 5 },
  ]) assert.equal(courseRequestSchema.safeParse({ ...learner, pace }).success, false);
  assert.equal(courseRequestSchema.safeParse({ ...learner, pace: { hoursPerWeek: 0.5, weeks: 52 } }).success, true);
});

test("a course must fit every week, not just the aggregate budget", () => {
  assert.deepEqual(scheduleErrors(course, learner.pace), []);
  const overloaded = structuredClone(course);
  overloaded.weeks[0].lessons[0].durationMinutes = 90;
  overloaded.weeks[1].lessons[0].durationMinutes = 30;
  assert.match(scheduleErrors(overloaded, learner.pace).join(" "), /Week 1 exceeds/);
});

test("a course cannot change the chosen week count or numbering", () => {
  const changed = structuredClone(course);
  changed.weeks.pop(); changed.weeks[0].week = 2;
  const errors = scheduleErrors(changed, learner.pace).join(" ");
  assert.match(errors, /exactly 2 weeks/);
  assert.match(errors, /numbered 1/);
});

test("recommended longer schedules cannot shorten the requested plan", () => {
  const changed = structuredClone(course);
  changed.feasibility.suggestedTotalWeeks = 1;
  assert.match(scheduleErrors(changed, learner.pace).join(" "), /must not shorten/);
});

test("quiz answers must point to an existing option", () => {
  const changed = structuredClone(lesson);
  changed.knowledgeCheck[0].correctOption = 4;
  assert.equal(lessonSchema.safeParse(changed).success, false);
});
