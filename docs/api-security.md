# API security boundary

## Who may read

The API's data is public by the owner's decision of 2026-12-08.
Production is meant to run with `AUTH_REQUIRED` unset, and then every `/api/v1` route answers anyone, school names, locations and inputs included.
The routes accept only GET and write nothing, and the database stays closed to everyone but the API (see `security-baseline.md`).
The API has no rate limit of its own.

With `AUTH_REQUIRED=true`, every `/api/v1` route needs an allowlisted Supabase token.
The API then refuses to start without `SUPABASE_URL` and an allowlist.
[The release runbook](release-runbook.md#turn-sign-in-off) has the steps for both directions.

## Threat model

The browser, bearer token, origin headers, route parameters, and request IDs are untrusted.
The assets to protect are the integrity of the stored screening runs and the database credentials.
With sign-in on, the runs and their exports are confidential too.

The controls address the primary abuse cases:

- with sign-in on, spoofed users are rejected by issuer, audience, signature, expiry, subject, and email-allowlist checks;
- cross-origin browser calls are limited to configured application origins and headers;
- request IDs and structured logs support tracing without logging tokens or bodies;
- all `/api/v1` routers share the same authentication dependency, so one switch opens or closes them together, and health endpoints are always public.

With sign-in on, the frontend keeps the Supabase session in cookies that are not HTTP-only (see `authentication.md`).
Short-lived access tokens are delivered from a same-origin, no-store endpoint into memory for direct JSON API calls.
The browser sends the token in an Authorization header, never in a URL.
