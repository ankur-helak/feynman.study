"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Check,
  CheckCircle, CaretDown as ChevronDown, Clock, Copy, FilePdf, Flag, Leaf, Lightning,
  LockKey, Path, UploadSimple, WarningCircle, X,
} from "@phosphor-icons/react";
import {
  courseRequestSchema, courseSchema, extractionSchema, lessonSchema, weeklyMinutes,
  type Course, type CourseRequest, type Extraction, type Lesson, type Profile,
} from "@/lib/schemas";
import LessonView from "./lesson-view";
import { signOut } from "@/app/auth/actions";
import { firstLesson, lessonKey as positionKey, type ProgressUpdate, type SavedCourse, type Selection } from "@/lib/learning";

type Step = "setup" | "review" | "course";
type Busy = "profile" | "course" | "lesson" | null;

function formatMinutes(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours ? `${hours}h${remainder ? ` ${remainder}m` : ""}` : `${remainder} min`;
}

// Keep provider error details on the server. Only display the route's safe message.
async function readResponse(response: Response) {
  let body;
  try { body = await response.json(); }
  catch { throw new Error("The server returned an unreadable response. Please try again."); }
  if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "The request failed. Please try again.");
  return body;
}

export default function CareerApp({ durable = false, initial }: { durable?: boolean; initial?: SavedCourse }) {
  const [step, setStep] = useState<Step>(initial ? "course" : "setup");
  const [file, setFile] = useState<File | null>(null);
  const [targetRole, setTargetRole] = useState(initial?.learner.targetRole ?? "");
  const [hours, setHours] = useState(initial?.learner.pace.hoursPerWeek.toString() ?? "5");
  const [weeks, setWeeks] = useState(initial?.learner.pace.weeks.toString() ?? "8");
  const [consent, setConsent] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [extraction, setExtraction] = useState<Extraction | null>(null);
  const [profile, setProfile] = useState<Profile>(initial?.learner.profile ?? { currentRole: "", industry: "", summary: "", skills: [] });
  const [skillText, setSkillText] = useState(initial?.learner.profile.skills.join(", ") ?? "");
  const [course, setCourse] = useState<Course | null>(initial?.course ?? null);
  const [learner, setLearner] = useState<CourseRequest | null>(initial?.learner ?? null);
  const [selection, setSelection] = useState<Selection>(initial?.lastOpened ?? firstLesson);
  const [lessons, setLessons] = useState<Record<string, Lesson>>(initial?.lessons ?? {});
  const [completed, setCompleted] = useState(() => new Set(Object.keys(initial?.progress ?? {}).filter((key) => initial?.progress[key]?.completed)));
  const [openWeek, setOpenWeek] = useState(initial?.lastOpened.weekIndex ?? 0);
  const [progress, setProgress] = useState(initial?.progress ?? {});
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(initial?.sessionId ?? null);
  const [courseRunId, setCourseRunId] = useState<string | null>(initial?.runId ?? null);
  const sessionRef = useRef<string | null>(initial?.sessionId ?? null);
  const controller = useRef<AbortController | null>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const lessonPanel = useRef<HTMLElement>(null);

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { heading.current?.focus(); }, [step]);

  const totalHours = Number(hours) * Number(weeks);
  const lessonKey = positionKey(selection);
  const activeLesson = lessons[lessonKey];
  const activePlan = course?.weeks[selection.weekIndex]?.lessons[selection.lessonIndex];
  const totalLessons = course?.weeks.reduce((sum, week) => sum + week.lessons.length, 0) ?? 0;

  function chooseFile(nextFile?: File) {
    if (!nextFile) return;
    setError("");
    if (!nextFile.name.toLowerCase().endsWith(".pdf") || (nextFile.type && nextFile.type !== "application/pdf")) {
      setError("Please choose a PDF resume."); return;
    }
    if (!nextFile.size || nextFile.size > 3_000_000) {
      setError("Please choose a non-empty PDF smaller than 3 MB."); return;
    }
    setFile(nextFile);
    sessionRef.current = null;
    setSessionId(null);
    setCourseRunId(null);
    setAnnouncement(`${nextFile.name} selected.`);
  }

  function startRequest(kind: Busy) {
    controller.current?.abort();
    const nextController = new AbortController();
    controller.current = nextController;
    setBusy(kind); setError("");
    return nextController;
  }

  function requestFailed(caught: unknown, signal: AbortSignal) {
    if (signal.aborted) { setAnnouncement("Generation cancelled. You can try again."); return; }
    setError(caught instanceof Error ? caught.message : "Something went wrong. Please try again.");
  }

  async function ensureSession(signal: AbortSignal): Promise<string> {
    if (sessionRef.current) return sessionRef.current;
    const response = await fetch("/api/sessions", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Trace-Consent": "true" },
      body: JSON.stringify({ targetRole, pace: { hoursPerWeek: Number(hours), weeks: Number(weeks) }, resume: file ? { filename: file.name.slice(0, 180), bytes: file.size } : null }), signal,
    });
    const body = await readResponse(response);
    if (typeof body.sessionId !== "string") throw new Error("The server could not create a learning session.");
    sessionRef.current = body.sessionId;
    setSessionId(body.sessionId);
    return body.sessionId;
  }

  async function analyzeResume(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!file) { setError("Please upload your PDF resume first."); return; }
    if (!consent) { setError("Please agree to sending your resume to Google Gemini."); return; }
    const parsed = courseRequestSchema.shape.pace.safeParse({ hoursPerWeek: Number(hours), weeks: Number(weeks) });
    if (!parsed.success || targetRole.trim().length < 3) { setError("Enter a target role and a valid learning schedule."); return; }
    const request = startRequest("profile");
    try {
      const traceSessionId = await ensureSession(request.signal);
      const response = await fetch("/api/profile", {
        method: "POST", headers: { "Content-Type": "application/pdf", "X-Resume-Consent": "true", "X-Session-Id": traceSessionId, "X-Resume-Filename": encodeURIComponent(file.name.slice(0, 180)) },
        body: file, signal: request.signal,
      });
      const body = await readResponse(response);
      const extracted = extractionSchema.parse(body.profile);
      if (request.signal.aborted) return;
      setExtraction(extracted);
      setProfile({ currentRole: extracted.currentRole, industry: extracted.industry, summary: extracted.summary, skills: extracted.skills });
      setSkillText(extracted.skills.join(", "));
      setStep("review");
      setAnnouncement("Resume analyzed. Review and correct your profile before generating your course.");
    } catch (caught) { requestFailed(caught, request.signal); }
    finally { setBusy(null); }
  }

  async function generateCourse(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const candidate = courseRequestSchema.safeParse({
      profile: { ...profile, skills: [...new Set(skillText.split(",").map((skill) => skill.trim()).filter(Boolean))] },
      targetRole, pace: { hoursPerWeek: Number(hours), weeks: Number(weeks) },
    });
    if (!candidate.success) { setError(candidate.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).slice(0, 2).join(" ")); return; }
    const request = startRequest("course");
    try {
      const traceSessionId = await ensureSession(request.signal);
      const response = await fetch("/api/course", { method: "POST", headers: { "Content-Type": "application/json", "X-Session-Id": traceSessionId }, body: JSON.stringify(candidate.data), signal: request.signal });
      const body = await readResponse(response);
      const generated = courseSchema.parse(body.course);
      if (request.signal.aborted) return;
      if (durable) {
        const id = response.headers.get("x-artifact-id");
        if (!id) throw new Error("The course was generated but could not be opened. Check My Courses.");
        window.location.assign(`/learn/${id}`);
        return;
      }
      setCourse(generated); setLearner(candidate.data); setLessons({}); setCompleted(new Set());
      setCourseRunId(response.headers.get("x-run-id"));
      setSelection({ weekIndex: 0, lessonIndex: 0 }); setOpenWeek(0); setStep("course");
      // The raw File is no longer needed. Clear both React state and the input.
      setFile(null);
      if (uploadInput.current) uploadInput.current.value = "";
      setAnnouncement("Your course is ready. Open a lesson to begin.");
    } catch (caught) { requestFailed(caught, request.signal); }
    finally { setBusy(null); }
  }

  async function saveProgress(update: ProgressUpdate) {
    if (!initial) return;
    const response = await fetch(`/api/learning/${initial.id}/progress`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(update),
    });
    await readResponse(response);
    if (update.kind === "open") return;
    const key = positionKey(update);
    setProgress((previous) => {
      const item = previous[key] ?? { notes: "", completed: false, attempt: null };
      switch (update.kind) {
        case "notes": return { ...previous, [key]: { ...item, notes: update.notes } };
        case "quiz": return { ...previous, [key]: { ...item, attempt: { id: update.attemptId, answers: update.answers } } };
        case "complete": return { ...previous, [key]: { ...item, completed: true } };
      }
    });
  }

  async function openLesson(next: Selection) {
    if (busy || !course || !learner) return;
    const key = positionKey(next);
    if (key === lessonKey && activeLesson) return;
    const request = startRequest("lesson");
    try {
      await saveProgress({ ...next, kind: "open" });
      if (request.signal.aborted) return;
      setSelection(next); setOpenWeek(next.weekIndex);
      // Bring the reading area into view on phones.
      if (window.matchMedia("(max-width: 760px)").matches) {
        lessonPanel.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
      }
      if (lessons[key]) return;
      const traceSessionId = await ensureSession(request.signal);
      const response = await fetch("/api/lesson", { method: "POST", headers: { "Content-Type": "application/json", "X-Session-Id": traceSessionId, ...(courseRunId ? { "X-Course-Run-Id": courseRunId } : {}), ...(initial ? { "X-Course-Id": initial.id } : {}) }, body: JSON.stringify({ ...learner, course, ...next }), signal: request.signal });
      const body = await readResponse(response);
      const generated = lessonSchema.parse(body.lesson);
      if (request.signal.aborted) return;
      setLessons((previous) => ({ ...previous, [key]: generated }));
      setAnnouncement("Your lesson is ready.");
    } catch (caught) { requestFailed(caught, request.signal); }
    finally { setBusy(null); }
  }

  function downloadCourse() {
    // Exports only the learning content; no resume, contact details, or API key.
    if (!course || !learner) return;
    const blob = new Blob([JSON.stringify({ sessionId, courseRunId, targetRole: learner.targetRole, industry: learner.profile.industry, pace: learner.pace, course, lessons, completedLessons: [...completed] }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "feynman-study-course.json"; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const paceFields = <div className="pace-fields">
    <div><label htmlFor="hours">Hours per week</label><div className="number-input"><input id="hours" type="number" min="0.5" max="30" step="0.5" required value={hours} onChange={(event) => setHours(event.target.value)} disabled={!!busy} /><span>hrs / week</span></div></div>
    <span className="multiply" aria-hidden="true">×</span>
    <div><label htmlFor="weeks">Number of weeks</label><div className="number-input"><input id="weeks" type="number" min="1" max="52" step="1" required value={weeks} onChange={(event) => setWeeks(event.target.value)} disabled={!!busy} /><span>weeks</span></div></div>
  </div>;

  return <div className="app-shell">
    <header className="site-header">
      <a className="brand" href="/" aria-label="Feynman.study home"><span className="brand-mark"><Path size={24} weight="bold" /></span>Feynman<span className="brand-dot">.study</span></a>
      <nav className="step-nav" aria-label="Your learning plan progress">
        {[{ id: "setup", name: "Your goal" }, { id: "review", name: "Your profile" }, { id: "course", name: "Your course" }].map((item, index) => <span key={item.id} className={`step-item ${step === item.id ? "current" : ""}`} aria-current={step === item.id ? "step" : undefined}><span className="step-number">{index + 1}</span>{item.name}</span>)}
      </nav>
      {durable ? <div className="account-nav"><a className="text-button" href="/dashboard">My Courses</a><form action={signOut}><button className="text-button">Sign out</button></form></div> : <span className="header-note"><Leaf size={17} /> Built around you</span>}
    </header>

    {process.env.NODE_ENV !== "production" && <div className="session-strip">
      <a href="/debug/sessions" target="_blank" rel="noreferrer">View trace sessions <ArrowUpRight size={13} /></a>
      {sessionId && <div><span>Session</span><code>{sessionId}</code><button className="text-button" aria-label="Copy session ID" onClick={async () => {
        try { await navigator.clipboard.writeText(sessionId); setAnnouncement("Session ID copied."); }
        catch { setAnnouncement("Copy unavailable. You can select the session ID and copy it manually."); }
      }}><Copy size={15} /></button><a href={`/debug/sessions/${sessionId}`} target="_blank" rel="noreferrer">Inspect</a></div>}
    </div>}

    <div className="sr-only" role="status" aria-live="polite">{announcement}</div>
    {error && <div className="error-banner" role="alert"><WarningCircle size={22} /><p>{error}</p><button aria-label="Dismiss error" onClick={() => setError("")}><X size={18} /></button></div>}

    {step !== "course" ? <main className="onboarding-layout">
      <aside className="intro-panel">
        <div><span className="intro-kicker"><span className="status-dot" /> A little direction. A meaningful next step.</span>
          <h1 ref={heading} tabIndex={-1}>{step === "setup" ? <>Your next role.<br /><span>Your own route.</span></> : <>Your experience<br />is the <span>starting point.</span></>}</h1>
          <p className="intro-description">{step === "setup" ? "A practical learning course shaped by where you are, where you want to go, and the time you have." : "Make sure we’ve understood your background. A few thoughtful corrections make your course more useful."}</p>
        </div>
        <div className="route-illustration" aria-hidden="true">
          <div className="route-line" /><div className="route-point first"><span /><p>Your experience<small>Start with what you know</small></p></div>
          <div className="route-point middle"><span /><p>A course that fits<small>Build the skills that matter</small></p></div>
          <div className="route-point last"><span><Flag size={17} weight="fill" /></span><p>Your next role<small>Put your learning into practice</small></p></div>
        </div>
        <div className="intro-footer"><span className="small-rule" /><p>Same industry. New possibilities.</p></div>
      </aside>

      <section className="form-panel" aria-labelledby="form-heading">
        {step === "setup" ? <form onSubmit={analyzeResume}>
          <span className="eyebrow">01 / Tell us where you’re headed</span>
          <h2 id="form-heading">Let’s map your next step.</h2>
          <p className="section-description">Bring your experience. We’ll help you build on it.</p>

          <div className="form-section"><label htmlFor="resume">Your resume <span className="field-tag">PDF</span></label>
            <input ref={uploadInput} className="sr-only" type="file" id="resume" accept="application/pdf,.pdf" disabled={!!busy} onChange={(event) => chooseFile(event.target.files?.[0])} />
            <button type="button" className={`upload-zone ${dragging ? "dragging" : ""} ${file ? "has-file" : ""}`} disabled={!!busy} onClick={() => uploadInput.current?.click()} onDragOver={(event) => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); if (!busy) chooseFile(event.dataTransfer.files[0]); }}>
              <span className="upload-icon">{file ? <FilePdf size={27} /> : <UploadSimple size={27} />}</span>
              <strong>{file ? file.name : "Drop your resume here, or browse"}</strong>
              <span>{file ? `${(file.size / 1000).toFixed(0)} KB · Click to replace` : "PDF only · Up to 3 MB · Unlocked files"}</span>
            </button>
          </div>

          <div className="form-section"><label htmlFor="target-role">What role are you working toward?</label><input id="target-role" value={targetRole} onChange={(event) => setTargetRole(event.target.value)} placeholder="e.g. Operations Manager" minLength={3} maxLength={300} required disabled={!!busy} /><p className="field-hint">We’ll keep the course relevant to your current industry.</p></div>

          <div className="form-section"><div className="label-row"><h3>Your learning pace</h3><span className="optional">Make room for real life</span></div>{paceFields}
            <div className="budget-note"><Clock size={18} /><span>{Number.isFinite(totalHours) && totalHours > 0 ? <><strong>{totalHours} hours</strong> to invest in your next step</> : "Choose your weekly hours and number of weeks"}</span></div>
          </div>

          <label className="consent"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} required disabled={!!busy} /><span>I agree to send my resume to Google Gemini to extract my learning profile. <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer">Google Gemini data handling <ArrowUpRight size={12} /></a></span></label>
          <button type="submit" className="button primary full-width" disabled={!!busy}>{busy === "profile" ? <><span className="loading-dot" /> Reading your resume…</> : <>Review my profile <ArrowRight size={19} /></>}</button>
          {busy && <button className="text-button cancel-button" type="button" onClick={() => controller.current?.abort()}>Cancel generation</button>}
          <p className="privacy-note"><LockKey size={14} /> Raw resumes are processed transiently. Local debugging can explicitly enable private trace and PDF retention.</p>
        </form> : <form onSubmit={generateCourse}>
          <button className="text-button back-button" type="button" disabled={!!busy} onClick={() => { setStep("setup"); setError(""); }}><ArrowLeft size={16} /> Back to your goal</button>
          <span className="eyebrow">02 / A quick check before we begin</span>
          <h2 id="form-heading">Does this sound like you?</h2>
          <p className="section-description">Correct anything we missed. Resume evidence suggests experience; it doesn’t measure proficiency.</p>
          {!!extraction?.uncertainties.length && <div className="review-notice"><WarningCircle size={19} /><div><strong>A few things to confirm</strong><ul>{extraction.uncertainties.map((item, index) => <li key={index}>{item}</li>)}</ul></div></div>}
          <fieldset disabled={!!busy} className="profile-fields">
            <div className="two-columns"><div><label htmlFor="current-role">Current role</label><input id="current-role" required minLength={2} maxLength={150} value={profile.currentRole} onChange={(event) => setProfile({ ...profile, currentRole: event.target.value })} placeholder="Your current or most recent role" /></div><div><label htmlFor="industry">Current industry</label><input id="industry" required minLength={2} maxLength={150} value={profile.industry} onChange={(event) => setProfile({ ...profile, industry: event.target.value })} placeholder="e.g. Retail" /></div></div>
            <div className="form-section"><label htmlFor="summary">Your experience</label><textarea id="summary" rows={4} value={profile.summary} maxLength={2000} onChange={(event) => setProfile({ ...profile, summary: event.target.value })} /></div>
            <div className="form-section"><label htmlFor="skills">Skills you bring</label><textarea id="skills" rows={3} required value={skillText} onChange={(event) => setSkillText(event.target.value)} maxLength={4500} /><p className="field-hint">Separate skills with commas. Add relevant skills your resume leaves out.</p></div>
            {!!extraction?.evidence.length && <details className="evidence-details"><summary>What we found in your resume <ChevronDown size={16} /></summary><ul>{extraction.evidence.map((item, index) => <li key={index}><strong>{item.skill}</strong><span className="field-tag">{item.basis}</span><p>“{item.excerpt}”</p></li>)}</ul></details>}
            <div className="form-section"><label htmlFor="target-role-review">Target role</label><input id="target-role-review" required minLength={3} maxLength={300} value={targetRole} onChange={(event) => setTargetRole(event.target.value)} /></div>
            <div className="form-section"><h3 className="form-label">Your learning pace</h3>{paceFields}<div className="budget-note"><Clock size={18} /><span><strong>{totalHours || 0} total hours</strong> · {hours || 0} hours a week for {weeks || 0} weeks</span></div></div>
          </fieldset>
          <button type="submit" className="button primary full-width" disabled={!!busy}>{busy === "course" ? <><span className="loading-dot" /> Building your course…</> : <>Create my personalised course <Lightning size={19} /></>}</button>
          {busy === "course" && <div className="generation-note" role="status"><p>Planning your modules, checking your workload, and connecting the course to your experience. This can take a couple of minutes.</p><button className="text-button" type="button" onClick={() => controller.current?.abort()}>Cancel generation</button></div>}
          <p className="privacy-note">Your chosen schedule stays fixed. We’ll explain if the goal needs more time.</p>
        </form>}
      </section>
    </main> : course && learner && <main className="course-page">
      <div className="course-topline"><button className="text-button" disabled={!!busy} onClick={() => { setStep("review"); setError(""); }}><ArrowLeft size={16} /> Edit profile & schedule</button><button className="text-button" onClick={downloadCourse}><ArrowDown size={16} /> Export course</button></div>
      <section className="course-heading"><div><span className="eyebrow">Your next chapter / {learner.profile.industry}</span><h1 ref={heading} tabIndex={-1}>{course.title}</h1><p>{course.overview}</p></div><div className="course-pace"><strong>{learner.pace.weeks}<span>weeks</span></strong><div><span>{learner.pace.hoursPerWeek} hrs / week</span><span>{learner.pace.hoursPerWeek * learner.pace.weeks} hrs available</span></div></div></section>

      <div className={`feasibility ${course.feasibility.assessment === "focused_foundation" ? "foundation" : ""}`}><Flag size={21} /><div><strong>{course.feasibility.assessment === "focused_foundation" ? "A focused foundation for your goal" : "Designed to fit your schedule"}</strong><p>{course.feasibility.explanation}</p>{course.feasibility.suggestedTotalWeeks > learner.pace.weeks && <p>For broader coverage, consider {course.feasibility.suggestedTotalWeeks} total weeks. Your plan below stays at {learner.pace.weeks} weeks.</p>}</div></div>

      <details className="personalisation-details"><summary>Why this course fits your background <ChevronDown size={17} /></summary><div className="personalisation-grid"><section><h3>Build on your strengths</h3><ul>{course.strengths.map((strength, index) => <li key={index}>{strength}</li>)}</ul></section><section><h3>Your learning priorities</h3>{course.learningPriorities.map((priority, index) => <p key={index}><strong>{priority.skill}</strong> — {priority.reason}</p>)}</section></div></details>

      <div className="learning-layout">
        <aside className="curriculum" aria-label="Course curriculum"><div className="curriculum-header"><h2>Your learning path</h2><span>{totalLessons} lessons</span></div><div className="course-progress"><div className="progress-label"><span>{completed.size} of {totalLessons} complete</span><strong>{Math.round(completed.size / totalLessons * 100)}%</strong></div><progress value={completed.size} max={totalLessons} aria-label="Course completion" /></div>
          {course.weeks.map((week, weekIndex) => <section className={`week-section ${openWeek === weekIndex ? "expanded" : ""}`} key={weekIndex}>
            <button className="week-toggle" aria-expanded={openWeek === weekIndex} onClick={() => setOpenWeek(openWeek === weekIndex ? -1 : weekIndex)}><span className="week-number">{String(week.week).padStart(2, "0")}</span><span><small>Week {week.week} · {formatMinutes(weeklyMinutes(week))}</small><strong>{week.title}</strong></span><ChevronDown size={17} /></button>
            {openWeek === weekIndex && <div className="week-lessons"><p className="week-objective">{week.objective}</p>{week.lessons.map((lesson, lessonIndex) => {
              const key = positionKey({ weekIndex, lessonIndex });
              return <button key={key} className={`lesson-link ${lessonKey === key ? "selected" : ""}`} disabled={!!busy} onClick={() => openLesson({ weekIndex, lessonIndex })} aria-current={lessonKey === key ? "true" : undefined}>{completed.has(key) ? <CheckCircle size={18} weight="fill" /> : <BookOpen size={18} />}<span>{lesson.title}<small>{formatMinutes(lesson.durationMinutes)}</small></span>{lessonKey === key && <ArrowRight size={15} />}</button>;
            })}<div className="week-deliverable"><Flag size={14} /><span>{week.deliverable}</span></div></div>}
          </section>)}
          <div className="capstone-preview"><Flag size={19} /><span>Build something to show<strong>{course.capstone.title}</strong></span></div>
        </aside>

        <section ref={lessonPanel} className="lesson-panel" aria-label="Selected lesson" aria-busy={busy === "lesson"}>
          <div className="lesson-heading"><span className="eyebrow">Week {selection.weekIndex + 1} / Lesson {selection.lessonIndex + 1}</span><h2>{activePlan?.title}</h2><span className="lesson-duration"><Clock size={15} /> {formatMinutes(activePlan?.durationMinutes ?? 0)} including practice</span></div>
          {busy === "lesson" ? <div className="lesson-loading" role="status"><span className="eyebrow"><span className="loading-dot" /> Preparing your lesson</span><div className="skeleton wide" /><div className="skeleton" /><div className="skeleton narrow" /><div className="skeleton-block" /><p>Shaping the examples and exercise around your industry.</p><button className="text-button" onClick={() => controller.current?.abort()}>Cancel generation</button></div> : activeLesson ? <LessonView key={lessonKey} lesson={activeLesson} completed={completed.has(lessonKey)} saved={progress[lessonKey]} onSave={initial ? (update) => saveProgress({ ...selection, ...update }) : undefined} onComplete={async () => {
            await saveProgress({ ...selection, kind: "complete" });
            setCompleted((previous) => new Set([...previous, lessonKey])); setAnnouncement("Lesson marked complete.");
          }} /> : <div className="lesson-empty"><span className="lesson-empty-icon"><BookOpen size={34} /></span><span className="eyebrow">A good place to begin</span><h3>Make your next step a practical one.</h3><p>{activePlan?.objective}</p><button className="button primary" onClick={() => openLesson(selection)}>Open lesson <ArrowRight size={18} /></button><p className="field-hint">Lessons are created when you open them.</p></div>}
        </section>
      </div>

      <section className="capstone-section"><span className="eyebrow"><Flag size={16} /> Your final project</span><h2>{course.capstone.title}</h2><p>{course.capstone.brief}</p><ul>{course.capstone.successCriteria.map((criterion, index) => <li key={index}><Check size={17} /><span>{criterion}</span></li>)}</ul><p className="field-hint">Project time is included in your final week’s lessons.</p></section>
      {!!course.uncoveredSkills.length && <section className="beyond-course"><h3>Beyond this course</h3><p>Your time is focused on the priorities above. These areas may need further learning or experience:</p><div className="skill-tags">{course.uncoveredSkills.map((skill, index) => <span key={index}>{skill}</span>)}</div></section>}
    </main>}

    <footer className="site-footer"><span>Feynman.study</span><p>{step === "course" ? (durable ? "Your saved progress is available in My Courses." : "Progress stays in this tab. Export your course before refreshing.") : "A course built around your experience, ambition, and available time."}</p><span>Learn faster. Understand deeper. Get ahead.</span></footer>
  </div>;
}
