# Architecture

Status: infrastructure foundation implemented; product expansion deferred.

The existing Next.js App Router application contains the React learning workflow, Route Handlers and Gemini REST integration. It is adapted to Cloudflare Workers by OpenNext; there is no standalone production Node server.

```text
React CareerApp / LessonView
  → POST /api/sessions
  → POST /api/profile (PDF → Gemini → validated profile)
  → POST /api/course (confirmed profile → Gemini → validated weekly course)
  → POST /api/lesson (selected curriculum objective → Gemini → validated lesson)
        ↘ asynchronous persistence boundary
           development: SQLite + optional private PDF artifacts
           production: Supabase user session + RLS-owned records
```

Production user authentication is verified with Supabase `getUser()`. Supabase SSR cookie clients are request-scoped; Edge middleware refreshes cookies and forwards cache-prevention headers. The middleware convention is intentionally retained because OpenNext's Node proxy support is experimental. Personal API responses use no-store. Sign-in screens are not implemented in this milestone, so a real authenticated session must be supplied by the next auth increment or integration harness.

`persistence.ts` uses a compile-time NODE_ENV branch. Application code awaits its methods; the development store retains its synchronous CLI/testing API. The production branch excludes SQLite/filesystem code entirely, verified against generated JavaScript. `PERSISTENCE_BACKEND=supabase` can select Supabase during ordinary development. Local raw trace payloads and PDF retention require separate flags.

Supabase tables: `learning_sessions` stores target/schedule and confirmed learner profile; `generation_runs` stores execution status and sanitised metadata; `learning_artifacts` stores validated application outputs. Parent/session/user composite foreign keys prevent cross-user linkage. `finish_learning_run` updates status and inserts the output in one transaction under the caller's RLS context. Anonymous access is denied. Account deletion cascades through user-owned records. There is no raw PDF bucket because retention is unnecessary.

Generation usage and costs remain diagnostic estimates. Authenticated users can write their own operational records; these are not an authoritative billing ledger or tamper-resistant quota store. Distributed rate/cost protection, duplicate generation locks and restoration UI are deferred. Do not expose public generation before completing them.

The Gemini schemas, prompts, scheduling correction and pricing configuration are preserved. Uploads are limited to 3 MB and upstream response buffering to 2 MB. Network requests have explicit timeouts; course generation permits one schedule-correction attempt. No background fire-and-forget jobs are used.

The reusable backend YouTube client performs bounded search and one metadata batch, validates results and stores no metadata. There are no recommendation endpoints, chapters UI or player in the current application. Future learning modes can introduce their own request/schema services while reusing authentication, persistence and provider modules; no speculative mode-specific schema was added.
