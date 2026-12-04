# Mosaic as the source of the scoring inputs

Mosaic will supply the six geospatial inputs the screening engine scores, as its `school` dataset.
The app loads that dataset once as a new frozen input version, beside the paper's version `paper-2026-10-12`, which stays loaded and unchanged.
The web never calls Mosaic, and every list names the input version it came from.

## Which version readers see

The API serves the input version marked as the default whenever a request names none.
The first version loaded into an empty database marks itself.
After that, loading a version never moves the mark, so loading Mosaic's data cannot switch the live list by itself.
Only this command moves it, in one transaction:

```bash
python -m app.ingestion.set_default_input_version <input version>
```

It prints `default: <old> -> <new>` and exits non-zero, changing nothing, for an unknown version.
With versions loaded and none marked, the API answers a request without `input_version` with 503 and the code `no_default_input_version`.
A request that names a version always gets that version.

## Decisions

Son took these on 2026-11-30.

1. The crosswalk from the app's schools to Mosaic's permanent school IDs stays out of git.
   Its file lives beside Mosaic's pinned copy in the data bucket and on the operator's machine, and the repo holds only its SHA-256 and its column contract.
   Why: the repo is public, and the crosswalk lists every school by name and location.
2. Switching the default to Mosaic's version happens right after Son accepts Mosaic's parity report, in the same release window as loading it.
   Why: readers should not wait on a version that is already accepted, and no one should see one that is not.
3. For a Mosaic version, the loader keeps reading progression rates and corrected district labels from the study's EXP-15 tables, and stops reading the columns that Mosaic now supplies from EXP-15 and EXP-20.
   Why: Mosaic does not produce the app's own columns, and reading its six columns from two places would let them disagree.
4. The web app always shows the default input version, the latest data, and offers no choice of data.
   A link or a saved view from when the method details offered one, carrying `data=`, opens the default.
   The address bar and every link the tool writes, the saved views file's included, leave `data` out; a view already saved in the browser keeps it, and the tool ignores it.
   Son took this on 2026-12-04, replacing the method-details choice approved on 2026-11-30.
   Why: officials should all see the same, latest list, and the line beside the caveat already names the data version on screen and in every file.
   The paper's version stays loaded, and the API still serves it to anyone who names it: `input_version` on `/screening/results`, `/screening/inputs`, `/screening/compare`, both school routes and the three files under `/screening/exports`.
5. Mosaic's new context fields, such as clinics nearby, flood depth and catchment outlines, wait for a later program that starts with a first-time-user prototype.
   Why: each new field adds to a screen that first-time users already found busy, so it has to earn its place in a test first.
