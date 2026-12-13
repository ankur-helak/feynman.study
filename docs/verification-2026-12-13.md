# Infrastructure verification — 13 December 2026

Scope: verify the existing foundation after local Supabase/YouTube keys were configured. No product features, UI changes, hosted migrations, GitHub pushes or Cloudflare deployments.

## Results

| Check | Result | Evidence / limitation |
| --- | --- | --- |
| Required environment | PASS | NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, GEMINI_API_KEY, GEMINI_MODEL and YOUTUBE_API_KEY are populated in the effective local configuration and .dev.vars. |
| Correct project | PASS | Configured Supabase URL matches cmxzojwgwofbfzuuywki.supabase.co. |
| Worker configuration parity | PASS | Supabase URL/key, Gemini key/model and YouTube key match the ordinary local environment; values were not printed. |
| TypeScript | PASS | npm run typecheck. |
| Deterministic tests | PASS | All 45 tests. Providers are mocked in these tests. |
| Migration / RLS locally | PASS | Disposable PostgreSQL tests execute the migration and verify anonymous denial, ownership, atomic output storage, cross-user isolation and deletion cascades. |
| Live Supabase Auth | PASS | GET /auth/v1/settings returns HTTP 200 with the configured publishable key; email provider is enabled. No account or settings changes. |
| Live Supabase Data API | REACHABLE / SCHEMA BLOCKED | All three application table probes return HTTP 404 / PGRST205 (not available in schema cache). This is not a successful persistence test. |
| Live Gemini | PASS | Structured JSON smoke plus a complete fictional-PDF/profile/course/lesson route sequence. |
| Live YouTube search | PASS | Existing client successfully performs an embeddable-video search. |
| Live YouTube metadata | PASS | Initial search-result metadata succeeds; an additional single batch returns all five reference videos with descriptions, duration, license and embeddability. |
| Live local learning routes | PASS | Session creation 201; PDF extraction, course generation and lesson generation each 200, all no-store. One-week / 0.5-hour plan totals exactly 30 minutes; the lesson has three explanatory sections and three valid quiz questions. Only a fictional PDF was sent. |
| Existing UI journey | PASS WITH TEST RESPONSES | Browser checks use cached test responses; the course/lesson responses were validated separately against live routes. Upload, profile review, course display, exercise notes, quiz (3/3), completion (1 of 2 lessons), in-session lesson reuse and JSON export pass. Reopening the lesson leaves /api/lesson call count at one. Export contains completion ID 0-0 and no original PDF. No app source/UI modifications. |
| Next production build | PASS | Executed as part of npm run build:worker. |
| Cloudflare build | PASS | OpenNext build, generated environment sanitisation and bundle isolation checks pass. |
| Local Worker preview | PASS | Public page renders; debug routes return 404; signed-out course/session requests return 401 with no-store; existing smoke also covers profile/lesson endpoints. |
| Private credential scan | PASS | Zero configured private-key matches in 29 production frontend files, 49 development frontend files and all 1,328 Worker artifact files. The publishable Supabase key is intentionally public. Generated dotenv copies are removed. |
| Source secret check | PASS | Populated environment files and local data remain excluded from version control. |

Reference metadata returned live:

| Video | Duration | Embeddable | License |
| --- | --- | --- | --- |
| vtOI7NgXMQQ | PT9M35S | yes | youtube |
| qg4PchTECck | PT3M7S | yes | youtube |
| sDv4f4s2SB8 | PT23M54S | yes | youtube |
| FpDsDn-fBKA | PT12M17S | yes | youtube |
| AeRwohPuUHQ | PT52M44S | yes | youtube |

The existing `npm run smoke:integrations` exits nonzero because its check named “Supabase public connection” expects the application schema and anonymous permission denial. Its Gemini/YouTube checks pass. Independent read-only checks distinguish successful Supabase Auth connectivity from missing/unexposed application tables. No failing connectivity check was treated as a persistence success.

## Proposed migration — not applied

Review the exact [version-controlled SQL](../supabase/migrations/202612130001_foundation.sql).

It creates three tables (`learning_sessions`, `generation_runs`, `learning_artifacts`), a timestamp trigger function, two SECURITY INVOKER persistence RPCs, ownership policies, explicit API grants and indexes. User/session composite foreign keys prevent cross-user associations. Output insertion and final run status are committed atomically by the finish RPC. There are no DROP statements, existing-object replacements, new database providers or raw-PDF storage requirements. No service-role key is needed.

The SQL is compatible with the standard Supabase PostgreSQL/Auth model and passes local PostgreSQL execution/RLS tests. Exact hosted catalog compatibility is still conditional: the publishable key cannot provide a full DDL/object catalog, and PGRST205 can mean a missing or unexposed object. The file is not idempotent. Check for existing same-named tables/functions before applying; collisions fail the transaction rather than overwriting existing objects.

Optional READ-ONLY preflight for the project's SQL Editor (does not apply migrations):

```sql
select current_setting('server_version_num') as postgres_version,
       to_regclass('auth.users') as auth_users,
       to_regprocedure('auth.uid()') as auth_uid,
       to_regprocedure('gen_random_uuid()') as uuid_function,
       to_regclass('public.learning_sessions') as existing_sessions,
       to_regclass('public.generation_runs') as existing_runs,
       to_regclass('public.learning_artifacts') as existing_artifacts,
       to_regprocedure('public.feynman_touch_updated_at()') as existing_trigger_function,
       to_regprocedure('public.start_learning_run(uuid,uuid,uuid,uuid,text,text,text,integer)') as existing_start_rpc,
       to_regprocedure('public.finish_learning_run(uuid,text,jsonb,jsonb)') as existing_finish_rpc;
select rolname from pg_roles where rolname in ('anon','authenticated');
```

Do not execute the migration until the owner reviews and approves it. This verification did not run the preflight against a privileged hosted connection.

## Remaining gates

1. Review the migration and hosted catalog preflight, then obtain approval to apply it to the existing project. Confirm Data API schema visibility afterward.
2. Verify hosted authenticated persistence and isolation with two test-user sessions, including real session refresh. No authenticated test session or database-admin connection was supplied, and no accounts/security settings were changed. Auth UI remains intentionally deferred.
3. Measure metered CPU/peak memory in a separately approved Cloudflare deployment before claiming Workers Free suitability. Local preview is a compatibility check, not production resource-limit certification.
4. Shared cost/abuse limits, trusted usage accounting and duplicate-generation protection remain existing pre-beta scope gates, as recorded in architecture/roadmap documentation.

The local development foundation is verified. Hosted persistence is not yet verified or frozen. The next infrastructure action is migration review/approval, followed by authenticated hosted tests. No private key values appear in this report.

## Hosted follow-up — foundation verified

The owner explicitly approved applying `202612130001_foundation.sql` to the existing Feynman.study Supabase project. The hosted catalog preflight confirmed PostgreSQL 17.12, the required Auth objects and roles, and no existing objects with the migration's names. The transaction completed successfully in the production project's SQL Editor. This SQL Editor execution did not update the Supabase CLI migration ledger.

Two disposable email/password users signed in through Supabase Auth. The hosted Data API checks used the publishable key and each user's own session. Both users could create a session, save a profile, start and complete a generation run, refresh their session, and reload their own generated course artifact. In both directions, reads of the other user's sessions, runs, and artifacts returned no rows. An attempted update and delete of the other user's synthetic session affected no rows, and the owner confirmed the session was intact. Anonymous reads of all three tables were blocked.

The smoke check removed its learning-session fixtures and signed out both users. The two disposable Auth accounts remain. This closes the hosted database foundation gate. Cloudflare resource measurements and private-beta controls remain separate work.
