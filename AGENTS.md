# Feynman.study repository instructions

- Product: Feynman.study, https://feynman.study. Tagline: Learn faster. Understand deeper. Get ahead. No affiliation/endorsement claims or guaranteed outcomes.
- Preserve the resume → profile review → scheduled course → lesson → quiz/export journey. The signed-in journey includes authentication, My Courses and saved progress. Add learning capabilities only when requested.
- Retain Next.js App Router, React/TypeScript, native CSS, Phosphor, Zod, Gemini REST integration and Node/tsx tests. Do not introduce Tailwind, Hono, a separate backend, LangChain or another database provider.
- Hosting is Cloudflare Workers (`feynman-study`) through OpenNext. Keep ordinary `npm run dev`. Retain the explicit production/local import boundary in `src/lib/server/persistence.ts`; never statically import the SQLite store from application handlers or Gemini.
- Supabase PostgreSQL/Auth is the production source of truth. Use per-request cookie clients and server-verified identity. Query with the user's JWT so RLS applies. Never trust a browser-supplied user ID. No service-role credential is currently required.
- SQL migrations must have RLS, explicit grants, owner-scoped relations, timestamps and appropriate indexes. Run local RLS tests. Operational usage records are currently user-owned diagnostics, NOT trusted billing accounting; implement a restricted trusted write path before cost enforcement/billing.
- Preserve AI structured outputs, Zod validation, prompts, schedule invariants, cost estimation, failed-attempt usage and the single scheduling correction retry. The default model stays `gemini-3.8-flash` until another model is evaluated.
- YouTube discovery uses YouTube Data API v3. Initial timestamp extraction will use creator chapters; relevance ranking will use Gemini text models. Playback will use official YouTube embeds. Full-video AI analysis is disabled. No Exa, SerpApi, Filmot, Supadata or extra search services.
- The reusable YouTube client is backend-only, uncached and not exposed by a product endpoint yet. Add authentication/shared quotas and metadata lifecycle controls before exposing discovery.
- No production raw prompts, provider responses, resume bytes, filenames, tokens or API keys in logs. Local raw tracing requires `ENABLE_DEBUG_TRACING=true`; PDF retention separately requires `ENABLE_LOCAL_RESUME_RETENTION=true`. Production always rejects debug routes.
- Never read secret values into tool output. Never commit `.env*` other than examples, `.dev.vars`, `.data`, PDFs, database files or raw traces. Preserve populated environment files. Public Supabase configuration is build-time configuration; Gemini/YouTube keys stay server-only.
- Push code only when explicitly requested. Origin already points to the requested GitHub repository. Preserve history and user work.
- Verify relevant changes using `npm run typecheck`, `npm test`, `npm run build`, `npm run build:worker`, `npm run check:worker-bundle`, `npm run check:secrets`, `npm run test:rls`, and local Worker preview/`npm run test:worker`. Live smoke checks consume quota; deterministic unit tests must mock providers.
- Local preview timings are not metered production CPU or proof of Workers Free suitability. See `docs/verification.md` and `docs/deployment.md` before making readiness claims.

## Development and manual operations

- The agent owns application code, migration and configuration files, automated testing, local build verification, debugging, deployment configuration and technical documentation.
- The user owns external services and accounts, Supabase dashboard and hosted database work (including migration-ledger repair and migration application), credentials, Cloudflare configuration, manual browser acceptance testing and production deployment. Hand these actions to the user.
- For every manual action, give the exact step, dashboard link or terminal command, expected result, verification step, and whether it blocks further development. Continue independent development and automated verification while manual work is pending.
- Keep local automated checks separate from manual acceptance. Report which checks ran and what remains unverified.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
