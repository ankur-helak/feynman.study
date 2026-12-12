import { z } from "zod";

// These shared schemas are the contract between the UI, our routes, and Gemini.
// Keep model output structured so components never need to parse AI-written prose.
const shortText = z.string().trim().min(1).max(500);
const paragraph = z.string().trim().min(1).max(3000);

export const paceSchema = z.object({
  hoursPerWeek: z.number().min(0.5).max(30).multipleOf(0.5),
  weeks: z.number().int().min(1).max(52),
});

export const profileSchema = z.object({
  currentRole: z.string().trim().min(2).max(150),
  industry: z.string().trim().min(2).max(150),
  summary: z.string().trim().max(2000),
  skills: z.array(z.string().trim().min(1).max(120)).min(1).max(35),
});

export const extractionSchema = z.object({
  isResume: z.boolean(),
  explanation: paragraph,
  currentRole: z.string().max(150),
  industry: z.string().max(150),
  summary: z.string().max(2000),
  skills: z.array(z.string().max(120)).max(35),
  evidence: z.array(z.object({
    skill: shortText,
    excerpt: shortText,
    basis: z.enum(["explicit", "inferred"]),
  })).max(35),
  uncertainties: z.array(shortText).max(10),
});

export const courseRequestSchema = z.object({
  profile: profileSchema,
  targetRole: z.string().trim().min(3).max(300),
  pace: paceSchema,
});

export const lessonPlanSchema = z.object({
  title: shortText,
  objective: shortText,
  // Includes reading, the exercise, and the knowledge check.
  durationMinutes: z.number().int().min(5).max(1800),
});

export const courseSchema = z.object({
  title: shortText,
  overview: paragraph,
  strengths: z.array(shortText).min(1).max(8),
  learningPriorities: z.array(z.object({ skill: shortText, reason: shortText })).min(1).max(12),
  feasibility: z.object({
    assessment: z.enum(["fits_schedule", "focused_foundation"]),
    explanation: paragraph,
    suggestedTotalWeeks: z.number().int().min(1).max(104),
  }),
  weeks: z.array(z.object({
    week: z.number().int().min(1).max(52),
    title: shortText,
    objective: shortText,
    lessons: z.array(lessonPlanSchema).min(1).max(3),
    deliverable: shortText,
  })).min(1).max(52),
  capstone: z.object({
    title: shortText,
    brief: paragraph,
    successCriteria: z.array(shortText).min(2).max(6),
  }),
  uncoveredSkills: z.array(shortText).max(12),
});

export const lessonSchema = z.object({
  title: shortText,
  introduction: paragraph,
  sections: z.array(z.object({ heading: shortText, body: paragraph })).min(2).max(6),
  industryExample: z.object({ title: shortText, scenario: paragraph, walkthrough: paragraph }),
  exercise: z.object({
    title: shortText,
    instructions: z.array(shortText).min(2).max(8),
    expectedOutcome: paragraph,
  }),
  knowledgeCheck: z.array(z.object({
    question: shortText,
    options: z.array(shortText).length(4),
    correctOption: z.number().int().min(0).max(3),
    explanation: paragraph,
  })).min(2).max(4),
  takeaways: z.array(shortText).min(2).max(6),
});

export const lessonRequestSchema = courseRequestSchema.extend({
  course: courseSchema,
  weekIndex: z.number().int().min(0).max(51),
  lessonIndex: z.number().int().min(0).max(2),
});

export type Profile = z.infer<typeof profileSchema>;
export type Extraction = z.infer<typeof extractionSchema>;
export type CourseRequest = z.infer<typeof courseRequestSchema>;
export type Course = z.infer<typeof courseSchema>;
export type Lesson = z.infer<typeof lessonSchema>;
export type Pace = z.infer<typeof paceSchema>;

export function weeklyMinutes(week: Course["weeks"][number]) {
  return week.lessons.reduce((sum, lesson) => sum + lesson.durationMinutes, 0);
}

// A JSON schema cannot enforce relationships between user input and model output.
// Check these invariants in application code before returning a course to the UI.
export function scheduleErrors(course: Course, pace: Pace): string[] {
  const errors: string[] = [];
  if (course.weeks.length !== pace.weeks) errors.push(`Provide exactly ${pace.weeks} weeks.`);
  course.weeks.forEach((week, index) => {
    if (week.week !== index + 1) errors.push(`Week at position ${index + 1} must be numbered ${index + 1}.`);
    if (weeklyMinutes(week) > pace.hoursPerWeek * 60) {
      errors.push(`Week ${index + 1} exceeds the ${pace.hoursPerWeek * 60} minute weekly budget.`);
    }
  });
  if (course.feasibility.suggestedTotalWeeks < pace.weeks) {
    errors.push("Suggested total weeks must not shorten the user's chosen schedule.");
  }
  return errors;
}
