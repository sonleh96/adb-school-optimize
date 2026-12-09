# Running, updating and adapting the tool {#sec-operate}

This chapter is for the person who runs the tool or takes it over.
Anyone can run the code from a fresh clone with invented schools.
Running it with the real schools needs files that are not in the repository.

## What the repository does not contain {#operate-missing}

- **No school data.** The repository is public, so the school table, the boundary files, the list of permanent school IDs and the saved location inputs are kept outside it. Ask the current maintainer for them.
- **Not the paper's analysis code.** The scoring package covers the seven rules, the rank ranges and the comparisons. The code that drew the random weights, ran the other sensitivity checks and prepared the corrected district table is not here.
- **No way to make new location inputs.** The loader reads a saved extract but nothing here measures reach, air quality or the other four inputs.
- **No hosting set-up as code.** The repository holds the migrations and the container file, but the settings of the Vercel, Cloud Run and Supabase projects exist only in those services and in written notes.

A new location extract and a rerun of the weight experiment therefore cannot be produced from this repository alone.
Plan for both with the research team before promising an update that needs them.

## Set up a local copy

You need Git, [uv](https://docs.astral.sh/uv/) for Python, Node.js 26 and, for the browser tests, Google Chrome.
The full API tests also need Docker, and loading data needs the PostgreSQL client, `psql`.
CI and the API container use Python 3.11, which uv downloads if it is missing.

```bash
git clone https://github.com/sonleh96/adb-school-optimize.git
cd adb-school-optimize
uv venv --python 3.11
source .venv/bin/activate
uv pip install -e packages/school_scoring
uv pip install --no-deps -e services/api
uv pip install -r services/api/requirements.lock
(cd apps/web && npm ci)
```

The quickest way to see the app needs no database.
A small server in the repository replays recorded API answers about invented schools.
Run these in `apps/web`, each in its own terminal, then open `http://localhost:3000/screening`:

```bash
node scripts/mock-api.mjs
API_PROXY_TARGET=http://127.0.0.1:4100 npm run dev
```

Set `API_PROXY_TARGET` yourself, as here.
The example settings file, `apps/web/.env.example`, points to the hosted API.

With a [loaded database](#operate-load), run `uvicorn app.main:app --reload` in `services/api` instead of the first command, and use port 8000 in the second.

## Run the tests

From the repository root, with the Python environment active:

```bash
(cd packages/school_scoring && python -m pytest tests/ -q)
(cd services/api && python -m pytest tests/ -q)
uvx ruff check services/api packages/school_scoring
uvx ruff format --check services/api packages/school_scoring
```

Without a database, most of the API tests are skipped, so a pass here is only a partial check.
To run them all, start a throwaway PostGIS server and name it in `DATABASE_URL`.
The tests create and drop their own databases on it, and refuse a server that is not on your own machine.

```bash
docker run -d --name rise-screening-pg --platform linux/amd64 \
  -e POSTGRES_PASSWORD=local -p 55432:5432 postgis/postgis:15-3.3
export DATABASE_URL=postgresql://postgres:local@localhost:55432/postgres
(cd services/api && REQUIRE_DATABASE_TESTS=1 python -m pytest tests/ -q)
docker rm -f rise-screening-pg
```

For the web app, in `apps/web`:

```bash
npm run lint && npm run typecheck && npm run format:check && npm test
npm run build && npm run bundle:check
npm run test:e2e
```

## Load a new set of inputs {#operate-load}

These commands change whichever database `DATABASE_URL` names, so check it first.

A new database first needs the tables.
Supabase already has the two roles created in the first command; a plain PostgreSQL server does not.

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
  -c "create role anon nologin" -c "create role authenticated nologin"
for file in infra/sql/*.sql; do
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$file"
done
```

Then load the schools and their permanent IDs, once, from `services/api`:

```bash
python -m app.ingestion.load_core_data
python -m app.ingestion.load_school_crosswalk <path to the ID file>
```

The first command reads the school table and the district boundaries from `datasets/` at the repository root, a folder Git ignores.
It stops if a school's coordinates fall outside every district.
The second accepts only the approved ID file, whose fingerprint is written in the code.

Each new set of inputs is then one command:

```bash
python -m app.ingestion.load_screening_inputs \
  --input-version <new version name> \
  --description "<what changed and why>" \
  --datasets-root <folder with the school table> \
  --reference-root <folder with the study's output tables>
```

The loader expects three tables at fixed paths under those two folders: the school records, the corrected district table and the environment table.
All three must list the same schools in the same order.
The paths are in `SOURCE_FILES` in `load_screening_inputs.py`, and the required columns are in `packages/school_scoring/school_scoring/screening/inputs.py`.

The six location inputs can come from a saved, versioned school-level extract instead.
Add `--from-archive <saved file>`, and the loader takes those six from the extract and everything else from the first two tables.
The small metadata file saved with the extract must sit beside it.
This route needs the school IDs loaded first, and the extract must cover exactly the schools in the ID file.

To show top-20 frequencies, add `--persistence <rule>=<path>` for each of the two rules that can have them, `additive_no_u` and `additive_u`.
The path of the result table is relative to the reference root.
If the experiment recorded no fingerprint for the table, give it with `--persistence-sha256 <rule>=<hash>`.
The loader checks the table against the experiment's own record and refuses one whose record names a different extract.
It accepts only the experiment numbers listed in `screening_store.py`.
Frequencies can only be attached when a version is first loaded.

The command prints the number of records, the fingerprint and the names of any schools it could not match.
Read that list before going further.

## Make it the default, or go back

A load never changes what readers see, except in an empty database, where the first version becomes the default.
Before switching, compare the new version with the old one through the API, by adding `input_version=<name>` to `/results`.
Have the change in the top 20 approved by the people who use the list.
Then switch:

```bash
python -m app.ingestion.set_default_input_version <version name>
```

It prints the old and the new default.
To go back, run the same command with the old name.
Both versions stay stored, so a switch in either direction needs no reload and no release, and readers see it within a few minutes.

## Correct a school record {#operate-correct}

A report that a record is wrong becomes a new input version, so the old list can still be explained.

1. Keep the old school table. Copy it under the same file name to a new folder, and correct the copy. Leave the school names and the order of the rows as they are.
2. Load it under a new version name, with `--datasets-root` naming the new folder and everything else as in the last load.
3. Leave out `--persistence` until the weight experiment has been rerun on the corrected records. The loader checks that the frequencies belong to the same location extract, but not to the same school records, so it would accept the old ones.
4. Compare the new version with the old one, then make it the default.

A corrected location needs more.
The location inputs must be measured again at the new point, and the district table and the ID file may need a new version too.
The map reads its points from the school table in the database, so load that again with `load_core_data`.

## Release a change

There is no staging site.
A preview of the web app and a copy of the API that takes no public traffic stand in for one.
Follow `docs/release-runbook.md`, which has every command; this is its outline.

1. Wait for every CI check to pass, write down what is live now, and back up the database.
2. Apply any new files in `infra/sql`, in order.
3. Deploy the new API copy without traffic.
4. Run the runbook's access checks on the new copy before going further. The request needs an access token, which the release runbook says how to get.
5. Build a web preview against that copy, sign in, and open the list, the map, a school and a download.
6. Move the API traffic, then merge to `main`. Vercel publishes every push to `main`, so the merge is the web release.
7. Watch errors and response times for the first hour.

To undo a release, follow the runbook's rollback section and leave the migrations in place.

## Routine maintenance

Most upkeep is small and regular, and [](#tbl:operate-maintenance) lists it.

| When | What to do |
|:-----------------|:---------------------------------------------------------------------------------|
| Monthly | Run `npm audit --omit=dev` in `apps/web`, update the packages and let CI test them. Refresh the pinned Python packages with the command at the top of `services/api/requirements.lock`, adding `--upgrade`. |
| Each release | Finish the runbook's clean-up steps. |
| Staff changes | Update the email allowlist on both the web app and the API, and change the database password if an operator leaves. |
| Turning sign-in on or off | Follow the release runbook, and read `docs/authentication.md` before changing any setting of the sign-in service. |
| API changes | If an answer changes shape, regenerate the recorded answers with `services/api/scripts/generate_screening_fixtures.py`, which needs a local database. |
| Always | Keep the school table, the ID file, the saved extracts and the study's output tables backed up together. Without them a version cannot be rebuilt. |

Table: Routine maintenance. The monthly interval is a suggestion; the repository sets no schedule. {#tbl:operate-maintenance}

## Use other weights {#operate-weights}

The web app has no control for changing weights.
A change of weights is a change of policy and goes through the code.

1. **Agree the weights.** The people responsible for the inspection programme decide them and write down why. They are judgements, and no data in the tool can show that one set is correct.
2. **Change the rules.** The top-level weights and the formula text are in `rules.py`, and the weights inside area context are `AREA_WEIGHTS` in `components.py`. Both files are in `packages/school_scoring/school_scoring/screening/`. The weights of each rule must add to 1.
3. **Raise the package version** in `version.py` and in the package's `pyproject.toml`. The loader refuses results that differ under an old version number.
4. **Update the tests.** Several tests state the current weights and will fail. Work out the new expected values by hand instead of copying the program's output.
5. **Update the words.** The web app states the weights in `apps/web/lib/home/copy.ts`, and in `rules.ts` and `explainer.ts` in `apps/web/lib/screening/copy/`. This guide states them too; `docs/technical-guide/README.md` says how to rebuild it.
6. **Load under a new version name, without `--persistence`.** The stored top-20 frequencies were drawn around the old weights. The loader does not compare weights, so it would attach them to the new list without complaint. Rerun the weight experiment first if you want to show frequencies.
7. **Release, then switch.** Release the API and the web app with the new package, then make the new version the default straight away. In between, the app describes the new weights above a list made with the old ones.

## Use the method in another country {#operate-country}

Start with the scoring package alone, before touching the database or the web app.
It needs one table with a row per school and the 28 columns of the input contract, under the contract's own names.
Leave a cell empty when the value is unknown.

```python
import pandas as pd
from school_scoring.screening import parse_records, prepare, screen

frame = pd.read_csv("inputs.csv", float_precision="round_trip")
run = screen(prepare(parse_records(frame)), "additive_no_u")
run.to_frame().to_csv("ranked.csv", index=False)
manifest = run.manifest.to_dict()
print(manifest["cohort_counts"], manifest["degenerate_anchors"])
```

The counts show how many schools get one rank, how many get a range and how many are records to verify.
If most schools fall in the last group, the records need work before a ranking means much.
`degenerate_anchors` names each input whose 5th and 95th percentiles are equal.
Such an input gives every school with a value 0.5 and separates none of them, which happens when nearly all its values are 0 (see [](#sec-scaling)).

[](#tbl:operate-country) lists what must be replaced, in the order we would do it.

| Replace | Where | Who decides |
|:---------------------------|:------------------------------------------|:-----------------------------|
| School records, their terms of use and their owner | Outside the repository | Education ministry |
| Permanent school IDs | The ID file; the ID pattern and fingerprint in `load_school_crosswalk.py`; the pattern in `010_school_crosswalk.sql` | Ministry, ideally from its own register |
| Scores for each power source, water source and remoteness class | `components.py` | Education and infrastructure staff |
| Meaning of each field, such as grades and enrolment | `inputs.py`, and the formulas in `components.py` | Education staff with an analyst |
| Location inputs, for the same year and the same distances | The environment and district tables, or an extract | Analyst |
| Weights and the main rule | As in the section above | Programme owners |
| File paths and column names | `SOURCE_FILES` and `load_core_data.py` | Developer |
| Country name, starting map view and explanatory text | `apps/web/lib`, `apps/web/public/images`, `MapCanvas.tsx` | Developer, with local reviewers |
| Accounts, web address and email allowlist | Vercel, Cloud Run and Supabase settings | Host organisation |

Table: What a team replaces to use the method in another country. {#tbl:operate-country}

Three things are easy to get wrong.

First, the coding tables match words inside the recorded text, and the first match wins.
"No generator" would be read as a generator.
List every distinct value in the new records and check each one by hand.

Second, scaling uses the 5th and 95th percentiles of the schools supplied.
A score of 0.6 in one country does not mean the same as 0.6 in another, and adding or removing schools can move every score.
Always pass the full set of schools and filter afterwards.

Third, the seven components are built into the package, the API and the web app.
Giving a component no weight takes it out of the score, but a school still needs a known area context and walking reach to be ranked at all.
Adding an eighth component means changing all three parts.

Before anyone uses the list, visit a sample of schools from the top, the middle and the records to verify, and compare what is found with what the records say.
[The limits chapter](#sec-limits) explains why the tool cannot do this for you.
