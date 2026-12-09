# How the system is built {#sec-system}

The tool has five parts: a web app, an API, a scoring package, a set of loader commands and a database.
One design choice explains most of the rest.
Scores are computed once, when an operator loads a set of inputs, and the web app shows the stored results.
Two readers who open the same list therefore see the same ranks, and nothing a reader does can change them.
A reader can send the research team a school, which goes to a table that no score reads.

![How the parts connect. The numbers follow a reader's request and the letters follow a load; the text explains both.](figures/architecture.pdf){#fig:architecture width=100% alt="Two bands. The upper band, reading, joins the browser to the web app (1), the web app to the sign-in service (2) and to the API (3), the sign-in service to the API (4), and the database to the API (5). The lower band, loading, leads from the source tables to the loader commands (A), between the loader commands and the scoring package (B), and from the loader commands to the database (C)."}

## What each part does

[](#tbl:system-parts) lists the parts and where their code is.

| Part | Where | Responsible for |
|:-----------------|:---------------------------|:--------------------------------------------------|
| Web app | `apps/web` | The explanation pages, sign-in, the list, the map, the charts and the words that explain a rank. It ranks nothing itself, apart from a school the reader enters, which it places among the stored results. |
| API | `services/api` | Checking who is asking, then returning stored results, comparisons and files, and storing a school a reader sends. |
| Scoring package | `packages/school_scoring` | The method: the input contract, the components, the seven rules, the rank ranges and the comparison statistics. It knows nothing about the web or the database. |
| Loader commands | `services/api/app/ingestion` | Reading the source tables, running the scoring package and storing the inputs and results. People run these by hand. |
| Database | `infra/sql` | PostgreSQL with PostGIS. It holds the schools, their permanent IDs, each input version, every stored result and what readers have sent. |

Table: The five parts and their folders in the [repository](https://github.com/sonleh96/adb-school-optimize). {#tbl:system-parts}

The web app is written in TypeScript with Next.js and runs on Vercel.
The API and the scoring package are written in Python, and the API runs as a container on Google Cloud Run.
Supabase hosts the database and the sign-in service.
The map draws the schools over a background map from CARTO, which each reader's browser loads directly.

## How a request flows

The numbers match [](#fig:architecture).

1. A reader opens the list in a browser, and the web app checks for a signed-in session.
2. Without one, the reader goes to the sign-in page. The sign-in service emails a 6-digit code, and the web app checks the code with the same service.
3. The page asks the API for the list and sends the reader's access token with the request. The request goes through the web app's own address or straight to the API, depending on one build setting.
4. The API checks the token's signature against the sign-in service's public keys. It also checks the token's expiry and the reader's email address.
5. The API reads the stored run for the chosen rule and returns it. It does not recompute a score.

A load follows the letters.
The loader reads the source tables (A) and passes them to the scoring package, which checks them and runs all seven rules (B).
The loader then stores the inputs and the results in one transaction (C).
If any check fails, it stores nothing.

## Input versions and reproducibility

An input version is a frozen copy of every value the score reads, under a name that never changes meaning.
The database keeps a SHA-256 fingerprint of the records with it, and the path and fingerprint of each source file.
Loading different numbers under an existing name is refused.

For each version the loader stores one run per rule.
A run records its weights as exact fractions, the 5th and 95th percentile anchors used for scaling, the input fingerprint and the version number of the scoring package.
Nothing in the scoring package is random, so the same inputs and the same package version give the same ranks.
Loading the same files again tests this: the loader recomputes every run and refuses to continue if one differs from what is stored.

The random weight changes behind the top-20 frequencies are the exception.
The study ran them outside this system, and the loader only stores their results, after checking them against the study's own record (see [the operating chapter](#sec-operate)).

One version is marked as the default, and the web app always shows it.
Older versions stay available from the API to anyone with access who names them.
Files exported by the API open with a method record that names the rule, the input version and its fingerprint, so a file can be traced back to its run.

## Main API endpoints {#system-endpoints}

The routes in [](#tbl:system-endpoints) start with `/api/v1/screening`, accept only GET requests and need a signed-in reader.

| Route | Returns | Main parameters |
|:-------------------------|:---------------------------------------|:-------------------------|
| `/rules` | The seven rules with their formulas and weights | None |
| `/input-versions` | The stored input versions, and which is the default | None |
| `/results` | Every school in order under one rule, with score, rank or rank range | `rule`, `province`, `district` |
| `/inputs` | The stored input values of every school | `input_version` |
| `/schools/by-key/{school_key}` | One school under all seven rules, with its inputs | `input_version` |
| `/compare` | Two rules on the schools both can rank: agreement, and who enters or leaves the top 20 | `a`, `b` |
| `/exports/top.csv`, `/exports/top.xlsx` | The top of the list as a file | `rule`, `k`, `include_ranges` |
| `/exports/incomplete.csv` | The schools whose records need checking, with the reasons | `rule` |

Table: The main routes. Except for the first two, every route also accepts `input_version`; without it, the API uses the default. {#tbl:system-endpoints}

Without a `rule`, the API uses the main one, `additive_no_u`.
A province or district filter only hides rows; ranks always come from the full set of schools.

## Who can see what

Every page needs sign-in: the list, the charts and every API route that returns school data, and since 9 December 2026 also the homepage, this guide and the pages on the method, changes, privacy and the project, which hold no school's data.
The site is an internal tool of the Asian Development Bank.
From 8 to 9 December 2026 they were open to anyone; ADB asked for sign-in back on 9 December.

Access goes by email address.
An allowlist names whole domains, single addresses or both, and today it covers adb.org.
The web app checks the address before a code is sent and again on each page, and the API checks it on every request.
There are no roles: everyone who signs in sees the same schools and the same detail.
One setting, `AUTH_REQUIRED`, on both the web app and the API, turns sign-in on or off, and the release runbook, `docs/release-runbook.md`, has the steps in both directions.

Loading data or changing the default takes the database password and cannot be done from the web app.

## Security in plain terms

- **The API has one way to write.** A reader can send a school to the research team, which adds a row to a table of its own. No route reads, changes or deletes those rows, the number taken in an hour and a day is limited, and one setting, `SUBMISSIONS_ENABLED`, turns it off. Every other route only reads. A browser will not let a page on another site read the API's answers unless that site's address is configured.
- **Personal details sit in one table.** It holds the name, email address and organisation of each person who sent a school. Only people with access to the database can read it. Nobody checks that a sender is who they say.
- **The database has one way in.** Supabase can expose tables directly to browsers. Here every table has row-level security on, and the public roles have no rights to any of them.
- **Secrets stay on servers.** The browser never receives the database password or the Supabase administrator key.
- **Logs hold little.** The API writes one line per request with the route, the result and the time taken. It records no token and no email address, and not what a sender typed.
- **Pages load little from elsewhere.** A content security policy limits pages to the app itself, the API and the background map. There is no analytics or advertising script.

Check that sign-in is on after every release, as the release runbook describes.
Whoever takes the tool over should read `docs/authentication.md` and `docs/api-security.md` first.

## Checks on every change

GitHub Actions runs six jobs on each pull request and on each push to `main`.
They check the code, run the unit, API and browser tests, apply the database migrations, scan the web app's dependencies, measure speed and accessibility, and build the API container.
One job also refuses notebooks with saved outputs, which could leak school data into the public repository.
The jobs are in `.github/workflows/ci.yml`.

None of these jobs uses real school data.
A separate test compares the scoring package with the study's saved results school by school, but it is skipped unless those files are present, so CI does not run it.
