# RISE-PNG release runbook

This runbook covers local verification, production releases, rollback, and the first-hour performance check for RISE-PNG.
Production runs with sign-in on: ADB asked for it on 2026-12-09.
Sign-in was on from 2026-12-01, off from 2026-12-08 to 2026-12-09, and `AUTH_REQUIRED` on Cloud Run and Vercel switches it.
[Turn sign-in off](#turn-sign-in-off) and [Turn sign-in on](#turn-sign-in-on) have the steps, and the release steps that apply only with sign-in on say so.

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
7. Confirm no server remains on ports 3000, 3105, 3106, 4100, 8000, or 8001 after verification.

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
   Without a local client, run it from Docker, with the URL in the environment and not on the command line: `docker run --rm -e DATABASE_URL -v <backup dir>:/out postgres:17 sh -c 'pg_dump -Fc -n public --no-owner --no-privileges "$DATABASE_URL" -f /out/<file>.dump'`.
   Supabase Pro keeps daily backups as well.
3. Apply the new files in `infra/sql`, in file order: `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <file>`.
   Each file from `005` on wraps itself in one transaction; `001` to `004` do not, so a fresh database takes those with `psql -1`.
   Migrations are additive, apart from drops of objects nothing reads, so the live API keeps working on the new schema.
   When the release loads a screening input version, load it after the migrations with `load_screening_inputs`, and only once the API that serves production reads the stored default.
   A load into a database that already holds a version never changes the default it stores; `set_default_input_version` moves the default as its own step, and [Mosaic as the source of the scoring inputs](mosaic-input.md) says when.
   But an API built before `009_default_input_version.sql` (any image built before the merge of #68, `36697c5b3`) ignores the stored default and serves the newest version, so a load under it switches every reader's list at once.
   With such an API serving, deploy the new API and move traffic to it (steps 4 to 9) first, then load.
   On 2026-12-01 the Mosaic version was loaded under the 17 November API, and readers got Mosaic's list by default for five minutes until the new API took the traffic.
   A switch started while a new version is loading waits for that load to commit, because both take the same lock.
   A database whose versions predate `009_default_input_version.sql` gets its newest version marked as the default when the file is applied, so readers keep the list they had.
4. Build the API image from the release commit and tag it `<yyyymmdd>-<short sha>`.
5. Deploy the image under a temporary tag with no production traffic.
   Set `IMAGE` to the full image reference by digest and `RELEASE_DATE` to the eight-digit release date.

   ```bash
   gcloud run deploy rise-png-api --project adb-sr --region asia-southeast1 \
     --image "${IMAGE:?}" --no-traffic --tag "rel-${RELEASE_DATE:?}" \
     --service-account rise-png-api-runtime@adb-sr.iam.gserviceaccount.com \
     --update-env-vars AUTH_REQUIRED=true,AUTH_ALLOWED_EMAIL_DOMAINS=adb.org
   ```

   The runtime account needs Secret Manager Secret Accessor on `rise-png-database-url` only.
   Keep build and deployment permissions on separate accounts.
   If sign-in is deliberately off, replace the last flag with `--remove-env-vars AUTH_REQUIRED,AUTH_ALLOWED_EMAIL_DOMAINS`.
   A new revision copies the service's template, not the serving revision, and a rehearsal or a rollback may have left the template the other way.
   On 2026-12-01 a release revision came up with the wrong setting for that reason.
   `gcloud run services describe rise-png-api --project adb-sr --region asia-southeast1` prints the tag's URL.
6. Check the tag's URL:
   - While sign-in is off, check this first: `GET /api/v1/screening/rules` without a token returns 200.
     A 401 means the template still has sign-in on, and moving traffic to the revision would break the list for everyone.
     Deploy again with the `--remove-env-vars` of step 5.
   - While sign-in is on, check this first: the same request returns the structured 401.
     A tag gives its revision a public address that bypasses the traffic split, so a revision with sign-in off serves the data to anyone from the moment it is tagged.
     If it returns 200, deploy again at once with the sign-in variables under the same tag; the tag then moves to the new revision and the open one has no address left.
   - `GET /` returns 200 with `X-Request-ID` and `X-Content-Type-Options: nosniff`.
     Use `/` on Cloud Run: its front end answers `/healthz` itself with a 404, so the request never reaches the API.
   - `GET /openapi.json` lists the routes the release adds, and `GET /api/v1/screening/rules` returns 200, with a token when sign-in is on.
   - `python services/api/scripts/check_exp21.py <tag url> <EXP-21 results dir> <report.json>` passes: the `additive_u` list of `paper-2026-10-12` still equals EXP-21.
     The results dir is `experiments/decision_rules/EXP-21-v0.1.0-20261012/results` under the methodology reference root; with sign-in on, the script reads a token from `API_TOKEN`.
   - With sign-in on: an allowlisted token returns 200.
7. Build a preview of the release commit against the tag: from the repository root of a clean checkout of that commit, run `vercel deploy --yes --scope sonleh96s-projects --build-env API_PROXY_TARGET=<tag url>`.
   With sign-in on, pass the sign-in values too, as in step 3 of the sign-in rehearsal under [Turn sign-in on](#turn-sign-in-on).
   If the checkout is not linked to the Vercel project, link it with `vercel link --yes --project adb-school-optimize --scope sonleh96s-projects`, not with `vercel deploy --yes` alone, which makes a new project named after the folder; then delete the `.env.local` the link writes.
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

### School submissions (migration 012)

The release that adds `infra/sql/012_school_submissions.sql` lets a reader send the research team a school from the map screen.
Either side can go first.
A merge into `main` releases the web at once, and until the API takes submissions the panel's Send gets a 404, 405 or 503, says it was not sent and offers the reader their own email.
An API with the route and no table, or with the switch off, answers 503, and its reads are unaffected.

1. Apply `012` in step 3.
   Check first that `select to_regclass('public.school_submissions')` is null: the file does not change the checks of a table that exists.
2. Check that the Data API roles have no access.
   This must return no rows (`maintain` needs Postgres 17, as production has):

   ```sql
   select r.role, p.privilege
   from unnest(array['anon', 'authenticated']) as r(role),
        unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger', 'maintain']) as p(privilege)
   where has_table_privilege(r.role, 'public.school_submissions', p.privilege);
   ```

   And this must return `true` and `0`:

   ```sql
   select relrowsecurity, (select count(*) from pg_policies where tablename = 'school_submissions')
   from pg_class where oid = 'public.school_submissions'::regclass;
   ```

3. Deploy the API and move traffic to it (steps 4 to 9), with the switch still off.
   `POST /api/v1/submissions` answers 503 with the code `submissions_off`.
4. Turn the switch on.
   Traffic is pinned to a revision, so this takes a new revision of the same image and a move of traffic to it:

   ```bash
   gcloud run deploy rise-png-api --project adb-sr --region asia-southeast1 \
     --image <serving image digest> --no-traffic --tag subs-<yyyymmdd> \
     --update-env-vars SUBMISSIONS_ENABLED=true
   gcloud run services update-traffic rise-png-api --project adb-sr --region asia-southeast1 \
     --to-tags subs-<yyyymmdd>=100
   ```

   Check the tag's sign-in setting before moving traffic, as step 6 says.
   The variable stays in the service's template, so later deploys keep it.
5. Once the web release is live too, send one test school from the map screen with an invented name at `example.org`.
   The panel says it was sent.
   Delete the row: `delete from school_submissions where contributor_email = '<the address you used>'`, and check that it removed one.

#### Stop submissions, or roll back

Moving traffic is not enough.
A tag gives its revision a public address that bypasses the traffic split, so a tagged revision with the switch on goes on taking submissions there, as `rel-20261117` went on serving data on 2026-12-01.

1. Move the traffic.
   To stop submissions, repeat step 4 above with `SUBMISSIONS_ENABLED=false` and a new tag, `subsoff-<yyyymmdd>`.
   It needs no new code, and readers get the email instead.
   To roll back, move traffic to the previous revision, as [Rollback](#rollback) says.
2. List every tag with its revision and address, and write the addresses down:

   ```bash
   gcloud run services describe rise-png-api --project adb-sr --region asia-southeast1 \
     --format='yaml(status.traffic)'
   ```

3. Print the variables of each tagged revision, and of the one that takes the traffic:

   ```bash
   gcloud run revisions describe <revision> --project adb-sr --region asia-southeast1 \
     --format='yaml(spec.containers[0].env)'
   ```

   To stop submissions, none that stays may have `SUBMISSIONS_ENABLED` set to `true`, `1`, `yes` or `on`, which all turn it on.
   After a rollback the same holds, unless the revision you went back to is meant to take them.
4. Remove every tag on a revision with the switch on:

   ```bash
   gcloud run services update-traffic rise-png-api --project adb-sr --region asia-southeast1 \
     --remove-tags <tag>,<tag>
   ```

5. Check each address from step 2, and the service's own.
   The empty body is never stored:

   ```bash
   curl -s -w '\n%{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{}' \
     <address>/api/v1/submissions
   ```

   A removed tag answers 404, a revision with the switch off answers 503 `submissions_off`, and one without the route answers 404 or 405.
   A 422 means that address still takes submissions.
   With sign-in on, a 401 comes before the switch is read, so rely on step 3.
6. After a rollback, the service's template still has the switch on, and the next deploy would turn it on again.
   Add `--update-env-vars SUBMISSIONS_ENABLED=false` to that deploy unless submissions should come back with it.

Leave `012` in place: the older API does not touch the table, and dropping it would lose what readers sent.

#### Review what readers sent

Open `school_submissions` in the Supabase table editor and filter `status` by `new`.
Each row has the school, the 13 details, the data version the sender saw and who sent it.
Nobody has checked that the sender is who they say, so confirm the details with them or with the school first.

| `status` | Meaning |
| --- | --- |
| `new` | Nobody has looked at it. |
| `checking` | Someone is checking the details. |
| `accepted` | The details were confirmed. |
| `declined` | They will not be used. |

Read the rows in the editor, or import an export with every column set to text.
A sender can type anything into a text box, and a spreadsheet that opens the editor's CSV directly would run a cell that starts with `=`, `+`, `-` or `@`.

Write what you found in `review_note` and the time in `reviewed_at`.
Accepting a row changes nothing in the app by itself, and neither does any other status.
Confirmed details reach the list only when someone adds them to the study's files, loads a new input version and makes it the default.
Change only those columns and `status`.
When Postgres refuses a value, such as a `status` that is not in the table above, it writes the whole row to its log, with the sender's name and email, and the project's log pages show it.

No retention period is set yet, and the privacy page says so.
When one is decided, change `SUBMISSIONS_KEPT` in `apps/web/lib/home/pages.ts` and this paragraph.

#### Delete what a person sent

A person who asks for their submission to be deleted is asking for the row to be deleted, not declined.
Open `psql "$DATABASE_URL"` and type this, so that the address is not in the shell's history.
An address matches whatever its capitals.

```sql
begin;
select count(*) from school_submissions where lower(contributor_email) = lower('<address>');
select id, received_at, school_name from school_submissions where lower(contributor_email) = lower('<address>');
delete from school_submissions where lower(contributor_email) = lower('<address>');
```

`DELETE` must report the number the first query gave.
Type `commit;` if it does and the schools are the ones they asked about, and `rollback;` if not.
Anyone can type someone else's address, so a row under it may not be theirs; tell them what was found before you delete it.

Then look for the copies:

- every `pg_dump` file taken since the first row: delete it, or write down when it will be;
- exports from the table editor, and spreadsheets made from them;
- messages in the team's mailboxes, where a reader whose Send did not work wrote instead;
- Supabase's own backups, which cannot be edited. They go when the project's backup period ends, which its Backups page shows.

Keep the deleted ids, without the address, beside the backups.
A restore brings those rows back, and someone has to delete them again.

#### After a restore

The table holds names and email addresses, and so does every `pg_dump` taken after it exists.
Keep those files as private as the table.
The dumps hold no privileges (`--no-privileges`), so every restored table, the study's included, can come back with grants to the Data API roles.
Row level security still hides the rows from them, but it should not be the only guard.

1. Apply `012` again, which takes their access to `school_submissions` away and changes no row.
2. Take it away from every other table: `revoke all privileges on all tables in schema public from anon, authenticated;`.
   Expect warnings for `spatial_ref_sys`, `geometry_columns` and `geography_columns`, which belong to PostGIS, hold no school's data and keep their grants.
3. Repeat the check in step 2 of the release.
4. Delete the rows that people had asked to have deleted.

### Load a Mosaic input version

A Mosaic version takes the six inputs Mosaic supplies from its `school` dataset, and every other column from the raw school table and EXP-15, as decision 3 of [Mosaic as the source of the scoring inputs](mosaic-input.md) says.
It needs migrations `009`, `010` and `011` applied and the crosswalk loaded, since the loader matches each school to its dataset row by permanent ID.
The load adds a version and never moves the default, so readers keep seeing `paper-2026-10-12` until someone runs `set_default_input_version`.

1. Set `MOSAIC_API_URL` to the Mosaic service and `MOSAIC_API_KEY` to a key that holds the `research` tier.
   The school app's key is the Secret Manager secret `mosaic-api-key` in project `adb-sr`; set it for the one command with `MOSAIC_API_KEY="$(gcloud secrets versions access latest --secret mosaic-api-key --project adb-sr)"`.
   Its organisation, `school-app`, has 60 metered Mosaic calls a day, and a load uses one.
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
   List tags with `gcloud run services describe rise-png-api --project adb-sr --region asia-southeast1 --format='yaml(status.traffic)'`.
   Remove all obsolete tags, including the temporary release tag after verification, with `gcloud run services update-traffic rise-png-api --project adb-sr --region asia-southeast1 --remove-tags <tag>,<tag>`.
   While sign-in is on, remove every tag on a revision that runs with sign-in off.
   Check the traffic list again and confirm that retired URLs return 404.
   A tagged revision stays reachable even at zero percent traffic.
   On 2026-12-01 `rel-20261117` still served data anonymously after sign-in was turned on.
10. Merge the release branch into `main` with a merge commit.
   Vercel builds the merge with the Production variables and moves the production domain to it.
11. Check production: `/screening` and `/explore` load their data, in a private window with no sign-in while sign-in is off, every `/api/v1` call returns 200, and `check_exp21.py` passes against the production API.
12. Record the new Cloud Run revision, image digest, Vercel deployment ID and applied migrations, and the rollback commands with the previous values from step 1.
13. Monitor for one hour, as below, and keep the release owner available.

### Turn sign-in off

This opens `/screening`, `/explore` and every `/api/v1` read to anyone.
The API switches first and the web second, the opposite of turning sign-in on.
A web with sign-in on works against an open API, so signed-in readers notice nothing in between.
An open web in front of an API with sign-in on shows an error to everyone.

1. Record the Vercel production deployment ID, the serving Cloud Run revision and its image digest.
2. Deploy the serving image with sign-in off and no traffic:

   ```bash
   gcloud run deploy rise-png-api --project adb-sr --region asia-southeast1 \
     --image <serving image digest> --no-traffic --tag open-<yyyymmdd> \
     --remove-env-vars AUTH_REQUIRED,AUTH_ALLOWED_EMAIL_DOMAINS
   ```

   This also clears the variables from the service's template, which the next deploy copies.
   From here the data is public at the tag's address.

3. Check the tag's URL without a token: `/api/v1/screening/rules`, `/inputs`, `/results` and `/exports/top.csv` under `/api/v1/screening` return 200.
4. Move all traffic to it: `gcloud run services update-traffic rise-png-api --project adb-sr --region asia-southeast1 --to-tags open-<yyyymmdd>=100`.
   Check that this prints `200`:

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' https://rise-png-api-73728254844.asia-southeast1.run.app/api/v1/screening/inputs
   ```

5. Remove the web's switch: `vercel env rm AUTH_REQUIRED --environment production --scope sonleh96s-projects`.
   The other sign-in variables can stay, since nothing reads them while the switch is off.
6. Redeploy production so the change takes effect: `vercel redeploy <production deployment url> --environment production --scope sonleh96s-projects`.
   A merge into `main` after step 5 does the same.
   The build reads the homepage's counts from the open API, so they come back with it.
7. Check the web in a private window: `/screening` and `/explore` load their data, and `/sign-in?next=%2Fexplore` goes to `/explore`.
   Then open `/screening` in a browser that was signed in: the list loads and "Sign out" is gone.
8. Check that the words match: the privacy page, "Who can see the list" on the about page, the note on the method page and the technical guide must say the list is open.
   Since 2026-12-09 they say sign-in is needed, so change them in the release that turns sign-in off.

The accounts made while sign-in was on stay in Supabase.
[Frontend authentication](authentication.md#while-sign-in-is-off) says what to do with them.

To go back, follow [Turn sign-in on](#turn-sign-in-on), web first.

### Turn sign-in on

The site's words must say who can see the list, so check them in the release that turns sign-in on; since 2026-12-09 they say sign-in is needed.
They are in `apps/web/lib/home/pages.ts` (the method note, "Who can see the list" and the privacy page) and `docs/technical-guide/chapters`.

Sign-in keeps `/screening`, `/explore` and every `/api/v1` read behind an allowlisted Supabase session.
Since 2026-12-09 every page needs it too, the homepage and the technical guide included; only `/sign-in`, `/auth/callback`, `/healthz` and `robots.txt` on the web and `GET /` on the API stay public.
The homepage loses its counts, because it reads them from the API without a token (`apps/web/lib/home/counts.ts`).
[Frontend authentication](authentication.md) explains each setting.

The web switches first and the API second.
A web with sign-in on works against an API with it off, since the API ignores the token it does not need.
An API with sign-in on behind a web with it off refuses every read, and the workspace shows an error to everyone.

Before the cutover, in the Supabase dashboard of `nstwxfavgdgvxwvqxeem`, under Authentication:

1. Configure custom SMTP, turn off its link tracking, and raise the email rate limit.
   The built-in sender allows two emails an hour for the whole project.
2. Set the Site URL to `https://adb-school-optimize.vercel.app`.
   Add the redirect URLs `https://adb-school-optimize.vercel.app/auth/callback**` and `https://adb-school-optimize-*-sonleh96s-projects.vercel.app/auth/callback**`.
3. Leave "Allow new users to sign up" on, so an adb.org reader can sign in without an invite.
   Check that "Confirm email" is on, and leave it on: sign-ups stay safe only with it (see `docs/authentication.md`).
4. Set the "Confirm signup" and "Magic link" email templates to `infra/supabase/supabase/templates/sign-in-code.html`, with the subject "Your RISE-PNG sign-in code".
   Check that "Email OTP Length" is 6.
   adb.org's mail filter opens links, so a link template leaves readers an expired link (see `docs/authentication.md`).
5. Rehearse on a preview, as below, and sign in there with an adb.org address.
   Check the workspace, a school's card and a CSV export, and check that an address outside the allowlist is refused.

Rehearse:

1. Deploy the serving image with sign-in on and no traffic:

   ```bash
   gcloud run deploy rise-png-api --project adb-sr --region asia-southeast1 \
     --image <serving image digest> --no-traffic --tag signin-<yyyymmdd> \
     --update-env-vars AUTH_REQUIRED=true,AUTH_ALLOWED_EMAIL_DOMAINS=adb.org
   ```

   `SUPABASE_URL` is already set on the service.
   The API needs no Supabase key: it reads the project's public signing keys from its JWKS endpoint.

2. Check the tag's URL: `GET /` returns 200, and `/api/v1/screening/inputs`, `/results`, `/rules` and `/exports/top.csv` return the structured 401 without a token.
3. From the repository root of a clean checkout of `main`, build a preview against the tag with sign-in on.
   The values live on that deployment only, so no project variable changes:

   ```bash
   vercel deploy --yes --scope sonleh96s-projects \
     --build-env API_PROXY_TARGET=<tag url> --env API_PROXY_TARGET=<tag url> \
     --env AUTH_REQUIRED=true --env SUPABASE_URL=https://nstwxfavgdgvxwvqxeem.supabase.co \
     --env SUPABASE_ANON_KEY=<publishable key> --env AUTH_ALLOWED_EMAIL_DOMAINS=adb.org \
     --env AUTH_SITE_URL=<preview url>
   ```

   Pass the same `--env` values as `--build-env` too, so the build that prerenders the homepage sees them.
   Read the key from a file, as in `--env SUPABASE_ANON_KEY="$(cat <file>)"`, so it stays out of the terminal.

4. On the preview: `/screening` and `/explore` redirect to `/sign-in`, `/` renders without counts, and `/healthz` returns 200.
   Sign in, open the workspace, a card and a CSV export.
5. Remove the tag afterwards: `gcloud run services update-traffic rise-png-api --project adb-sr --region asia-southeast1 --remove-tags signin-<yyyymmdd>`.
   The service's template now carries the rehearsal's variables, and the next `gcloud run deploy` would inherit them.
   Until the cutover, deploy the serving image again with `--no-traffic --remove-env-vars AUTH_REQUIRED,AUTH_ALLOWED_EMAIL_DOMAINS` to put the template back.

Cut over:

1. Record the Vercel production deployment ID and the serving Cloud Run revision, for the rollback.
2. Add the web's Production variables, each with `vercel env add <name> production --scope sonleh96s-projects`: `AUTH_REQUIRED=true`, `SUPABASE_URL=https://nstwxfavgdgvxwvqxeem.supabase.co`, `SUPABASE_ANON_KEY` (mark it sensitive), `AUTH_SITE_URL=https://adb-school-optimize.vercel.app` and `AUTH_ALLOWED_EMAIL_DOMAINS=adb.org`.
3. Redeploy production so the variables take effect: `vercel redeploy <production deployment url> --environment production --scope sonleh96s-projects`.
4. Check the web: an anonymous `/screening` redirects to `/sign-in`, `/healthz` returns 200, and a signed-in adb.org reader sees the workspace.
   The API is still open at this point, so the homepage keeps its counts.
5. Deploy the API with sign-in on under a tag, as in the rehearsal's first step, and check the tag's URL as in its second.
6. Move all traffic to it: `gcloud run services update-traffic rise-png-api --project adb-sr --region asia-southeast1 --to-tags signin-<yyyymmdd>=100`.
   Then remove every tag on a revision that runs with sign-in off, as in step 9 of the release; until then those revisions serve the data to anyone at their tag's address.
7. Check the API without a token.
   This prints `401`:

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' https://rise-png-api-73728254844.asia-southeast1.run.app/api/v1/screening/inputs
   ```

   `GET /` on the same origin still returns 200.

8. Check that a signed-in reader's workspace, card and CSV export still load in production.
9. The homepage drops its counts at its next hourly read.
   Redeploy the web, as in step 3, to drop them at once.

From the cutover on, the release checks that read the API need a token.
A signed-in reader's `/auth/token` on the web returns one in `accessToken`, valid for an hour; `check_exp21.py` reads it from `API_TOKEN`.

To roll back, follow [Turn sign-in off](#turn-sign-in-off), API first.
In an emergency, moving traffic to the recorded revision opens the API at once: `gcloud run services update-traffic rise-png-api --project adb-sr --region asia-southeast1 --to-revisions <recorded revision>=100`.
The service's template still carries `AUTH_REQUIRED` after that, so still do the deploy in step 2 there, or the next release would turn sign-in back on for the API alone and break every read.
`vercel rollback <recorded deployment id>` works for the web too, but then a push to `main` no longer moves the production domain until a `vercel promote`.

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
Choose a healthy Cloud Run revision that retains the patched Python runtime and the dedicated service account.
If the previous revision lacks either, rebuild its application code with the patched base image and deploy it under the dedicated account before moving traffic.

1. Route all traffic to the revision selected above with `gcloud run services update-traffic rise-png-api --project adb-sr --region asia-southeast1 --to-revisions <revision>=100`.
   If any tagged revision takes school submissions, follow [Stop submissions, or roll back](#stop-submissions-or-roll-back) too: its tag keeps it open.
2. Roll the web back to the previous healthy Vercel deployment: `vercel rollback <deployment id>`.
   After a rollback, a push to `main` no longer moves the production domain; `vercel promote <deployment id>` of the fixed deployment turns that back on.
3. Keep sign-in the same on the API and the web.
   Each Cloud Run revision keeps its own variables, and one with `AUTH_REQUIRED=true` refuses every read behind the open web.
   Check the revision first with `gcloud run revisions describe <revision> --project adb-sr --region asia-southeast1`.
   If it has `AUTH_REQUIRED=true`, do this in place of step 1: deploy its image with `--no-traffic --tag rollback-<yyyymmdd> --remove-env-vars AUTH_REQUIRED,AUTH_ALLOWED_EMAIL_DOMAINS`, check that the tag's `/api/v1/screening/rules` returns 200 without a token, then move traffic with `--to-tags rollback-<yyyymmdd>=100`.
4. Do not reverse a migration during an application rollback: the previous release runs on the new schema.
   Restore the backup only for a data-integrity problem, and then follow [After a restore](#after-a-restore).
5. Recheck `GET /` on the API, the screening data, the workspace and exports.
6. Record the incident window, request IDs, affected release identifiers, and follow-up owner.

## Performance baseline

Reopen performance work if the workspace keeps more than one WebGL context alive, the workspace crosses 230 KiB gzip initial JavaScript, desktop Lighthouse performance falls below 90, or production p95 increases by more than 20 percent without an explained data change.

## Dependency security baseline

The application runs on Next.js 16.4 with React 19.2.
The production dependency audit must report zero known vulnerabilities before release.
CI blocks high and critical production advisories and preserves the full audit output for release review.
