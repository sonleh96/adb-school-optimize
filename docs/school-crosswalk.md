# School crosswalk

Every school has a permanent ID of the form `PNG-SEC-` and four digits that stays the same in every input version.
The screening API keys schools by it, so a shared link or a saved view keeps opening the same school when a new input version is loaded.

The crosswalk file names real schools, so it is kept out of this public repository (decision of 2026-11-30).
The repository holds only its SHA-256 and the column contract below.
Son approved the file on 2026-11-30.
Its operator copy lives outside the checkout, beside Mosaic's pinned copy in the data bucket.

## Pinned file

| Artifact               | SHA-256                                                            |
| ---------------------- | ------------------------------------------------------------------ |
| `school-crosswalk.csv` | `05fc9c3ec1673fb250cf9929b169f18ac4204a93f31f833468e3cb12eadc210e` |

`app.ingestion.load_school_crosswalk` enforces the same hash in `PINNED_SHA256` and refuses any other file.
A reviewed change to the crosswalk changes both together.

## Column contract

The file is UTF-8 CSV with LF line endings, one header row, and exactly these six columns in this order.

| Column             | Meaning                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------- |
| `school_id`        | The permanent ID, `PNG-SEC-` and four digits.                                                               |
| `school_name`      | The school's source name with surrounding whitespace trimmed.                                               |
| `lon`              | Source longitude in decimal degrees.                                                                        |
| `lat`              | Source latitude in decimal degrees.                                                                         |
| `admin2_code`      | Mosaic's point-based administrative assignment.                                                             |
| `mosaic_entity_id` | The nearest Mosaic school entity, a proximity link rather than an identity claim. Blank when there is none. |

## Rules an ID keeps

- An ID never changes its school, and a school never changes its ID.
- An ID is never removed or reused for another school.
- A school's name keeps its spelling: input versions find their school by name, so only its case and spacing may change.
- Coordinates, the administrative code and the Mosaic match may be corrected; the ID stays.

The loader refuses a file that breaks any of these, and writes nothing.
It compares names with the database's own `normalize_join_key`.

## How a version's schools get their IDs

The `school_crosswalk` table (`infra/sql/010_school_crosswalk.sql`) holds the loaded file.
An input version's rows are matched to it by name through `normalize_join_key`, so a source name with surrounding spaces still matches its trimmed crosswalk name.
The API refuses to serve a version where any school matches no ID or two schools match one, with 409 `school_ids_unresolved`.
`screening_inputs` and stored runs are never changed.

Before IDs, a school's key was a 32-character hash of the input version and its name, and every link and saved view made then carries the hash for `paper-2026-10-12`.
When `010` is applied it records the versions loaded at that moment in `school_key_legacy_versions`.
If `010` ran before `paper-2026-10-12` was loaded, add it by hand once it is: `insert into school_key_legacy_versions (input_version) values ('paper-2026-10-12') on conflict do nothing;` (see `docs/release-runbook.md`).
For one release cycle, `GET /inputs` gives each school's old keys from those versions as `legacy_keys`, whatever version it serves, and `GET /schools/by-key/{key}` accepts them too.
So an old link keeps opening its school after a newer version becomes the default.
The web reads an old key in a link as the school's ID and writes the ID back to the address, and rewrites saved views in the browser's storage the same way, so they keep their school once `legacy_keys` is dropped.

## Loading it

Apply `infra/sql/010_school_crosswalk.sql`, then load the file with `DATABASE_URL` set:

```sh
python -m app.ingestion.load_school_crosswalk <path to school-crosswalk.csv>
```

It prints how many IDs it inserted, updated or left unchanged, and whether each loaded input version now has an ID for every school.
Load it before an API that keys schools by ID serves traffic, or every screening route answers 409.
