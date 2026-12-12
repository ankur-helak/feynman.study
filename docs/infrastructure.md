# Infrastructure

Existing services supplied by the owner:

| Service | Configuration |
| --- | --- |
| Domain | feynman.study, registered at GoDaddy |
| DNS | Cloudflare, activated |
| Hosting target | Cloudflare Workers Free; Worker `feynman-study` |
| GitHub | https://github.com/ankur-helak/feynman.study |
| Supabase | `feynman-study`, Sydney, PostgreSQL/Auth, Free |
| Supabase URL | https://cmxzojwgwofbfzuuywki.supabase.co |
| AI | Gemini Developer API |
| Video API | YouTube Data API v3 |

These hosted settings were supplied by the user, not changed by this migration. No Cloudflare account, DNS, existing unrelated site or hosted schema has been modified.

Local `.env` was preserved. `.env.local` supplies non-sensitive app/Supabase URLs. `.dev.vars` was created only because none existed, preserving the Gemini settings for local Worker preview; it is owner-readable and git-ignored. Put the Supabase publishable key and YouTube key into the corresponding local files yourself. Never paste keys into chat or commit them.

Build-time public variables: NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. Production runtime must also receive the Supabase public settings. Server-only production secrets: GEMINI_API_KEY and YOUTUBE_API_KEY, configured with Wrangler secret prompts. GEMINI_MODEL remains configurable. No Supabase secret/service-role key, database password, R2, D1, Redis, vector database or extra provider is needed.

`ENABLE_GEMINI_VIDEO_ANALYSIS=false` records a product decision; there is no full-video code path. `ENABLE_VIDEO_RESOURCES=false` reflects that only the client, not a discovery feature, exists. Production ignores local persistence/retention choices and always uses Supabase without raw resume storage.
