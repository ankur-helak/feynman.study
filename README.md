# Nextstep

A local vertical slice for personalised career learning: upload a PDF resume, confirm your profile, choose a target role within your current industry, set **hours per week and number of weeks**, and work through a generated course.

## Run locally

Requires Node.js 22. The project includes a lockfile.

```sh
npm ci
npm run dev
```

Open **http://127.0.0.1:3000**. The server binds only to your computer's loopback interface.

Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey) and set these values in `.env`:

```dotenv
GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-3.8-flash
```

[Gemini 3.8 Flash](https://aistudio.google.com/docs/models/gemini-3.8-flash) is the default model. It supports PDF input and structured JSON output for resume extraction, course planning, and lesson generation. Any model override must support both features through the Gemini Developer API. Restart the app after changing `.env`. Keep the key server-side and keep `.env` out of Git.

## The user flow

1. Upload an unlocked PDF resume, enter the target role, set weekly hours and weeks, and consent to sending it to Google Gemini and saving a private local copy with the session trace.
2. Review and correct the extracted current role, industry, experience summary, and skills. View resume evidence and extraction uncertainties.
3. Generate a complete weekly course outline. Each week has objectives, lessons, an estimated workload, and a deliverable. The course explains its personalisation, scope, and final project.
4. Open a lesson to generate explanations, an industry example, an exercise, and a knowledge check. Reopening a generated lesson reuses it for the current session.
5. Check answers, review explanations, and mark the lesson complete. Completion is self-reported; exercise notes are not graded. Export the course as JSON if you want a copy before refreshing.

The app accepts 0.5–30 hours per week, in half-hour steps, and 1–52 whole weeks. For example, 5 hours × 8 weeks gives a 40-hour budget. Lesson estimates include reading, exercises, quizzes, and final project work. Estimates still need human evaluation.

## Architecture

This is a single Next.js App Router application using React, TypeScript, Zod, Phosphor icons, and native CSS. A private SQLite database stores development session traces; there is no user authentication in this local slice. Node 22's built-in SQLite module is experimental and may print an experimental-feature warning.

```text
src/app/
  page.tsx                 Application entry point
  globals.css              Shared design tokens and responsive layouts
  api/profile/route.ts     Validate PDF and extract the profile
  api/course/route.ts      Generate and validate the weekly course
  api/lesson/route.ts      Generate a selected lesson
src/components/
  career-app.tsx           Upload, profile review, and course state
  lesson-view.tsx          Lesson reading, exercise notes, and quiz
src/lib/
  schemas.ts               Shared types, validation, and schedule checks
  server/http.ts           Bounded request reading, errors, request guards
  server/gemini.ts         Server-only Gemini integration
  server/prompts.ts        Extraction, course, and lesson instructions
  tracing.ts               Shared trace types, display helpers, and totals
  server/trace-store.ts     SQLite persistence and private PDF artifacts
  server/trace-request.ts   Session/run correlation for route handlers
  server/pricing.ts         Token normalization and versioned USD price snapshots
  server/debug-access.ts    Development-only access boundary for private traces
tests/
  fixtures.ts              Fictional example data
  routes.test.ts           Route flow and provider failure handling
  schedule.test.ts         Learning budget and quiz constraints
```

The **application backend calls `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`**. The browser only calls the application's `/api/*` routes. The API key never enters client components.

All three generation routes use Gemini's REST API through native `fetch`. The API receives a JSON schema derived from Zod. The server validates the returned JSON and checks the course schedule before sending it to the browser.

### Schedule handling

The model gets both schedule dimensions and the total learning budget. After generation, application code checks:

- The plan has exactly the requested number of weeks.
- Weeks are numbered consecutively.
- Each week's lesson estimates fit within that week's available minutes.
- A suggested longer schedule does not shorten the user's chosen schedule.

If a course fails those checks, the backend makes one corrective generation attempt. If it still fails, the app shows an error instead of returning an invalid course. This can incur a second API charge. Other provider errors are not automatically retried.

A broad goal can produce a **focused foundation** course, with uncovered areas and a suggested longer duration. The actual plan stays within the user's chosen weeks. Completing a course is not presented as proof of role proficiency or guaranteed job readiness.

### Data handling

- The app checks PDF content type, header, end marker, and a 3 MB size limit. Gemini reads the file and may reject password-protected or damaged PDFs.
- The app sends the original PDF inline to Google Gemini and saves a private copy under `.data/resumes/`. SQLite records the original filename, byte count, SHA-256 hash, and artifact ID. Storage filenames use generated UUIDs.
- Use a fictional resume for free-tier testing. For real resumes containing personal information, use a billing-enabled Gemini API project and review [Google's Gemini API terms](https://ai.google.dev/gemini-api/terms).
- The extraction prompt asks Gemini to omit names, contact details, addresses, and other personal identifiers from the generated profile.

- The application's working UI state stays in React memory. Refreshing clears that UI and lesson progress; captured inputs, profile responses, profile corrections, generated courses, and generated lessons remain available in the local trace viewer. The app does not yet restore an interactive learning journey from a trace. Exercise notes are not submitted or retained by the backend.
- Course export includes the target role, industry, pace, course, generated lessons, and completion IDs. It excludes the original PDF and extracted profile, but generated content can still reflect the user's work experience.
- Terminal logs contain session/run IDs, provider/model names, timing, token counts, and estimated cost. Full model requests, responses, validated application outputs, errors, and usage are saved privately in SQLite. Inline PDF bytes and API credentials are redacted from trace JSON; the original PDF is kept as a separate artifact.
- Browser origins and request sizes are checked. The rate limit is a small per-process guard. It is not authentication or a substitute for shared limits in a public deployment.

## Inspect a session trace

After restarting `npm run dev`, open **http://localhost:3000/debug/sessions** (or use the same host you use for the app). The app shows a session ID with Copy and Inspect controls once a new upload begins. Choosing a different PDF starts a new session; retries and course edits stay in the current one. Each application request gets a distinct run ID, and every model attempt is recorded separately within that run.

The local viewer includes:

- Search by full session ID or a substring.
- Original target role, hours/week, weeks, and resume metadata.
- Downloads of the original PDF resumes.
- Extracted profiles, confirmed profiles, and a before/after list of user corrections.
- Exact model prompts and settings, raw responses, validation failures, retries, and final application outputs.
- Per-call provider, requested/returned model, provider request/response IDs, start/end times, duration, and token usage.
- Per-call, per-operation, and session cost estimates, including unsuccessful and corrective generations with reported usage.
- Full trace export as JSON.

New generations are recorded under the `google` provider. Existing traces retain their original provider labels and saved cost estimates.

The database is `.data/traces.sqlite`. `.data/` is ignored by Git and is not a public asset directory. Set `TRACE_DATA_DIR` to an absolute directory to put these records elsewhere. Files and directories are created with owner-only permissions. Records and PDFs are retained until you delete them; no automatic expiry has been added. To clear all local traces, stop the app and remove your configured trace-data directory. Existing sessions from before tracing was added cannot be reconstructed.

The trace pages, JSON export, and PDF download endpoints are available only in `development` on loopback hosts. They return 404 in production. This is a development access boundary, not a multi-user authorization system; a session ID is not a login credential.

CLI queries work even when the server is stopped:

```sh
npm run trace
npm run trace -- YOUR_SESSION_UUID
npm run trace -- YOUR_SESSION_UUID --json
```

The JSON export contains private user content. It omits PDF binary data; artifact IDs identify separately stored PDFs.

For direct SQL, use a read-only SQLite connection:

```sql
SELECT sequence, run_id, name, kind, status, duration_ms,
       json_extract(document_json, '$.provider') AS provider,
       json_extract(document_json, '$.model') AS model,
       json_extract(document_json, '$.usage.totalTokens') AS tokens,
       json_extract(document_json, '$.cost.usd') AS estimated_usd
FROM trace_steps
WHERE session_id = 'YOUR_SESSION_UUID'
ORDER BY sequence;
```

### Cost and timing semantics

The trace records Gemini's prompt, cached, candidate, thinking, and total tokens from the response. Estimated output costs include candidate and thinking tokens. The raw response retains the original usage metadata.

The pricebook uses [Google's published standard paid-tier rates](https://aistudio.google.com/docs/models/gemini-3.8-flash#pricing) for Gemini 3.8 Flash. Rates are USD per million tokens.

| Rate period | Input | Cached input | Output including thinking |
| --- | ---: | ---: | ---: |
| Through December 31, 2026 | 0.75 | 0.075 | 3.75 |
| Starting January 1, 2027 | 1.50 | 0.15 | 7.50 |

Each call saves the rates, source, verification date, and category breakdown. The app estimates usage at published paid-tier rates even when the project has free quota.

Unknown models, unknown prices, missing billable counts, and interrupted responses yield **unknown cost**, never zero. Session totals clearly label unpriced calls. Account credits, taxes, negotiated discounts, regional premiums, and infrastructure cost are not included. Both attempts count when a course needs correction, even if the first output was rejected.

Timing uses a monotonic clock. Root request duration includes application work and model calls. Generation duration includes the upstream call, response reading, and structured output validation. Session active-request totals sum root requests once; they do not double-count nested generation time or include time spent reviewing the profile. Instant event markers such as profile confirmation have zero duration. A process crash can leave a step marked unfinished rather than falsely recording success.

## Verification

```sh
npm run typecheck
npm test
npm run build
```

Tests stub the provider network boundary and exercise the actual route handlers. They cover the full PDF → profile → course → lesson contract, both learning pace dimensions, per-week budgets, invalid PDFs, consent, course correction, invalid lesson selection, credentials, provider failures, refusals, malformed output, and request-size limits. They make no paid API calls.

The test suite also verifies persistence across database reopen, session correlation, original PDF retrieval, profile changes, per-attempt accounting, cached-token and cache-write pricing, reasoning-token handling, unknown costs, secret redaction, and restrictions on trace downloads. Tests use disposable directories and fictional documents; they do not modify development traces or make paid API calls.

To verify live generation, run the app on a machine with internet access and upload a resume you are authorised to process. Check the generated content manually: resume extraction accuracy, relevance to the user's industry and target role, lesson order, time estimates, and factual quality. Structured output validation checks shape and scheduling, not the truth of the teaching content.

## Next increments

1. Validate course usefulness with representative resumes and role transitions.
2. Add Supabase Auth and saved courses with per-user access controls.
3. Add verified learning sources and current role requirements.
4. Add assessment-based personalisation and adaptation from progress.

Before public hosting, add authentication, distributed rate limits, abuse controls, and durable generation jobs. Profile and lesson requests can take up to three minutes. Course attempts are limited to 110 seconds each, leaving room for one corrective attempt within the course route's 240-second limit. Hosting runtime limits must accommodate that or the work must move to a job runner.
