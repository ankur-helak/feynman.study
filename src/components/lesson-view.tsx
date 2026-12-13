"use client";

import { useState } from "react";
import { ArrowRight, Check, CheckCircle, PencilLine } from "@phosphor-icons/react";
import type { Lesson } from "@/lib/schemas";
import type { LessonProgress } from "@/lib/learning";

type SavedUpdate = { kind: "notes"; notes: string } | { kind: "quiz"; attemptId: string; answers: number[] };

export default function LessonView({ lesson, completed, saved, onSave, onComplete }: {
  lesson: Lesson;
  completed: boolean;
  saved?: LessonProgress;
  onSave?: (update: SavedUpdate) => Promise<void>;
  onComplete: () => Promise<void>;
}) {
  const [answers, setAnswers] = useState<Record<number, number>>(() => Object.fromEntries(saved?.attempt?.answers.entries() ?? []));
  const [checked, setChecked] = useState(!!saved?.attempt);
  const [exercise, setExercise] = useState(saved?.notes ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [attemptId, setAttemptId] = useState<string>();

  async function save(action: () => Promise<void>) {
    setPending(true);
    setError("");
    try { await action(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Progress could not be saved."); }
    finally { setPending(false); }
  }

  async function checkAnswers() {
    if (onSave) {
      const id = attemptId ?? crypto.randomUUID();
      setAttemptId(id);
      await onSave({ kind: "quiz", attemptId: id, answers: lesson.knowledgeCheck.map((_, index) => answers[index]) });
    }
    setChecked(true);
  }
  const answeredAll = lesson.knowledgeCheck.every((_, index) => answers[index] !== undefined);
  const score = lesson.knowledgeCheck.filter((question, index) => answers[index] === question.correctOption).length;

  return <article className="lesson-content">
    <p className="lesson-introduction">{lesson.introduction}</p>
    {lesson.sections.map((section, index) => <section className="reading-section" key={index}>
      <h3>{section.heading}</h3><p className="preserve-lines">{section.body}</p>
    </section>)}

    <section className="example-block">
      <span className="eyebrow">In your industry</span>
      <h3>{lesson.industryExample.title}</h3>
      <p className="preserve-lines">{lesson.industryExample.scenario}</p>
      <p className="preserve-lines">{lesson.industryExample.walkthrough}</p>
    </section>

    <section className="reading-section exercise-section">
      <span className="eyebrow"><PencilLine size={16} /> Put it into practice</span>
      <h3>{lesson.exercise.title}</h3>
      <ol className="exercise-steps">{lesson.exercise.instructions.map((instruction, index) => <li key={index}>{instruction}</li>)}</ol>
      <p className="outcome"><strong>Your outcome:</strong> {lesson.exercise.expectedOutcome}</p>
      <label htmlFor="exercise-notes">Your working notes <span className="optional">(optional)</span></label>
      <textarea id="exercise-notes" rows={5} value={exercise} onChange={(event) => setExercise(event.target.value)} placeholder="Work through the exercise here, or use your own notebook…" maxLength={12000} />
      {onSave ? <div className="quiz-actions">
        <button className="button secondary small" disabled={pending || exercise === (saved?.notes ?? "")} onClick={() => save(() => onSave({ kind: "notes", notes: exercise }))}>Save notes</button>
        <p className="field-hint" role="status">{exercise !== (saved?.notes ?? "") ? "Unsaved changes" : "Notes saved with this lesson."}</p>
      </div> : <p className="field-hint">Notes stay in this lesson view and aren’t submitted or graded.</p>}
    </section>

    <section className="reading-section quiz-section">
      <span className="eyebrow">Check your understanding</span>
      <h3>A quick knowledge check</h3>
      {lesson.knowledgeCheck.map((question, index) => <fieldset className="quiz-question" key={index}>
        <legend>{index + 1}. {question.question}</legend>
        {question.options.map((option, optionIndex) => {
          const isCorrect = checked && optionIndex === question.correctOption;
          const isIncorrect = checked && answers[index] === optionIndex && !isCorrect;
          return <label className={`quiz-option ${isCorrect ? "correct" : ""} ${isIncorrect ? "incorrect" : ""}`} key={optionIndex}>
            <input type="radio" name={`question-${index}`} checked={answers[index] === optionIndex} disabled={checked || pending} onChange={() => { setAnswers({ ...answers, [index]: optionIndex }); setAttemptId(undefined); }} />
            <span>{option}</span>{isCorrect && <Check size={18} aria-label="Correct answer" />}
          </label>;
        })}
        {checked && <p className="answer-explanation">{question.explanation}</p>}
      </fieldset>)}
      <div className="quiz-actions">
        {checked ? <>
          <p role="status"><strong>{score} of {lesson.knowledgeCheck.length}</strong> correct</p>
          <button className="button secondary small" disabled={pending} onClick={() => { setChecked(false); setAnswers({}); setAttemptId(undefined); }}>Try again</button>
        </> : <button className="button secondary" disabled={!answeredAll || pending} onClick={() => save(checkAnswers)}>Check answers <ArrowRight size={17} /></button>}
      </div>
    </section>

    <section className="takeaways"><h3>Take this with you</h3><ul>{lesson.takeaways.map((item, index) => <li key={index}><CheckCircle size={19} /><span>{item}</span></li>)}</ul></section>
    {error && <p role="alert">{error}</p>}
    <div className="complete-row">
      <p>Finish the exercise and review your answers before moving on.</p>
      <button className="button primary" disabled={!checked || completed || pending} onClick={() => save(onComplete)}>
        {completed ? <><CheckCircle size={19} weight="fill" /> Lesson completed</> : <>Mark lesson complete <Check size={19} /></>}
      </button>
    </div>
  </article>;
}
