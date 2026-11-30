# RISE-PNG release runbook

This runbook covers local verification, production releases, rollback, and the first-hour performance check for RISE-PNG.
Sign-in is off in production (`AUTH_REQUIRED` is unset on Cloud Run and Vercel).
The steps that apply only with sign-in on say so.

## Release gates

Do not deploy while any required GitHub check is red.

The merge gate includes:

- frontend lint, formatting, type checking, Vitest, production audit at critical severity, production build, analyzer output, and gzip bundle budgets;
- Playwright tests of sign-in, the screening workspace, and the check that leaving the workspace releases its WebGL context;
- desktop Lighthouse performance of at least 95 and accessibility of 100 for the homepage, and of at least 90 and 95 for the workspace and the sign-in page;
- API and scoring Ruff checks and pytest suites;
- a clean API Docker build.

The workspace's initial JavaScript budget is 230 KiB gzip: every chunk the prerendered `/screening` names, measured on the `npm run build` output.
The homepage's is 138 KiB gzip, measured the same way on `/`, which loads only the framework's own script.
The map's chunks load later and must stay out of it.
The WebGL regression test must keep exactly one context alive across repeated visits to the workspace.

## Local verification

1. Copy the documented frontend and API environment examples without committing secrets.
2. Keep `AUTH_REQUIRED=false` or use the documented non-production bypass for contributor work.
3. Run `npm ci`, `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm run build` in `apps/web`.
4. Run `npm run bundle:check`, `npm run test:e2e`, and `npm run lighthouse`.
5. Treat the browser commands as self-contained gates because each compiles a production build against the deterministic local fixture API before launching it.
6. Run Ruff and both Python test suites using the commands in `.github/workflows/ci.yml`.
7. Confirm no server remains on ports 3000, 3105, 4100, 8000, or 8001 after verification.

The C5 browser launcher uses deterministic local API fixtures and never contacts production data services.
Lighthouse blocks third-party basemap tiles and evaluates the median of three runs so the release gate measures application work without public tile-network variance.

## Production release

There is no staging environment.
A Cloud Run revision that takes no traffic and a Vercel preview built against it stand in for one.
The web app deploys to production from `main`: Vercel builds every push to `main`, so a merge into `main` is a production web release.

### Before the cutover

1. Record the current Vercel production deployment ID, the serving Cloud Run revision and its image digest, and the newest migration applied to the database.
   The database does not track migrations, so the previous release record is where the newest applied file is written down.
2. Back up the database with `pg_dump -Fc -n public --no-owner --no-privileges`, keep the file outside the repository, and write down the restore command next to it.
   `pg_dump` must be the server's major version or newer (Postgres 17 on the current project).
   Supabase Pro keeps daily backups as well.
3. Apply the new files in `infra/sql`, in file order: `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <file>`.
   Each file from `005` on wraps itself in one transaction; `001` to `004` do not, so a fresh database takes those with `psql -1`.
   Migrations are additive, apart from drops of objects nothing reads, so the live API keeps working on the new schema.
   When the release loads a screening input version, load it after the migrations with `load_screening_inputs`.
   A load into a database that already holds a version never changes the version readers see; `set_default_input_version` moves the default as its own step, and [Mosaic as the source of the scoring inputs](mosaic-input.md) says when.
   A switch started while a new version is loading waits for that load to commit, because both take the same lock.
   A database whose versions predate `009_default_input_version.sql` gets its newest version marked as the default when the file is applied, so readers keep the list they had.
4. Build the API image from the release commit and tag it `<yyyymmdd>-<short sha>`.
5. Deploy it with no traffic under a release tag: `gcloud run deploy rise-png-api --project adb-sr --region asia-southeast1 --image <image> --no-traffic --tag rel-<yyyymmdd>`.
   `gcloud run services describe rise-png-api --project adb-sr --region asia-southeast1` prints the tag's URL.
6. Check the tag's URL:
   - `GET /` returns 200 with `X-Request-ID` and `X-Content-Type-Options: nosniff`.
     Use `/` on Cloud Run: its front end answers `/healthz` itself with a 404, so the request never reaches the API.
   - `GET /openapi.json` lists the routes the release adds, and `GET /api/v1/screening/rules` returns 200.
   - `python services/api/scripts/check_exp21.py <tag url> <EXP-21 results dir> <report.json>` passes: the `additive_u` list of `paper-2026-10-12` still equals EXP-21.
     The results dir is `experiments/decision_rules/EXP-21-v0.1.0-20261012/results` under the methodology reference root; with sign-in on, the script reads a token from `API_TOKEN`.
   - With sign-in on: an unauthenticated `/api/v1` request returns the structured 401, and an allowlisted token returns 200.
7. Build a preview of the release commit against the tag: from the repository root of a clean checkout of that commit, run `vercel deploy --yes --scope sonleh96s-projects --build-env API_PROXY_TARGET=<tag url>`.
   The Vercel project's root directory is `apps/web`, and the CLI uploads the working tree as it is on disk.
   A preview calls the API through its own `/api/v1` proxy, and `API_PROXY_TARGET` picks the proxy's target (`apps/web/scripts/api-origin.mjs`).
   `NEXT_PUBLIC_API_BASE_URL` must stay a Production-only variable in Vercel: set for Preview, it sends the preview's browser straight to the production API and the check below proves nothing.
8. Open `/screening` and `/explore` on the preview, confirm the list, the map and a school's card load, and confirm in the Cloud Run request logs that the preview's requests reached the tag's URL.

### Permanent school IDs (migration 010)

The release that adds `infra/sql/010_school_crosswalk.sql` keys every school by its permanent ID (`docs/school-crosswalk.md`).
The web of that release works with the old API too, so merging it before the API release is safe.

- Apply `010` in step 3 while `paper-2026-10-12` is still the only version loaded: it records the versions loaded at that moment as the ones whose old 32-character keys stay valid.
  Applying it again never adds a version, so if `010` ran before the paper version was loaded (a database rebuilt from migrations, a staging copy, a restore that replays files), no old link opens its school.
  Repair it once the paper version is loaded: `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "insert into school_key_legacy_versions (input_version) values ('paper-2026-10-12') on conflict do nothing"`.
  The row goes with the version if `paper-2026-10-12` is ever deleted, and reloading the version does not bring it back, so run the same insert after a reload.
- Then load the crosswalk from its copy outside the repository: `DATABASE_URL=... python -m app.ingestion.load_school_crosswalk <path>/school-crosswalk.csv`.
  It refuses any file but the one pinned by SHA-256, and its last line must say that every school of `paper-2026-10-12` has an ID.
- Only then move traffic to the new API (step 9).
  Between applying `010` and loading the crosswalk, a new API answers 409 `school_ids_unresolved` on every screening read except `/rules` and `/input-versions`, and the web would wrongly tell readers the saved results are out of date; the old API is unaffected.
  The tag check in step 6 fails in that state, so run it after the load.
- Rollback: the previous API serves the old hash keys again, so a link or saved view shared with a `PNG-SEC` ID since the release opens no school until the new API is back.
  That includes saved views from before the release: the new web rewrites them to `PNG-SEC` IDs in every browser that opened the page since the release.
  Nothing is lost for good, and they open again once the new API is back.
  Leave `010` and the loaded crosswalk in place.

### Load a Mosaic input version

A Mosaic version takes the six inputs Mosaic supplies from its `school` dataset, and every other column from the raw school table and EXP-15, as decision 3 of [Mosaic as the source of the scoring inputs](mosaic-input.md) says.
It needs migrations `009`, `010` and `011` applied and the crosswalk loaded, since the loader matches each school to its dataset row by permanent ID.
The load adds a version and never moves the default, so readers keep seeing `paper-2026-10-12` until someone runs `set_default_input_version`.

1. Set `MOSAIC_API_URL` to the Mosaic service and `MOSAIC_API_KEY` to a key that holds the `research` tier.
   The URL must be `https`, or plain `http` to `127.0.0.1`, `::1` or `localhost`.
   The loader follows no redirect, so point it at the host that answers.
   It ignores `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY` and their lowercase forms, and connects to that host directly.
   Keep the key in the shell environment or a local `.env` that git ignores, never on the command line.
2. Load with an exact release ID and a folder for the archive:

   ```bash
   python -m app.ingestion.load_screening_inputs \
     --input-version mosaic-png-2025-2 \
     --mosaic-release PNG-2025.2 \
     --archive-dir <archive dir> \
     --reference-root <methodology dir> \
     --datasets-root <datasets dir>
   ```

   The output names the release, the body's size and SHA-256 and the archived file, then `input version mosaic-png-2025-2: created (...)` and `default: unchanged (paper-2026-10-12)`.
3. Check the manifest: `select source_manifest from screening_input_versions where input_version = 'mosaic-png-2025-2'` lists the raw table, EXP-15, and a `mosaic school dataset` entry with the release, the dataset version, the ETag, the body's SHA-256 and `crosswalk_sha256`.
   `crosswalk_sha256` hashes the crosswalk rows the load matched against, one `school_id`, tab, `school_name` line per ID in ID order.
   Mosaic sends no ETag for a dataset today, so that field is empty.
4. Keep the archived body and its `.meta.json` beside the crosswalk's copy.

The loader refuses, and writes nothing, when:

- the release is a selector such as `PNG-latest` rather than an exact ID;
- the key lacks a tier, so Mosaic withholds a scored column or the rows;
- the dataset's rows and the crosswalk's IDs differ in either direction;
- Mosaic answers with a redirect, or `MOSAIC_API_URL` is not `https` to a host other than this machine;
- a column declares a unit the loader does not know, or a value carries a status Mosaic's contract does not have.

Emissions arrive in kg and the loader stores tonnes.
A `none_found` value becomes the field's declared value, which is 0 for emissions, land cover and conflict.
`not_recorded`, `not_applicable`, `missing` and `failed` become a missing input, as a blank in the study's files does.
`screening_input_provenance` keeps each value's status, confidence, reason code and source IDs.

The archive is written under temporary names and renamed into place only after the database commits, so a refused load leaves nothing in `--archive-dir`, not even a folder it created.

If Mosaic is down, rebuild the same version from the archive with no network: replace `--mosaic-release` and `--archive-dir` with `--from-archive <archive dir>/school-PNG-2025.2-<hash>.json`.
The rebuilt version has the same input SHA-256 and the same manifest, and a rerun into a database that holds it reports `already present with identical inputs`.
A rebuild needs the very crosswalk the body was archived against.
If the database's crosswalk hashes differently in any way, even by a change of case in one name, the rebuild is refused, and the message names the hash in the archive's metadata and the one the database holds now.

### Cutover

9. Release first the side that works with the other's old version.
   That is usually the API, because its changes are additive; if neither side does, announce a short break.
   Move all traffic to the new revision: `gcloud run services update-traffic rise-png-api --project adb-sr --region asia-southeast1 --to-tags rel-<yyyymmdd>=100`.
10. Merge the release branch into `main` with a merge commit.
   Vercel builds the merge with the Production variables and moves the production domain to it.
11. Check production: `/screening` and `/explore` load their data, every `/api/v1` call returns 200, and `check_exp21.py` passes against the production API.
12. Record the new Cloud Run revision, image digest, Vercel deployment ID and applied migrations, and the rollback commands with the previous values from step 1.
13. Monitor for one hour, as below, and keep the release owner available.

### Before turning sign-in on

Configure the Supabase redirects, allowlists and server-only variables from `docs/authentication.md` and the Cloud Run variables from `infra/cloud-run/README.md`.
Then sign in with one allowlisted account and check the workspace, a school's card and a CSV export, and check that an unlisted account is refused and that a preflight from a random origin gets no allow-origin header.

## First-hour monitoring

Check these signals at deployment, 15 minutes, and 60 minutes:

- frontend JavaScript errors and Core Web Vitals;
- Cloud Run 4xx and 5xx rate by route;
- API p50, p95, and p99 latency;
- database pool saturation and Supabase connection count;
- Cloud Run CPU and memory;
- WebGL context count after repeated visits to the workspace;
- CORS failures;
- with sign-in on, failed sign-ins and the volume of structured 401 responses;
- export response failures.

Advance when error rate is within 10 percent and p95 latency is within 20 percent of the prior healthy baseline.
Hold and investigate at a 10 to 100 percent error increase or a 20 to 50 percent p95 increase.
Roll back at more than twice the baseline error rate, more than a 50 percent p95 increase, a data-integrity concern, or a new security defect.

## Rollback

Frontend rollback target is the previously recorded healthy Vercel deployment.
API rollback target is the previously recorded healthy Cloud Run revision and image digest.

1. Restore 100 percent API traffic to the previous healthy Cloud Run revision: `gcloud run services update-traffic rise-png-api --project adb-sr --region asia-southeast1 --to-revisions <revision>=100`.
2. Roll the web back to the previous healthy Vercel deployment: `vercel rollback <deployment id>`.
   After a rollback, a push to `main` no longer moves the production domain; `vercel promote <deployment id>` of the fixed deployment turns that back on.
3. Leave `AUTH_REQUIRED` as it is during rollback.
4. Do not reverse a migration during an application rollback: the previous release runs on the new schema.
   Restore the backup only for a data-integrity problem.
5. Recheck `GET /` on the API, the screening data, the workspace and exports.
6. Record the incident window, request IDs, affected release identifiers, and follow-up owner.

## Performance baseline

Reopen performance work if the workspace keeps more than one WebGL context alive, the workspace crosses 230 KiB gzip initial JavaScript, desktop Lighthouse performance falls below 90, or production p95 increases by more than 20 percent without an explained data change.

## Dependency security baseline

The application runs on Next.js 16.4 with React 19.2.
The production dependency audit must report zero known vulnerabilities before release.
CI blocks high and critical production advisories and preserves the full audit output for release review.
