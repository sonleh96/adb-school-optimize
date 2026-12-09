# API security boundary

## Who may read

Production runs with `AUTH_REQUIRED=true`, as ADB asked on 2026-12-09.
With `AUTH_REQUIRED` unset, as from 2026-12-08 to 2026-12-09, every `/api/v1` route answers anyone, school names, locations and inputs included.
Every route but one accepts only GET and writes nothing.
The one is `POST /api/v1/submissions`, described below.
The database stays closed to everyone but the API (see `security-baseline.md`).
The API has no rate limit of its own for reads.

With `AUTH_REQUIRED=true`, every `/api/v1` route needs an allowlisted Supabase token.
The API then refuses to start without `SUPABASE_URL` and an allowlist.
[The release runbook](release-runbook.md#turn-sign-in-off) has the steps for both directions.

## What anyone may write

`POST /api/v1/submissions` stores a school a reader sends to the research team, with the reader's name, email and organisation.
It is public when the reads are, and needs an allowlisted token when they do.
It answers 503 unless `SUBMISSIONS_ENABLED=true`.

- **It adds one row and nothing else.** The table is `school_submissions`, apart from every table the study reads. No route reads, lists, changes or deletes a submission, and the answer holds only the id and the time.
- **It is capped in the database.** One email address can send 20 an hour and everyone together 300 in 24 hours (`SUBMISSIONS_MAX_PER_EMAIL_PER_HOUR`, `SUBMISSIONS_MAX_PER_DAY`). Every insert takes one lock, so requests at once cannot pass a cap. A request over a cap, or a repeat of a stored one, is answered without it.
- **Someone can use up the daily cap.** The email address is not checked, so a script that makes up addresses can fill the day's 300 and stop everyone else's submissions for up to a day. The web app then offers the reader their own email instead. The rows can be deleted, which frees the cap, and the switch turns the route off.
- **Someone can use up one address's hour, and learn how active it is.** Nothing proves an address is the sender's. A stranger who sends under someone else's address until the 429 comes learns how many that address sent in the last hour, and stops it from sending more until the hour has passed. Each try that gets through is a stored row. The 429 is the same for both caps, which hides nothing from someone who tries another address next.
- **A flood does not slow the reads.** Each instance works on two submissions at a time, in threads of their own, and lets 20 more wait up to 5 seconds without a connection or a thread. The rest get 503 `submissions_busy` at once (`app/submission_queue.py`), real senders and repeats of a stored submission among them. Nothing is stored twice, and the web app offers Try again and the reader's own email.
- **A stuck or frozen instance does not stop the others for long.** A wait for the lock ends after 3 seconds and a slow statement after 5. The server ends a session that sits idle in its transaction for 5 seconds, which frees the lock.
- **The body is bounded and strict.** At most 8 KB is read, JSON only, and unknown fields and wrong types are refused. A text must have a character that shows, and may not hold control characters or the characters that change the direction of text. The table repeats the model's checks.
- **Personal details stay out of logs and errors.** The route does not use the shared validation handler, which answers with the refused value. A refusal names the field, and a database error gives only its class. Postgres writes a row its checks refuse to its own log in full, so the API lets nothing through that the table would refuse, and tidies a study record's name and place to fit. A wrong value typed in the Supabase table editor is logged that way too.
- **Another site cannot use it from a reader's browser.** CORS allows only GET and OPTIONS, and a body that is not `application/json` is refused. The web app posts to its own origin, and Next passes the request on.
- **The sender is not identified.** Nothing checks that the name, email or organisation is true, and no IP address or browser name is stored. Treat a row as a claim to check.

## Threat model

The browser, bearer token, origin headers, route parameters, and request IDs are untrusted.
The assets to protect are the integrity of the stored screening runs, the database credentials, and the names and email addresses in `school_submissions`.
With sign-in on, the runs and their exports are confidential too.

The controls address the primary abuse cases:

- with sign-in on, spoofed users are rejected by issuer, audience, signature, expiry, subject, and email-allowlist checks;
- cross-origin browser calls are limited to configured application origins and headers;
- request IDs and structured logs support tracing without logging tokens or bodies;
- all `/api/v1` routers share the same authentication dependency, so one switch opens or closes them together, and health endpoints are always public.

With sign-in on, the frontend keeps the Supabase session in cookies that are not HTTP-only (see `authentication.md`).
Short-lived access tokens are delivered from a same-origin, no-store endpoint into memory for direct JSON API calls.
The browser sends the token in an Authorization header, never in a URL.
