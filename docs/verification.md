# Verification record

## Baseline before migration

- Git: clean main at 1bd4644; origin already https://github.com/ankur-helak/feynman.study.git. No remote change required. No commit, push or history rewrite.
- npm ci, typecheck, 37 deterministic tests and Next.js 16.2.12 production build passed.
- Baseline npm audit: five advisories (one critical, four high), including Next.js and Zod. Upgrades are documented in decisions.md.
- Existing local configuration: GEMINI_API_KEY and GEMINI_MODEL populated. Public Supabase key and YouTube key absent. Values were not printed.

## Migration checks

Final results: clean `npm ci`, typecheck, all 45 unit tests, local PostgreSQL RLS tests, secret scan, standard production build (via OpenNext), Worker build, SQLite bundle exclusion and final workerd HTTP smoke all PASS. The final clean install reports zero npm audit vulnerabilities. Ordinary `npm run dev` rendering and PDF consent rejection also pass without Supabase credentials. The final Worker build also passes the private environment/defaults and all-artifact credential checks.

- Expanded unit tests cover existing route/provider contracts, schedules, privacy opt-ins, production auth rejection and mocked YouTube requests/errors. No paid calls in unit tests.
- Disposable local PostgreSQL verifies SQL execution, anonymous denial, ownership enforcement, atomic output/status storage, cross-user reads/writes/linkage and deletion cascades. It uses a minimal auth.uid fixture, not hosted Supabase.
- Standard Next production build is also run by OpenNext. The final generated Worker executable bundle is scanned for SQLite/local trace-store code.
- Local workerd smoke checks cover public rendering/branding, debug route denial, generation/session auth/config rejection and no-store API responses. Missing credentials prevent real authenticated Worker integration; that limitation is intentional and reported.
- Live Gemini structured JSON smoke: PASS with existing model/key; one request, 13 input tokens and 5 output tokens, estimated USD 0.0000285. No resume was submitted. YouTube and Supabase live smoke: SKIPPED because their keys are missing locally.
- Synthetic isolated workerd probe: 3 MB PDF buffering/base64 about 11 ms, JSON/Zod 2–3 ms, mocked Supabase getUser 1 ms. No real external service calls. Elapsed timings are not production CPU or memory measurements.
- The initial alias approach failed bundle isolation; fixed with the explicit persistence module. The initial compatibility date was rejected as in the future relative to UTC; fixed to 2026-12-12. An all-artifact credential scan caught OpenNext's copied dotenv defaults; fixed with mandatory build sanitisation and regression tests. No affected artifact was committed or deployed. These were migration failures, not baseline failures.

Hosted migrations, real two-user Auth/PostgREST integration, real YouTube access, production CPU/memory measurement and remote deployment remain untested/unapplied. See deployment.md for the manual gates. No claim of public-production readiness is made.
