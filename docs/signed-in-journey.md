# Signed-in learning journey setup and verification

Use a disposable local Supabase stack to run the complete journey with real Auth accounts and local Cloudflare Workers. The progress migration in this branch is for local verification. The hosted project still needs its foundation migration ledger reconciled before any subsequent hosted migration is considered.

## Manual checklist

Complete these steps in order. The local acceptance steps can also run while hosted ledger access is pending.

| Step | Action and location | Expected result and verification | Blocks |
| --- | --- | --- | --- |
| 1 | Run the [hosted ledger commands below](#reconcile-the-hosted-foundation-ledger) for `feynman-study`. Repair version `202612130001` only if it is missing from Remote. | Re-list migrations. `202612130001` appears in both columns. | Future hosted migrations. Local development can continue. |
| 2 | Use the [local setup commands below](#set-up-a-disposable-local-stack). Configure email/password, disable self-registration and anonymous sign-ins, install the two email templates, run `supabase start`, and set the local Worker environment. | `supabase migration list` shows both versions applied locally. Studio and Mailpit open, and `npm run test:worker` passes against the local preview. | Manual acceptance. Coding and automated checks can continue. |
| 3 | In local Studio **Authentication → Users → Add user**, invite two disposable users. Open their emails in local Mailpit and set passwords in separate browser profiles. | Both users reach an empty **My Courses** dashboard. | Remaining manual acceptance. |
| 4 | In the [two-user walkthrough](#verify-with-two-real-local-auth-users), generate a course as A, save a note, submit a quiz, and mark a non-default lesson complete. Close the browser and sign in again in a fresh profile. | **Continue Learning** restores the exact lesson, content, note, quiz result, and completed state. B sees no course. A's course link and progress write return 404 for B. | Acceptance. Production safeguards development can continue. |
| 5 | Use the [same walkthrough](#verify-with-two-real-local-auth-users) to check access-token refresh, expired-session rejection, sign-out, and password reset through Mailpit. | A valid refresh keeps access. An expired session requires sign-in. The old password and used reset link fail. The new password works and progress remains. | Acceptance. Production safeguards development can continue. |
| 6 | After local acceptance and when the release is authorized, configure hosted Auth in [the Supabase dashboard](https://supabase.com/dashboard/project/cmxzojwgwofbfzuuywki/auth/users), including email/password, invite-only access, the production Site URL and redirect URL, the two templates below, and custom SMTP. Once the ledger is reconciled, apply the reviewed progress migration with the approved hosted migration workflow. | The [CLI migration list](#reconcile-the-hosted-foundation-ledger) shows both versions in Remote. An approved hosted test environment can deliver invitations and reset emails to test recipients. | Hosted release. Development can continue. |

Cloudflare bindings, secrets, and deployment are later owner-operated release steps. Use the [Cloudflare deployment section](deployment.md#5-cloudflare-configuration-and-deployment-approval-required) after production safeguards and manual acceptance are complete.

## Reconcile the hosted foundation ledger

Run these from the repository root with the Supabase CLI and access to the existing `feynman-study` project. Sign in with `supabase login` if prompted. Current CLIs support `--remote`; on an older CLI use `supabase link --project-ref cmxzojwgwofbfzuuywki` and replace the `--remote=…` flag with `--linked`.

```sh
supabase migration list --remote=cmxzojwgwofbfzuuywki
```

If `202612130001` already appears in both columns, the foundation ledger is in sync. If it appears only in **Local**, confirm you are looking at the correct project and that the foundation tables and RPCs from the [hosted verification](verification-2026-12-13.md#hosted-follow-up--foundation-verified) still exist. Then record the previously applied migration in the ledger.

```sh
supabase migration repair 202612130001 --status applied --remote=cmxzojwgwofbfzuuywki
supabase migration list --remote=cmxzojwgwofbfzuuywki
```

Confirm the target in the interactive prompt. The second list should show `202612130001` in both columns and `202612130002` only in Local. If it shows an unexpected hosted migration, stop and capture the version list for review. The repair records the existing migration. Leave the new migration, deployment, and any hosted Auth changes for separate approval. [Supabase migration repair](https://supabase.com/docs/reference/cli/global-flags#supabase-migration-repair)

## Set up a disposable local stack

1. Start Docker and install the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) if needed. From the repo root run `supabase init` if the checkout has no Supabase config. Keep this test configuration local.
2. In the generated config, set the Auth site URL to `http://127.0.0.1:8787`. Add `http://127.0.0.1:8787/auth/confirm` to additional redirect URLs. Keep email confirmation on, disable self-registration and anonymous sign-in, and enable email/password sign-in. The CLI config controls these settings, with exact field names depending on your version. For session tests on this disposable stack, set `auth.jwt_expiry` to `300` and the optional `auth.sessions.timebox` to `15m`. [Local Auth configuration](https://supabase.com/docs/guides/local-development/cli/config)
3. Configure the invite and recovery email templates using the links below. For a TOML config, point `auth.email.template.invite.content_path` and `auth.email.template.recovery.content_path` at local HTML files containing their respective links, and give each a subject. For JSON/JSONC, put the equivalent settings under `auth.email.template`. [Local email template configuration](https://supabase.com/docs/guides/local-development/customizing-email-templates)
4. Run `supabase start`. A new stack applies both repo migrations. On an existing disposable local stack, use `supabase migration up` with the CLI's local target and confirm both versions in `supabase migration list`. Keep project keys and passwords in your terminal and local environment.
5. In `.env.local` and `.dev.vars`, set `NEXT_PUBLIC_APP_URL` to `http://127.0.0.1:8787`, and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from the local stack. Use the local publishable key or the legacy local anon key if that is what your CLI supplies. Preserve a private backup of existing values. Leave Gemini credentials server-side in `.dev.vars`. If you also want to use ordinary Next development with Supabase persistence, set `PERSISTENCE_BACKEND=supabase` in `.env.local`; the production Worker build always uses Supabase.
6. Run `npm run build:worker`, then `npm run preview:worker`. Keep that terminal open. In a second terminal run `npm run test:worker` for the signed-out smoke check.

Invite template:

```html
<a href="{{ .SiteURL }}/auth/confirm#type=invite&amp;token_hash={{ .TokenHash }}">Accept invitation</a>
```

Recovery template:

```html
<a href="{{ .RedirectTo }}#type=recovery&amp;token_hash={{ .TokenHash }}">Reset password</a>
```

Use these direct links. The token stays in the URL fragment on the initial page load and is sent to the app only when the user submits the password form. Disable SMTP click tracking for these templates if you later use a production sender. For hosted operation, use the production Site URL and approved redirect URLs, keep self-registration and anonymous sign-in off, and configure custom SMTP for people outside the Supabase project team. [Auth emails](https://supabase.com/docs/guides/auth/auth-email-templates) · [SMTP restrictions](https://supabase.com/docs/guides/auth/auth-smtp)

## Verify with two real local Auth users

1. Open the Studio URL printed by `supabase start`. In **Authentication → Users → Add user**, invite two disposable email addresses. Open the local Mailpit URL printed by the CLI and accept each invite from a separate browser profile. Set distinct passwords. Verify **My Courses** is empty for both.
2. As user A, choose **New course**, upload a synthetic resume PDF, confirm the profile, and generate a course. These generation calls use your configured Gemini quota. Open a lesson other than the default if the schedule allows. Enter distinctive text, click **Save notes**, and wait for confirmation. Submit the quiz, optionally repeat it to verify attempts append, then click **Mark lesson complete**. In **My Courses**, confirm the completed count increased.
3. Close that browser profile. In a fresh browser or private profile, sign in again as A. Choose **Continue Learning** and verify the exact lesson, generated content, notes, checked answers, quiz score, and completion. Reload the page and verify the same state. If you open a different lesson, verify the cursor updates on the next return.
4. As B, confirm A’s course is absent from **My Courses**. Open the course URL copied from A’s browser and expect a 404. From B’s signed-in browser, inspect the app’s **Save notes** request for B's own course. Reuse the same request for A’s disposable course ID with synthetic content and expect a 404. Return to A’s browser and confirm the original notes remain. The PostgreSQL checks in `npm run test:rls` independently test cross-owner data access and writes.
5. As A, leave the browser idle past the local access-token lifetime but within the session timebox. Reload **My Courses** and verify access still works through cookie refresh. On a fresh session, leave it idle beyond the timebox and one access-token lifetime. Open **My Courses** and expect sign-in. After signing back in, confirm the course and saved progress are still present. If your local Auth config lacks a session timebox, record that true expiry is pending even if sign-out and token refresh pass.
6. As one test user, sign out, request a password reset, use the new link from Mailpit, and set a different password. Verify the old password fails, the new one signs in, and progress remains. Verify that reusing the reset link fails. Restore the original local environment values when finished.
