# Feynman.study

Learn faster. Understand deeper. Get ahead.

Feynman.study is an AI learning platform. The existing resume-based career course remains its first learning mode: upload a PDF, review the extracted profile, choose a target role and schedule, generate a course, then read lessons, practise and take quizzes. This milestone aligns infrastructure; it adds no sign-in screens, dashboard or video recommendation experience.

## Local development

Use Node.js 22 and npm:

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:3000. Put configuration in a git-ignored `.env.local`; consult `.env.example`. Existing `.env` Gemini settings remain valid. Do not replace populated environment files with examples. Local development uses private SQLite operational traces by default and continues to work without Supabase credentials. Raw requests/responses require `ENABLE_DEBUG_TRACING=true`. Retaining original PDF files additionally requires `ENABLE_LOCAL_RESUME_RETENTION=true`; otherwise PDFs are transient.

For local raw tracing, restart the dev server after setting the flags, then visit `/debug/sessions`. `npm run trace` also works while the server is stopped. `.data/` is private, git-ignored and retained until manually deleted. Do not use real personal resumes unless authorised to process them through Gemini. Existing debug records from earlier versions are not automatically erased.

## Stack

Next.js 16.5.1 App Router, React 19.2.8, TypeScript 5.9.3, native CSS, Phosphor icons, Zod 4.6.7, Gemini Developer API, Supabase JS 2.120.0 / SSR 0.12.7, OpenNext Cloudflare 1.21.0 and Wrangler 4.173.1. Next.js and Zod were updated for adapter compatibility and security; a patched Terser transitive override is documented in `docs/decisions.md`.

## Worker build and preview

```sh
npm run typecheck
npm test
npm run build
npm run build:worker
npm run check:worker-bundle
npm run preview:worker
# In a second terminal:
npm run test:worker
```

`npm run preview` builds and starts local workerd in one command. It uses git-ignored `.dev.vars` (template: `.dev.vars.example`). A local `.dev.vars` was prepared from the existing Gemini configuration without changing `.env`. Public `NEXT_PUBLIC_*` configuration must also be present at build time. Never put Gemini or YouTube keys in public variables.

Every Worker build sanitises OpenNext's generated environment module, removes generated dotenv copies and scans the entire output for embedded API credentials. Keep these build gates in place; run the repository scripts rather than invoking the adapter build directly.

Production builds always select Supabase persistence, including `npm run start`. Local workerd therefore checks the production architecture, not SQLite. It requires the Supabase publishable key, applied migrations and a signed-in session to generate content. Authentication clients and cookie refresh are ready; sign-in UI is intentionally deferred. Without those settings preview still renders the existing public UI and safely rejects generation. Set `PERSISTENCE_BACKEND=supabase` to exercise the same persistence in ordinary development once authentication is connected.

After explicit approval, `npm run deploy` builds and deploys Worker `feynman-study`. No custom domain route or account identifier is configured, so DNS and unrelated Workers remain untouched. See [deployment instructions](docs/deployment.md).

## Persistence and privacy

`src/lib/server/persistence.ts` is the asynchronous boundary. Development selects `trace-store.ts` (SQLite and optional private PDF artifacts). Production selects `trace-supabase.ts`, saves user-owned sessions, confirmed profiles and generated learning outputs, and keeps only sanitised operational metadata. The production bundle check rejects local SQLite code. Raw provider JSON, prompts, resume files and provider error bodies are not persisted in production.

The migration under `supabase/migrations/` creates `learning_sessions`, `generation_runs` and `learning_artifacts`, with ownership, RLS, foreign keys, explicit grants, timestamps and atomic output/status persistence. No secret/service-role Supabase credential is required. These user-owned operational records are not a tamper-proof billing ledger. Hosted migrations have NOT been applied.

The existing interactive state and progress remain in React memory. Refresh restoration, saved exercise notes and durable progress UI are future product work. JSON course export remains available.

## API integrations

Gemini integration, prompts, structured Zod contracts, schedule constraints, bounded provider timeout and one course correction attempt are preserved. The configured model remains `gemini-3.8-flash`; other models require quality/schema evaluation first. Provider response buffering is capped at 2 MB; uploads remain capped at 3 MB.

`src/lib/server/youtube.ts` provides bounded embeddable video search and batched full public video metadata retrieval, with response validation, timeouts and safe errors. It exposes no public endpoint or recommendation UI, and does not store/cache metadata. Future metadata persistence must implement refresh/deletion within YouTube policy deadlines. Future playback uses official embeds, chapter timestamps come from creator descriptions, and Gemini text models rank existing candidates. Full-video analysis stays disabled.

## Additional checks

```sh
npm run check:secrets
npm run test:rls          # Disposable LOCAL PostgreSQL, never hosted Supabase
npm run smoke:integrations # One tiny Gemini request; one YouTube search+batch if configured
npm run probe:worker     # Isolated synthetic workerd benchmark on port 8788
```

RLS tests require local PostgreSQL binaries; set `PG_TEST_BIN` if they are not at `/opt/homebrew/opt/postgresql@17/bin`. The probe uses fictional fixtures and mocked Supabase authentication; fetch http://127.0.0.1:8788 to collect measurements. It is never included in the deployed application. Integration smoke tests consume real API quota only when corresponding keys are configured. Automated unit tests never call paid providers.

## Readiness

Ready for continued local development. Not ready for public signup or production release: authentication UI, hosted migration approval, real authenticated Supabase verification, shared abuse/cost controls and production CPU/memory measurement remain outstanding. Workers Free allows 10 ms CPU and 128 MB memory; local preview does not enforce or prove those limits. Synchronous network wait does not itself count as CPU. The 3 MB PDF synthetic probe took about 11 ms elapsed locally, so Free-plan suitability needs explicit validation before beta. No plan upgrade has been made.

See [architecture](docs/architecture.md), [infrastructure](docs/infrastructure.md), [decisions](docs/decisions.md), [verification](docs/verification.md) and [roadmap](docs/roadmap.md). Feynman.study is not affiliated with or endorsed by Richard Feynman or his estate.
