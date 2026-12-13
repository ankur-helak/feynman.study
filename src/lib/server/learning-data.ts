import type { Identity } from "./auth";
import { AppError } from "./http";
import { validId } from "./persistence";
import { courseRequestSchema, courseSchema, lessonSchema, scheduleErrors } from "../schemas";
import { firstLesson, lessonKey, selectionSchema, type LessonProgress, type ProgressUpdate, type SavedCourse, type Selection } from "../learning";

type Row = { generation_id: string; session_id: string; payload: Record<string, unknown>; created_at: string };
type ProgressRow = { course_id: string; week_index: number; lesson_index: number; notes: string; completed_at: string | null };

function checked(error: unknown) {
  if (error) throw new AppError(503, "Learning data is temporarily unavailable. Please try again.");
}

function mapSelection(row: { week_index: number; lesson_index: number }): Selection {
  return { weekIndex: row.week_index, lessonIndex: row.lesson_index };
}

async function courseRecord({ db, userId }: Identity, id: string) {
  if (!validId(id)) throw new AppError(404, "Course not found.");
  const { data, error } = await db.from("learning_artifacts").select("generation_id,session_id,payload,created_at")
    .eq("user_id", userId).eq("kind", "course").eq("generation_id", id).maybeSingle<Row>();
  checked(error);
  if (!data) throw new AppError(404, "Course not found.");
  return data;
}

export async function getCourse(identity: Identity, id: string) {
  const row = await courseRecord(identity, id);
  const course = courseSchema.safeParse(row.payload.course);
  if (!course.success) throw new AppError(404, "Course not found.");
  let learner = courseRequestSchema.safeParse(row.payload.learner);

  // Foundation courses stored the schedule and confirmed profile with the session.
  if (!learner.success) {
    const { data, error } = await identity.db.from("learning_sessions")
      .select("initial_input,confirmed_profile").eq("user_id", identity.userId).eq("id", row.session_id).maybeSingle();
    checked(error);
    learner = courseRequestSchema.safeParse({ ...data?.initial_input, profile: data?.confirmed_profile });
  }
  if (!learner.success || scheduleErrors(course.data, learner.data.pace).length) {
    throw new AppError(409, "This course no longer has a matching learning profile and schedule.");
  }
  const { data, error } = await identity.db.from("generation_runs").select("run_id")
    .eq("user_id", identity.userId).eq("id", id).single();
  checked(error);
  if (!data) throw new AppError(404, "Course not found.");
  return { id, sessionId: row.session_id, runId: data.run_id as string, course: course.data, learner: learner.data, createdAt: row.created_at };
}

export async function listCourses({ db, userId }: Identity) {
  const { data, error } = await db.from("learning_artifacts").select("generation_id,payload")
    .eq("user_id", userId).eq("kind", "course").order("created_at", { ascending: false }).order("id", { ascending: false });
  checked(error);
  const courses = (data ?? []).flatMap((row) => {
    const course = courseSchema.safeParse(row.payload?.course);
    return course.success ? [{
      id: row.generation_id as string,
      title: course.data.title,
      total: course.data.weeks.reduce((sum, week) => sum + week.lessons.length, 0),
    }] : [];
  });
  if (!courses.length) return [];
  const { data: counts, error: progressError } = await db.from("learning_course_completion")
    .select("course_id,completed").eq("user_id", userId);
  checked(progressError);
  const byCourse = new Map((counts ?? []).map((entry) => [entry.course_id, entry.completed as number]));
  return courses.map((course) => ({ ...course, completed: Math.min(course.total, byCourse.get(course.id) ?? 0) }));
}

export async function getSavedLesson(identity: Identity, course: Awaited<ReturnType<typeof getCourse>>, position: Selection) {
  const { data, error } = await identity.db.from("learning_artifacts").select("payload")
    .eq("user_id", identity.userId).eq("session_id", course.sessionId).eq("kind", "lesson")
    .eq("payload->>courseId", course.id).eq("payload->position->>weekIndex", position.weekIndex)
    .eq("payload->position->>lessonIndex", position.lessonIndex).order("created_at").order("id").limit(1).maybeSingle();
  checked(error);
  return lessonSchema.safeParse(data?.payload?.lesson).data;
}

async function courseLessons(identity: Identity, course: Awaited<ReturnType<typeof getCourse>>) {
  const { db, userId } = identity;
  const columns = "payload";
  const { data, error } = await db.from("learning_artifacts").select(columns)
    .eq("user_id", userId).eq("session_id", course.sessionId).eq("kind", "lesson").eq("payload->>courseId", course.id)
    .order("created_at").order("id");
  checked(error);
  const lessons: SavedCourse["lessons"] = {};
  for (const row of data ?? []) {
    const position = selectionSchema.safeParse(row.payload?.position);
    const lesson = lessonSchema.safeParse(row.payload?.lesson);
    if (position.success && lesson.success && course.course.weeks[position.data.weekIndex]?.lessons[position.data.lessonIndex]) {
      // Retain the first valid generation for this slot so saved quiz answers match it.
      const key = lessonKey(position.data);
      lessons[key] ??= lesson.data;
    }
  }
  return lessons;
}

export async function restoreCourse(identity: Identity, id: string): Promise<SavedCourse> {
  const course = await getCourse(identity, id);
  const { db, userId } = identity;
  const [lessons, cursor, entries, attempts] = await Promise.all([
    courseLessons(identity, course),
    db.from("learning_course_positions").select("week_index,lesson_index").eq("user_id", userId).eq("course_id", id).maybeSingle(),
    db.from("learning_lesson_progress").select("course_id,week_index,lesson_index,notes,completed_at").eq("user_id", userId).eq("course_id", id).returns<ProgressRow[]>(),
    db.from("learning_latest_quiz_attempts").select("id,week_index,lesson_index,answers").eq("user_id", userId).eq("course_id", id),
  ]);
  checked(cursor.error); checked(entries.error); checked(attempts.error);
  const progress: SavedCourse["progress"] = {};
  for (const row of entries.data ?? []) {
    progress[lessonKey(mapSelection(row))] = { notes: row.notes, completed: !!row.completed_at, attempt: null };
  }
  for (const row of attempts.data ?? []) {
    const key = lessonKey(mapSelection(row));
    const item = progress[key] ??= { notes: "", completed: false, attempt: null };
    item.attempt ??= { id: row.id, answers: row.answers };
  }
  const position = cursor.data ? mapSelection(cursor.data) : firstLesson;
  const lastOpened = course.course.weeks[position.weekIndex]?.lessons[position.lessonIndex] ? position : firstLesson;
  return { id, sessionId: course.sessionId, runId: course.runId, course: course.course, learner: course.learner, lastOpened, lessons, progress };
}

export async function updateProgress(identity: Identity, id: string, update: ProgressUpdate) {
  const course = await getCourse(identity, id);
  const { db, userId } = identity;
  const { weekIndex, lessonIndex } = update;
  if (!course.course.weeks[weekIndex]?.lessons[lessonIndex]) throw new AppError(400, "Select a lesson from this course.");
  const row = { user_id: userId, session_id: course.sessionId, course_id: id, week_index: weekIndex, lesson_index: lessonIndex };
  if (update.kind === "open") {
    const { error } = await db.from("learning_course_positions").upsert(row, { onConflict: "user_id,course_id" });
    checked(error);
    return;
  }
  const lesson = await getSavedLesson(identity, course, update);
  if (!lesson) throw new AppError(409, "Open the lesson before saving progress.");
  if (update.kind === "quiz") {
    if (update.answers.length !== lesson.knowledgeCheck.length) throw new AppError(400, "Answer every quiz question.");
    const { error } = await db.from("learning_quiz_attempts").upsert({
      ...row, id: update.attemptId, answers: update.answers,
    }, { onConflict: "user_id,course_id,id", ignoreDuplicates: true });
    checked(error);
    return;
  }
  const conflict = { onConflict: "user_id,course_id,week_index,lesson_index" };
  if (update.kind === "notes") {
    const { error } = await db.from("learning_lesson_progress").upsert({ ...row, notes: update.notes }, conflict);
    checked(error);
    return;
  }
  const attempt = await db.from("learning_quiz_attempts").select("id").eq("user_id", userId).eq("course_id", id)
    .eq("week_index", weekIndex).eq("lesson_index", lessonIndex).limit(1).maybeSingle();
  checked(attempt.error);
  if (!attempt.data) throw new AppError(409, "Check your quiz answers before completing this lesson.");
  const { error } = await db.from("learning_lesson_progress").upsert({ ...row, completed_at: new Date().toISOString() }, conflict);
  checked(error);
}
