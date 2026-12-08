# RISE-PNG Security Baseline

Status: Sprint 0 containment baseline.

Date: 2026-08-09.

## Supported access path

The browser calls the FastAPI service hosted on Cloud Run.

The Supabase Data API is not a product interface and must remain inaccessible to `anon` and `authenticated` roles.

No Supabase service-role key or database credential may be exposed through a `NEXT_PUBLIC_` environment variable or otherwise shipped to the browser.

## Database controls

All tables in the exposed `public` schema have Row Level Security enabled.

The `anon` and `authenticated` roles have no table or view privileges during the containment period.

Default privileges are revoked so newly created public tables, sequences, and functions are not exposed automatically.

The tracked deployment SQL is [infra/sql/002_security_lockdown.sql](../infra/sql/002_security_lockdown.sql).

## API controls

The API serves only GET requests, and the screening routes read stored runs.
It has no endpoint that writes data.

The data the API serves is public by the owner's decision of 2026-12-08, so production is meant to run without sign-in.

With `AUTH_REQUIRED=true`, every `/api/v1` route checks the Supabase JWT and the email allowlist.

Opening the API changes none of the database controls above.

## Operational rules

Supabase sign-ups follow the sign-in switch.
With sign-in on they must be on, because a reader's first code request creates the account, and "Confirm email" must stay on with them ([Frontend authentication](authentication.md) says why).
With sign-in off nothing needs them, and they can be off.
Either way an account alone reads nothing from the database, because the `authenticated` role has no privileges.

Production changes require a recent backup, a recorded migration, negative access tests, and a rollback plan.

Database credentials must use the least-privileged role that supports the required server-side operations.

The current owner-level FastAPI database connection is a known follow-up and must be replaced before operational launch.

## Verification checklist

- Confirm RLS is enabled on every public table.
- Confirm `anon` and `authenticated` have no table or view privileges.
- Confirm unauthenticated Data API reads and writes are denied.
- Confirm the security advisor reports no RLS-disabled or security-definer-view errors.
- Confirm FastAPI reads still work through its server-side connection.
- Confirm "Confirm email" is on in Supabase Auth whenever sign-ups are on.
- Confirm no private Supabase credential is present in browser-visible environment variables.

