import { lessonRequestSchema, lessonSchema, scheduleErrors } from "@/lib/schemas";
import { AppError, errorResponse, jsonResponse, readJson } from "@/lib/server/http";
import { generateStructured } from "@/lib/server/gemini";
import { lessonPrompt } from "@/lib/server/prompts";
import { tracedRequest } from "@/lib/server/trace-request";
import { recordEvent } from "@/lib/server/persistence";
import { authentication } from "@/lib/server/auth";
import { getCourse, getSavedLesson } from "@/lib/server/learning-data";
import { signedInLearning } from "@/lib/server/learning-mode";

export const runtime = "nodejs";
export const maxDuration = 240;

export async function POST(request: Request) {
  const context: { saved?: { identity: Awaited<ReturnType<typeof authentication.requireUser>>;
    course: Awaited<ReturnType<typeof getCourse>>; position: { weekIndex: number; lessonIndex: number } } } = {};
  const response = await tracedRequest(request, "lesson", async (trace) => {
    const data = await readJson(request, lessonRequestSchema);
    const position = { weekIndex: data.weekIndex, lessonIndex: data.lessonIndex };
    const { weekIndex, lessonIndex } = position;
    const courseId = request.headers.get("x-course-id");
    let { course, profile, targetRole, pace } = data;
    let courseRunId = request.headers.get("x-course-run-id");
    if (signedInLearning()) {
      if (!courseId) throw new AppError(400, "Open the saved course before generating a lesson.");
      const identity = await authentication.requireUser();
      const saved = await getCourse(identity, courseId);
      if (saved.sessionId !== trace.sessionId) throw new AppError(404, "Course not found.");
      course = saved.course;
      ({ profile, targetRole, pace } = saved.learner);
      courseRunId = saved.runId;
      context.saved = { identity, course: saved, position };
    }

    const learner = { profile, targetRole, pace };
    const week = course.weeks[weekIndex];
    const selectedLesson = week?.lessons[lessonIndex];
    if (!selectedLesson || scheduleErrors(course, learner.pace).length) {
      throw new AppError(400, "Please select a lesson from your generated course.");
    }
    await recordEvent(trace, "lesson_selected", { ...learner, weekIndex, lessonIndex, course, courseRunId });
    const restore = context.saved;
    const existing = restore && await getSavedLesson(restore.identity, restore.course, position);
    const lesson = existing ?? await generateStructured({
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
      metadata: { weekIndex, lessonIndex, courseRunId },
    });
    return jsonResponse(restore ? { lesson, courseId, position } : { lesson });
  });
  const saved = context.saved;
  if (!response.ok || !saved) return response;
  try {
    const lesson = await getSavedLesson(saved.identity, saved.course, saved.position);
    if (!lesson) throw new AppError(503, "The lesson could not be reloaded. Please open it again.");
    return Response.json({ lesson }, { headers: response.headers });
  } catch (error) { return errorResponse(error); }
}
