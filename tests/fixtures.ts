import type { Course, CourseRequest, Extraction, Lesson } from "../src/lib/schemas";

// Fictional, non-sensitive data. Tests stub the provider at the network boundary;
// the production application has no mock mode and always calls Gemini.
export const learner: CourseRequest = {
  profile: { currentRole: "Retail associate", industry: "Retail", summary: "Tracks stock and supports store operations.", skills: ["Inventory tracking", "Customer service"] },
  targetRole: "Operations manager",
  pace: { hoursPerWeek: 1, weeks: 2 },
};

export const extraction: Extraction = {
  isResume: true, explanation: "A readable professional resume.", ...learner.profile,
  evidence: [{ skill: "Inventory tracking", excerpt: "Maintains store stock records.", basis: "explicit" }],
  uncertainties: ["Confirm the current industry."],
};

export const course: Course = {
  title: "A foundation in retail operations", overview: "Build practical planning skills from your experience in store operations.",
  strengths: ["Hands-on inventory experience"],
  learningPriorities: [{ skill: "Operational planning", reason: "Connect daily store tasks to measurable team goals." }],
  feasibility: { assessment: "focused_foundation", explanation: "Two hours supports a focused introduction, with further experience needed for the full role.", suggestedTotalWeeks: 8 },
  weeks: [
    { week: 1, title: "Understand store operations", objective: "Identify useful operational measures.", lessons: [{ title: "From tasks to measures", objective: "Use a stock availability measure.", durationMinutes: 60 }], deliverable: "One defined stock availability measure." },
    { week: 2, title: "Plan a store improvement", objective: "Turn a measure into an improvement plan.", lessons: [{ title: "Build an improvement plan", objective: "Complete your one-page capstone plan.", durationMinutes: 60 }], deliverable: "A one-page improvement plan." },
  ],
  capstone: { title: "A store improvement plan", brief: "Create a one-page action plan for improving stock availability.", successCriteria: ["Define one measure.", "Choose a realistic action and review date."] },
  uncoveredSkills: ["Team leadership", "Budget management"],
};

export const lesson: Lesson = {
  title: "From tasks to measures", introduction: "Use your experience tracking stock to measure availability.",
  sections: [{ heading: "Choose a measure", body: "Start with the proportion of products available on the shelf." }, { heading: "Make it repeatable", body: "Use the same sample and recording method each day." }],
  industryExample: { title: "A fictional store", scenario: "Of 20 sampled products, 18 are available. These figures are illustrative.", walkthrough: "Divide 18 by 20 and multiply by 100 to get 90 percent availability." },
  exercise: { title: "Define your measure", instructions: ["Choose a sample of products.", "Define when and how to record availability."], expectedOutcome: "A repeatable measurement method." },
  knowledgeCheck: [
    { question: "What is availability when 18 of 20 products are present?", options: ["90 percent", "18 percent", "20 percent", "80 percent"], correctOption: 0, explanation: "18 divided by 20 is 0.9, or 90 percent." },
    { question: "What makes a measure comparable?", options: ["Changing the sample daily", "Using a consistent method", "Measuring once", "Guessing missing counts"], correctOption: 1, explanation: "A consistent sample and method make comparisons more useful." },
  ],
  takeaways: ["Choose a clear operational measure.", "Record it consistently."],
};

export function providerResponse(data: unknown, modelVersion = "gemini-3.8-flash") {
  return Response.json({
    responseId: "resp_test",
    modelVersion,
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(data) }] } }],
    usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 160, thoughtsTokenCount: 40, totalTokenCount: 300 },
  });
}
