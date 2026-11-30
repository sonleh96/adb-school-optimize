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
- A school's name spelling, coordinates, administrative code and Mosaic match may be corrected; the ID stays.

The loader refuses a file that breaks any of these, and writes nothing.

## How a version's schools get their IDs

The `school_crosswalk` table (`infra/sql/010_school_crosswalk.sql`) holds the loaded file.
An input version's rows are matched to it by name through `normalize_join_key`, so a source name with surrounding spaces still matches its trimmed crosswalk name.
The API refuses to serve a version where any school matches no ID or two schools match one, with 409 `school_ids_unresolved`.
`screening_inputs` and stored runs are never changed.

For one release cycle, `GET /inputs` also gives each school's `legacy_key`, the 32-character key it had before IDs, and `GET /schools/by-key/{key}` accepts either.
The web rewrites an old key in a link or a saved view to the school's ID.

## Loading it

Apply `infra/sql/010_school_crosswalk.sql`, then load the file with `DATABASE_URL` set:

```sh
python -m app.ingestion.load_school_crosswalk <path to school-crosswalk.csv>
```

It prints how many IDs it inserted, updated or left unchanged, and whether each loaded input version now has an ID for every school.
Load it before an API that keys schools by ID serves traffic, or every screening route answers 409.
