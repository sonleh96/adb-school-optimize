# Frontend authentication

RISE-PNG uses Supabase email magic links and validates the email allowlist before sending a link and again after session exchange.
The browser does not receive the Supabase key.

## Local development

Set `AUTH_REQUIRED=false` for the simplest local setup.
To exercise protected-route behavior locally, set `AUTH_REQUIRED=true`, configure Supabase, and set `AUTH_BYPASS_LOCAL=false`.
`AUTH_BYPASS_LOCAL=true` is ignored in production builds.

## Configured deployment

Set the following server-side variables:

- `AUTH_REQUIRED=true`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`, the project's publishable key (`sb_publishable_...`) or its legacy anon key
- `AUTH_SITE_URL` to the canonical application origin
- one or both of `AUTH_ALLOWED_EMAIL_DOMAINS` and `AUTH_ALLOWED_EMAILS`

Do not expose the Supabase service-role key or use it for sign-in.

Application routes redirect unauthenticated users to `/sign-in`.
`/`, `/sign-in`, `/auth/callback`, `/healthz`, `/robots.txt`, the manifest, the root icons and static Next.js assets remain public.
A request from a page's script, to `/auth/token`, `/auth/user` or `/api/v1/*` on this origin, gets a 401 with the API's error body instead of a redirect.
A redirect would hand the script the sign-in page's HTML, and the workspace would report a broken answer instead of an ended session.

The browser never talks to Supabase.
The sign-in form posts to a server action, the callback exchanges the code on the server, and the session lives in HTTP-only cookies.
So the content security policy needs no Supabase origin in `connect-src`.

## Supabase project settings

These live in the Supabase dashboard of the project, under Authentication.

**URL configuration.**
Set the Site URL to the production origin, `https://adb-school-optimize.vercel.app`.
Add `https://adb-school-optimize.vercel.app/auth/callback**` to the redirect URLs, plus `https://adb-school-optimize-*-sonleh96s-projects.vercel.app/auth/callback**` for previews.
The `**` keeps the `?next=` query the callback carries.
When a redirect is not on the list, Supabase sends the link to the Site URL instead, and a new project's Site URL is `http://localhost:3000`.

**Sign-ups stay on.**
The web calls `signInWithOtp` without `shouldCreateUser: false`, so a first sign-in creates the Supabase user.
With "Allow new users to sign up" off, an allowlisted reader who was never invited gets a delivery error, and every reader would need an invite first.
Leaving sign-ups on is safe here because the server action checks the allowlist before it asks Supabase for a link, the key never reaches the browser, and the web and the API both check the allowlist again on every session.
A first sign-in gets Supabase's "Confirm signup" email, and later ones get the "Magic link" email; both links work.

**Custom SMTP is required.**
Supabase's built-in sender allows two emails an hour for the whole project, and Supabase documents that it delivers only to members of the project's organization.
On 2026-11-30 a link request for an address outside the organization still returned success, so the sign-in page said "We have emailed you a link" whether or not anything arrived.
Configure a custom SMTP sender before readers depend on sign-in, then raise "Rate limit for sending emails" to what the readers need.
Turn off link tracking in the SMTP provider, since a rewritten link no longer verifies.

**Link scanners.**
Mail filters at large organizations sometimes open every link in an email before the reader does.
A sign-in link works once, so a scanner that opens it leaves the reader an expired link.
If adb.org readers report that their link has expired on first click, that is the likely cause, and the fix is an email template whose link opens a page with a button rather than signing in on the first GET.
