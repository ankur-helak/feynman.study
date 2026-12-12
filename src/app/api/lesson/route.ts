import { lessonRequestSchema, lessonSchema, scheduleErrors } from "@/lib/schemas";
import { AppError, jsonResponse, readJson } from "@/lib/server/http";
import { generateStructured } from "@/lib/server/gemini";
import { lessonPrompt } from "@/lib/server/prompts";
import { tracedRequest } from "@/lib/server/trace-request";
import { recordEvent } from "@/lib/server/persistence";

export const runtime = "nodejs";
export const maxDuration = 240;

export async function POST(request: Request) {
  return tracedRequest(request, "lesson", async (trace) => {
    const { course, weekIndex, lessonIndex, ...learner } = await readJson(request, lessonRequestSchema);
    const week = course.weeks[weekIndex];
    const selectedLesson = week?.lessons[lessonIndex];
    if (!selectedLesson || scheduleErrors(course, learner.pace).length) {
      throw new AppError(400, "Please select a lesson from your generated course.");
    }
    await recordEvent(trace, "lesson_selected", { ...learner, weekIndex, lessonIndex, course, courseRunId: request.headers.get("x-course-run-id") });
    const lesson = await generateStructured({
      name: "career_lesson",
      schema: lessonSchema,
      systemInstruction: lessonPrompt,
      prompt: JSON.stringify({
        ...learner, courseTitle: course.title, capstone: course.capstone,
        curriculum: course.weeks.map((item) => ({ week: item.week, title: item.title, lessons: item.lessons.map((entry) => entry.title) })),
        week: { week: week.week, title: week.title, objective: week.objective }, selectedLesson,
      }),
      maxOutputTokens: 10000,
      signal: request.signal,
      trace,
      metadata: { weekIndex, lessonIndex, courseRunId: request.headers.get("x-course-run-id") },
    });
    return jsonResponse({ lesson });
  });
}
