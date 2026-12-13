import { redirect } from "next/navigation";
import AccountShell from "@/components/account-shell";
import { authentication } from "@/lib/server/auth";
import { listCourses } from "@/lib/server/learning-data";

export default async function Dashboard() {
  const identity = await authentication.requireUser().catch(() => redirect("/login"));
  const courses = await listCourses(identity).catch(() => null);
  return <AccountShell signedIn><main className="course-page">
    <div className="course-topline"><h1>My Courses</h1><a className="button primary" href="/learn/new">New course</a></div>
    {courses === null ? <p role="alert">Your courses couldn’t be loaded. <a href="/dashboard">Try again</a>.</p>
      : courses.length === 0 ? <p className="field-hint">Create a course from your resume to start learning.</p>
      : <ul className="my-courses">{courses.map((course) => <li className="my-course" key={course.id}>
        <h2>{course.title}</h2>
        <div className="progress-label"><span>{course.completed} of {course.total} lessons complete</span></div>
        <progress value={course.completed} max={course.total} aria-label={`${course.title} completion`} />
        <a className="button secondary" href={`/learn/${course.id}`}>Continue Learning</a>
      </li>)}</ul>}
  </main></AccountShell>;
}
