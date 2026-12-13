import { courseRequestSchema, courseSchema, scheduleErrors } from "@/lib/schemas";
import { AppError, jsonResponse, readJson } from "@/lib/server/http";
import { generateStructured } from "@/lib/server/gemini";
import { coursePrompt } from "@/lib/server/prompts";
import { tracedRequest } from "@/lib/server/trace-request";
import { recordEvent, sessionSteps } from "@/lib/server/persistence";
import type { Extraction } from "@/lib/schemas";
import { signedInLearning } from "@/lib/server/learning-mode";

export const runtime = "nodejs";
export const maxDuration = 240;

export async function POST(request: Request) {
  return tracedRequest(request, "course", async (trace) => {
    const data = await readJson(request, courseRequestSchema);
    const previous = (await sessionSteps(trace.sessionId)).filter((step) => step.kind === "request" && step.name === "profile" && step.status === "completed").at(-1);
    const extracted = (previous?.output as { profile?: Extraction } | null)?.profile;
    const changes = Object.entries(data.profile).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(extracted?.[key as keyof Extraction]))
      .map(([field, value]) => ({ field, before: extracted?.[field as keyof Extraction] ?? null, after: value }));
    await recordEvent(trace, "profile_confirmed", { ...data, changes, originalExtractedProfile: extracted ?? null });
    let feedback = "";
    // One corrective attempt is allowed for a schedule mismatch. Never return a
    // course that silently exceeds the learner's chosen weeks or weekly hours.
    for (let attempt = 0; attempt < 2; attempt++) {
      const course = await generateStructured({
        name: "career_course",
        schema: courseSchema,
        simplifySchema: true,
        systemInstruction: coursePrompt,
        prompt: JSON.stringify({ ...data, totalHours: data.pace.hoursPerWeek * data.pace.weeks, ...(feedback ? { scheduleCorrection: feedback } : {}) }),
        maxOutputTokens: 24000,
        // Leave room for both attempts within this route's 240-second limit.
        timeoutMs: 110_000,
        signal: request.signal,
        trace,
        attempt: attempt + 1,
      });
      const errors = scheduleErrors(course, data.pace);
      await recordEvent(trace, "schedule_validation", { attempt: attempt + 1, errors, accepted: !errors.length }, errors.length ? "rejected" : "completed");
      if (!errors.length) return jsonResponse(signedInLearning() ? { course, learner: data } : { course });
      feedback = errors.join(" ");
    }
    throw new AppError(502, "The generated course did not fit your schedule. Please try generating it again.");
  });
}
