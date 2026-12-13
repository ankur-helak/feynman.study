# Deployment and manual configuration

The hosted Supabase foundation is recorded in the [verification follow-up](verification-2026-12-13.md#hosted-follow-up--foundation-verified). Obtain approval before additional hosted migrations, pushes, domain changes or deployment.

## 1. Local credentials

Keep the existing `.env`. Add missing values to git-ignored `.env.local` for ordinary Next development and `.dev.vars` for Worker preview. Templates contain names only. NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is the Supabase project's publishable key, not a secret/service-role key. YOUTUBE_API_KEY is server-only; keep its YouTube API restriction. Existing Gemini credentials/model are preserved in `.env` and copied to local `.dev.vars` only if that file did not already exist.

Build public settings are inlined by Next. Ensure NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are available to the build, not just Worker runtime. For production use NEXT_PUBLIC_APP_URL=https://feynman.study. Do not prefix private API keys with NEXT_PUBLIC_.

## 2. Supabase schema (approval required)

The foundation migration was applied in the hosted SQL Editor. Follow the [ledger reconciliation](signed-in-journey.md#reconcile-the-hosted-foundation-ledger) before considering another hosted migration. Run `npm run test:rls` to verify both migrations in disposable local PostgreSQL.

No Storage bucket is needed. No secret/service-role Supabase key is required. Deleting an auth user cascades their learning data. Users can delete their own session records through the Data API; a deletion UI and account deletion flow are future work.

## 3. Authentication foundation

The app uses Supabase Auth email/password, per-request identity verification, and cookie refresh. Follow the [signed-in journey guide](signed-in-journey.md) for exact invite and recovery links, local Worker setup, and cross-browser verification.

## 4. Build and local Worker runtime

```sh
npm ci
npm run typecheck
npm test
npm run build                 # Standard Next production build
npm run build:worker          # Includes next build; creates .open-next
npm run check:worker-bundle
npm run preview:worker        # No deployment, local workerd on :8787
# Second terminal
npm run test:worker
```

`npm run preview` combines Worker build and preview. `.dev.vars` supplies local secrets. Missing Supabase configuration returns a safe 503; configured-but-signed-out requests return 401. Debug routes return 404 even on loopback because this is a production build. Local `npm run dev` remains the working resume flow without needing auth UI.

Always use the repository's Worker build script: it scrubs private defaults from OpenNext's generated environment module, removes generated dotenv copies and rejects embedded API credentials. This preserves local source environment files. Preview/deployment receive keys exclusively from `.dev.vars`/Worker secrets; bypassing the script can reintroduce OpenNext's default dotenv copying behaviour.

## 5. Cloudflare configuration and deployment (approval required)

`wrangler.jsonc` names only `feynman-study`, has compatibility date 2026-12-12, nodejs_compat, static ASSETS and sampled observability. No account identifier, custom domain or routes are configured. This avoids assuming account selection or changing the unrelated website. Deployment uses workers.dev first; a custom domain is a separate approved step.

After approval, authenticate Wrangler and check the selected account contains the intended Worker. Configure private credentials through interactive prompts (never command-line literal values):

```sh
npx wrangler login
npx wrangler whoami
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put YOUTUBE_API_KEY
# The publishable key is public but this is a convenient runtime configuration path.
npx wrangler secret put NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
NEXT_PUBLIC_APP_URL=https://feynman.study npm run deploy
```

Provide NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY at build time as well through `.env.local` or the CI build environment. Wrangler vars already contain the public Supabase URL, production app URL and baseline Gemini model. If using Cloudflare Workers Builds later, configure public build variables and private runtime secrets separately; never add raw secrets to the repository. Do not connect or alter the unrelated site's build/DNS settings. No git push or remote deployment was performed here.

## 6. Free-plan acceptance gate

[Workers limits](https://developers.cloudflare.com/workers/platform/limits/) currently specify 10 ms CPU, 128 MB memory and 50 subrequests per Free request. Network waiting does not count as CPU. Next route maxDuration is not a Workers CPU setting. Gemini timeouts remain 180 seconds, or 110 seconds per course attempt with at most two attempts.

The synthetic local 3 MB PDF buffer/base64 test took about 11 ms elapsed; JSON/Zod about 2–3 ms and mocked auth about 1 ms. These are not metered CPU or peak-memory measurements, and the probe excludes real SSR/auth/network responses. Do not declare the Free plan sufficient based on them. Local preview and dry-run compilation do not enforce production CPU limits.

Before private beta, in an explicitly approved deployment, measure representative SSR, real session refresh, 3 MB upload and worst-case structured output processing using Cloudflare metrics. Check exceededCpu errors and memory failures. Reduce payload/work where practical; if reliably over the 10 ms CPU allowance, the smallest likely hosting change is Workers Paid for the SAME Worker, subject to owner approval. Queues/Workflows do not automatically solve request CPU overhead. Do not upgrade automatically.

Before inviting users, complete authenticated end-to-end checks, shared per-user/global cost limits, idempotency and duplicate-generation locks. The retained per-process guard is a local throttle, not a production abuse-control system.
