# Frontend authentication

Sign-in is optional, and production is meant to run without it: on 2026-12-08 the owner decided that the list, the charts and their data are open to everyone.
`AUTH_REQUIRED` turns it on or off, on the web and the API; [the release runbook](release-runbook.md#turn-sign-in-off) has the steps.

With sign-in on, RISE-PNG signs readers in with a 6-digit code that Supabase emails them, and checks the email allowlist before sending a code and again once the code is checked.
The browser does not receive the Supabase key.

## While sign-in is off

The proxy (`apps/web/proxy.ts`) lets every page through and sets a cookie, `rise-sign-in=off`, so the pages' scripts skip asking for a token.
`/sign-in` and `/auth/callback` send the reader on to the safe `next` path in their address, or to `/screening`, so an old bookmark or emailed link still leads somewhere.
`/auth/token` and `/auth/user` answer that sign-in is not required.
`/auth/sign-out` still ends a session, for a page opened before the switch.
Session cookies from before do no harm: the proxy and the API answer without reading them.

The app makes no sign-in call to Supabase, so "Allow new users to sign up" can be off.
Turn it back on before turning sign-in on.

Accounts from 2026-12-01 to 2026-12-08 stay in Supabase until someone deletes them.
The privacy page says readers can ask for that.
To do it, delete the user under Authentication, Users in the Supabase dashboard.

## Local development

Set `AUTH_REQUIRED=false` for the simplest local setup.
To exercise protected-route behavior locally, set `AUTH_REQUIRED=true`, configure Supabase, and set `AUTH_BYPASS_LOCAL=false`.
`AUTH_BYPASS_LOCAL=true` is ignored in production builds.

## A deployment with sign-in on

Set the following server-side variables:

- `AUTH_REQUIRED=true`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`, the project's publishable key (`sb_publishable_...`) or its legacy anon key
- `AUTH_SITE_URL` to the canonical application origin
- one or both of `AUTH_ALLOWED_EMAIL_DOMAINS` and `AUTH_ALLOWED_EMAILS`

Do not expose the Supabase service-role key or use it for sign-in.

Application routes redirect unauthenticated users to `/sign-in`.
`/`, `/method`, `/guide`, `/technical-guide.pdf`, `/changes`, `/about`, `/privacy`, `/sign-in`, `/auth/callback`, `/healthz`, `/robots.txt`, the manifest, the root icons and static Next.js assets remain public.
A request from a page's script, to `/auth/token`, `/auth/user` or `/api/v1/*` on this origin, gets a 401 with the API's error body instead of a redirect.
A redirect would hand the script the sign-in page's HTML, and the workspace would report a broken answer instead of an ended session.

The browser never talks to Supabase.
The sign-in form posts to a server action, which asks Supabase to email a code, and a second form posts the code, which the server checks with Supabase.
The address goes from the first step to the second in an HTTP-only cookie that only `/sign-in` reads, so it stays out of the address bar and the logs.
The session lives in cookies with the defaults of `@supabase/ssr`, which are not HTTP-only: a script on the page could read them.
So the content security policy needs no Supabase origin in `connect-src`.

## Supabase project settings

These live in the Supabase dashboard of the project, under Authentication.

**URL configuration.**
Set the Site URL to the production origin, `https://adb-school-optimize.vercel.app`.
Add `https://adb-school-optimize.vercel.app/auth/callback**` to the redirect URLs, plus `https://adb-school-optimize-*-sonleh96s-projects.vercel.app/auth/callback**` for previews.
The `**` keeps the `?next=` query the callback carries.
When a redirect is not on the list, Supabase sends the link to the Site URL instead, and a new project's Site URL is `http://localhost:3000`.

**Sign-ups stay on while sign-in is on.**
The web calls `signInWithOtp` without `shouldCreateUser: false`, so a first sign-in creates the Supabase user.
With "Allow new users to sign up" off, an allowlisted reader who was never invited gets a delivery error, and every reader would need an invite first.
Leaving sign-ups on is safe only while "Confirm email" stays on.
The publishable key is public, so anyone can call Supabase's sign-up endpoint directly with any address and a password, skipping the app's allowlist check before a link is sent.
The web and the API check the allowlist again on every session, but they trust the token's email without checking that it was confirmed.
With "Confirm email" on, a direct sign-up as someone@adb.org gets no session until the code or link sent to that mailbox is used, so only someone who reads that adb.org mailbox gets in.
With it off, the same sign-up returns a session that passes both allowlists.
Check that "Confirm email" is on before turning sign-in on, and never turn it off while sign-ups are on.
A first sign-in gets Supabase's "Confirm signup" email, and later ones get the "Magic link" email; the page checks either one's code the same way.

**Custom SMTP is required.**
Supabase's built-in sender allows two emails an hour for the whole project, and Supabase documents that it delivers only to members of the project's organization.
On 2026-11-30 a link request for an address outside the organization still returned success, so the sign-in page said "We have emailed you a link" whether or not anything arrived.
Configure a custom SMTP sender before readers depend on sign-in, then raise "Rate limit for sending emails" to what the readers need.
Turn off link tracking in the SMTP provider, so the sender does not add links of its own to the email.

**The emails carry a code, not a link.**
Mail filters at large organizations open every link in an email before the reader does, and a sign-in link works once.
On 2026-12-01 adb.org's filter opened the first sign-in link 39 seconds after it was sent, so the reader never saw a working link.
A filter cannot type a code, so the emails carry only the code.
Under Authentication, Emails, set both the "Confirm signup" and the "Magic link" templates to `infra/supabase/supabase/templates/sign-in-code.html`, with the subject "Your RISE-PNG sign-in code".
Under Authentication, Sign In / Providers, Email, set "Email OTP Length" to 6 and "Email OTP Expiration" to 900 seconds, which the page's words assume.
Until the templates are set, Supabase sends links, and `/auth/callback` still signs a reader in from one.

**One email a minute per address.**
Supabase refuses a second email to the same address within a minute.
The first code still works then, so the page goes on to the code step and says a code was sent in the last minute.
The button turns off and says it is sending while the email goes out, so a second click cannot ask twice.

**Code checks share one limit.**
Supabase allows 30 code checks per 5 minutes from one IP address, and every check the page makes comes from the web server's address, not the reader's.
So readers share the limit, and anyone who posts 30 wrong codes to the page locks every reader out of checking a code for up to 5 minutes.
The page then says it could not check the code and to try again in a minute, rather than that the code was wrong.
Raise "Rate limit for token verifications" under Authentication, Rate Limits if many readers sign in at once.

**Guessing codes.**
The publishable key is public, so anyone can also send guesses straight to Supabase, from as many addresses as they have, each with its own 30 per 5 minutes.
A code lasts 15 minutes, which keeps the guesses one code can take small, and a new code replaces the last.
A 6-digit code is what Supabase offers by default; "Email OTP Length" can go up to 10 if guessing becomes a concern.

## Testing sign-in locally

`infra/supabase/supabase/config.toml` sets up a local Supabase Auth as production is: "Confirm email" on, one email a minute per address, and the code templates.
Its mail catcher keeps every email, and `apps/web/e2e/sign-in-code.spec.ts` reads the code from it and signs in.
From the repository root:

```bash
supabase start --workdir infra/supabase
cd apps/web
npm run build:ci-browser
SIGN_IN_TEST_SUPABASE_URL=http://127.0.0.1:54321 \
SIGN_IN_TEST_SUPABASE_ANON_KEY=<ANON_KEY from supabase status> \
SIGN_IN_TEST_MAIL_URL=http://127.0.0.1:54324 \
npx playwright test e2e/sign-in-code.spec.ts
cd ../.. && supabase stop --no-backup --workdir infra/supabase
```

Without those variables the spec skips, as it does on CI.
