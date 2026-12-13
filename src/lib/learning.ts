import { z } from "zod";
import type { Course, CourseRequest, Lesson } from "./schemas";

export const selectionSchema = z.object({
  weekIndex: z.number().int().min(0).max(51),
  lessonIndex: z.number().int().min(0).max(2),
});
export type Selection = z.infer<typeof selectionSchema>;
export const firstLesson: Selection = { weekIndex: 0, lessonIndex: 0 };
export const lessonKey = ({ weekIndex, lessonIndex }: Selection) => `${weekIndex}-${lessonIndex}`;

export const progressSchema = z.discriminatedUnion("kind", [
  selectionSchema.extend({ kind: z.literal("open") }),
  selectionSchema.extend({ kind: z.literal("notes"), notes: z.string().max(12000) }),
  selectionSchema.extend({ kind: z.literal("quiz"), attemptId: z.uuid(), answers: z.array(z.number().int().min(0).max(3)).min(2).max(4) }),
  selectionSchema.extend({ kind: z.literal("complete") }),
]);
export type ProgressUpdate = z.infer<typeof progressSchema>;
export type QuizAttempt = { id: string; answers: number[] };
export type LessonProgress = { notes: string; completed: boolean; attempt: QuizAttempt | null };
export type SavedCourse = {
  id: string;
  sessionId: string;
  runId: string;
  course: Course;
  learner: CourseRequest;
  lastOpened: Selection;
  lessons: Record<string, Lesson>;
  progress: Record<string, LessonProgress>;
};
