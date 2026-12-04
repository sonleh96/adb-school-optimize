"""A version built from Mosaic's school dataset, loaded by the command against a real database and a local HTTP server.

The server stands in for Mosaic's query service and sends ``fixtures/mosaic_school_dataset.json``, a body of four
synthetic schools that validates against Mosaic's ``contracts/tools/get_dataset.json``. No real school appears here.

Failure modes, one test each:

M1. An emissions value in kg is stored as tonnes unconverted.
M2. ``none_found`` becomes missing instead of the field's declared value.
M3. ``not_recorded`` or another status without a value becomes 0.
M4. A withheld scored column, or withheld rows, load as missing.
M5. A release selector such as PNG-latest loads, or reaches Mosaic, the archive or the database before it is refused.
M6. A school missing from the dataset, or a row with no school, loads.
M7. The archive rebuild hashes differently from the live load, or needs the network.
M8. A unit the map does not know loads.
M9. The API key appears in the output, the stored manifest or the archive.
M10. A Mosaic version still reads EXP-20, or EXP-15's Mosaic-supplied column (decision 3).
M11. A value the contract forbids loads: a value on a status that carries none, a status Mosaic does not have, or a
     measured value with no number.
M12. Provenance is not stored, or a rerun whose statuses changed under equal values passes as identical.
M13. A load from the study's files fails on a database where 011 is not applied yet, the first time or again.
M14. A redirect carries the key to another server.
M15. The key goes over plain http to another host, or a malformed MOSAIC_API_URL ends in a traceback.
M16. A refused load leaves an archive behind.
M17. A truncated or non-JSON body ends in a traceback or loads.
M18. An archived body edited after the load rebuilds a version.
M19. A rebuild against a changed crosswalk loads, even by a change of case only, or its refusal does not name both
     crosswalks, or the manifest does not record the crosswalk.
M20. A proxy named in HTTP_PROXY, HTTPS_PROXY or ALL_PROXY receives the request and the key.
M21. The archive is renamed into place although the commit itself fails.
M22. An archive folder that cannot be made ends in a traceback, or a refusal leaves folders the load made.
M23. A key with a line ending or another stray character is printed whole in the refusal, or is sent.
"""

from __future__ import annotations

import copy
import http.server
import json
import os
import subprocess
import sys
import threading
from contextlib import contextmanager
from dataclasses import replace
from pathlib import Path

import pytest
from app import screening_store as store
from app.ingestion import mosaic_dataset as mosaic
from app.ingestion.load_screening_inputs import SOURCE_FILES
from school_scoring.screening import Table
from screening_api_helpers import add_crosswalk
from screening_db_factories import record, write_persistence_files, write_source_files
from screening_db_helpers import SQL_DIR, apply_migrations, load, rows, scalar

API_ROOT = Path(__file__).resolve().parents[1]
FIXTURE = Path(__file__).parent / "fixtures" / "mosaic_school_dataset.json"
RELEASE = "PNG-2025.2"
VERSION = "mosaic-png-2025-2"
KEY = "lane-key-0b5e7c1d9a4f"  # a throwaway string; no real key is ever used in a test
ETAG = '"school-PNG-2025.2-test"'
IDS = ("PNG-SEC-9001", "PNG-SEC-9002", "PNG-SEC-9003", "PNG-SEC-9004")
NAMES = tuple(f"Synthetic School {school_id[-4:]}" for school_id in IDS)

# The app's files give each Mosaic field a value Mosaic never sends, so a value read from the files shows.
FILE_VALUES = {
    "walking_catchment_population": 777.0,
    "aqi_p95_selected": 7.0,
    "emissions_co2e_100yr_10km_tonnes": 77.0,
    "water_flooded_vegetation_fraction_500m": 0.77,
    "district_luminosity_area_integral": 7777.0,
    "conflict_population_exposure": 7.0,
}


def fixture_body() -> dict:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


def answer(body: dict) -> dict:
    return body["answers"][0]


def column_index(body: dict, name: str) -> int:
    return next(i for i, c in enumerate(answer(body)["columns"]) if c["name"] == name)


def value_of(body: dict, key: str, column: str) -> dict:
    row = next(r for r in answer(body)["rows"] if r["key"] == key)
    return row["values"][column_index(body, column)]


class FakeMosaic:
    """Mosaic's dataset route on a local port: the body for the one release it holds, 404 for anything else."""

    def __init__(
        self,
        body: dict,
        *,
        redirect_to: str | None = None,
        raw: bytes | None = None,
        length: int | None = None,
    ) -> None:
        self.body = json.dumps(body).encode() if raw is None else raw
        self.requests: list[tuple[str, str | None]] = []
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                outer.requests.append((self.path, self.headers.get("Authorization")))
                if redirect_to is not None:
                    self.send_response(302)
                    self.send_header("Location", redirect_to + self.path)
                    self.end_headers()
                elif self.path == f"/v1/datasets/school?release={RELEASE}":
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("ETag", ETAG)
                    self.send_header("Content-Length", str(len(outer.body) if length is None else length))
                    self.end_headers()
                    self.wfile.write(outer.body)
                else:
                    self.send_response(404)
                    self.end_headers()
                    self.wfile.write(b'{"error":{"code":"release_not_found","message":"no such release"}}')

            def log_message(self, *args) -> None:
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        self.url = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self) -> FakeMosaic:
        self.thread.start()
        return self

    def __exit__(self, *exc) -> None:
        self.server.shutdown()
        self.server.server_close()


@contextmanager
def mosaic_serving(body: dict | None = None, **options):
    with FakeMosaic(fixture_body() if body is None else body, **options) as server:
        yield server


@pytest.fixture
def app_files(connection, tmp_path):
    """The app's own files for the four synthetic schools, with no EXP-20 at all, and their crosswalk IDs."""
    reference, datasets = tmp_path / "reference", tmp_path / "datasets"
    paths = write_source_files(
        tuple(record(name, **FILE_VALUES, district=f"District {i}") for i, name in enumerate(NAMES)),
        reference,
        datasets,
    )
    paths[Table.ENVIRONMENT_FEATURES.value].unlink()
    assert add_crosswalk(connection, NAMES) == dict(zip(NAMES, IDS, strict=True))
    return reference, datasets


def run(
    database_url: str,
    reference: Path,
    datasets: Path,
    *extra: str,
    url: str = "http://127.0.0.1:9",
    env: dict[str, str] | None = None,
):
    return subprocess.run(
        [
            sys.executable,
            "-m",
            "app.ingestion.load_screening_inputs",
            "--reference-root",
            str(reference),
            "--datasets-root",
            str(datasets),
            *extra,
        ],
        cwd=API_ROOT,
        env={
            **os.environ,
            "DATABASE_URL": database_url,
            "MOSAIC_API_URL": url,
            "MOSAIC_API_KEY": KEY,
            **(env or {}),
        },
        capture_output=True,
        text=True,
        timeout=180,
    )


def load_live(
    database_url,
    app_files,
    archive: Path,
    server: FakeMosaic,
    version: str = VERSION,
    env: dict | None = None,
):
    return run(
        database_url,
        *app_files,
        "--input-version",
        version,
        "--mosaic-release",
        RELEASE,
        "--archive-dir",
        str(archive),
        url=server.url,
        env=env,
    )


def stored(connection, version: str = VERSION) -> dict[str, dict]:
    """The stored inputs by school name."""
    return {r.school_name: r for r in store.read_inputs(connection, version)}


def versions(connection) -> int:
    return scalar(connection, "select count(*) from screening_input_versions")


# M1 -------------------------------------------------------------------------------------------


def test_emissions_in_kg_are_stored_as_tonnes(connection, database_url, app_files, tmp_path):
    with mosaic_serving() as server:
        result = load_live(database_url, app_files, tmp_path / "archive", server)

    assert result.returncode == 0, result.stderr
    inputs = stored(connection)
    assert inputs["Synthetic School 9001"].emissions_co2e_100yr_10km_tonnes == 12345.0 / 1000
    assert inputs["Synthetic School 9003"].emissions_co2e_100yr_10km_tonnes == 250.0 / 1000


# M2 -------------------------------------------------------------------------------------------


def test_none_found_gives_the_fields_declared_value(connection, database_url, app_files, tmp_path):
    body = fixture_body()
    assert value_of(body, "PNG-SEC-9004", "emissions_co2e_100yr_within_10km") == {
        "status": "none_found",
        "confidence": {"level": "unknown", "reason_code": "no_value"},
    }  # no value sent: the field's none_found_value applies

    with mosaic_serving(body) as server:
        result = load_live(database_url, app_files, tmp_path / "archive", server)

    assert result.returncode == 0, result.stderr
    inputs = stored(connection)
    nothing_found = inputs["Synthetic School 9002"]
    assert nothing_found.emissions_co2e_100yr_10km_tonnes == 0.0
    assert nothing_found.conflict_population_exposure == 0.0
    assert nothing_found.water_flooded_vegetation_fraction_500m == 0.0
    assert inputs["Synthetic School 9004"].emissions_co2e_100yr_10km_tonnes == 0.0


# M3 -------------------------------------------------------------------------------------------


def test_a_status_without_a_value_stays_missing(connection, database_url, app_files, tmp_path):
    with mosaic_serving() as server:
        result = load_live(database_url, app_files, tmp_path / "archive", server)

    assert result.returncode == 0, result.stderr
    inputs = stored(connection)
    assert inputs["Synthetic School 9002"].district_luminosity_area_integral is None  # not_recorded
    assert inputs["Synthetic School 9003"].walking_catchment_population is None  # not_applicable
    assert inputs["Synthetic School 9003"].aqi_p95_selected is None  # missing
    assert inputs["Synthetic School 9004"].walking_catchment_population is None  # failed


# M4 -------------------------------------------------------------------------------------------


def withhold(body: dict, name: str) -> dict:
    """The body Mosaic sends a key without the column's tier: the column named under withheld_columns, no values."""
    body = copy.deepcopy(body)
    a = answer(body)
    index = column_index(body, name)
    column = a["columns"].pop(index)
    a["withheld_columns"].append({k: column[k] for k in ("name", "field_id", "unit", "tier")})
    for row in a["rows"]:
        row["values"].pop(index)
    return body


def test_a_withheld_scored_column_refuses_the_load(connection, database_url, app_files, tmp_path):
    body = withhold(fixture_body(), "district_ntl_monthly_radiance_integral")

    with mosaic_serving(body) as server:
        result = load_live(database_url, app_files, tmp_path / "archive", server)

    assert result.returncode == 1
    assert "withheld district_ntl_monthly_radiance_integral (research)" in result.stderr
    assert versions(connection) == 0
    assert not (tmp_path / "archive").exists()


def test_withheld_rows_refuse_the_load(connection, database_url, app_files, tmp_path):
    body = fixture_body()
    for column in [c["name"] for c in answer(body)["columns"]]:
        body = withhold(body, column)
    answer(body).update(available=False, rows=[])

    with mosaic_serving(body) as server:
        result = load_live(database_url, app_files, tmp_path / "archive", server)

    assert result.returncode == 1
    assert "and the rows themselves (tier research)" in result.stderr
    assert versions(connection) == 0


# M5 -------------------------------------------------------------------------------------------


@pytest.mark.parametrize("selector", ["PNG-latest", "latest", "PNG-2025", "PNG-2025.02"])
def test_a_release_selector_is_refused_before_anything_happens(
    connection, database_url, app_files, tmp_path, selector
):
    with mosaic_serving() as server:
        result = run(
            database_url,
            *app_files,
            "--input-version",
            VERSION,
            "--mosaic-release",
            selector,
            "--archive-dir",
            str(tmp_path / "archive"),
            url=server.url,
        )

    assert result.returncode == 1
    assert "must be an exact release ID" in result.stderr
    assert server.requests == []
    assert not (tmp_path / "archive").exists()
    assert versions(connection) == 0


# M6 -------------------------------------------------------------------------------------------


@pytest.mark.parametrize("direction", ["school without a row", "row without a school"])
def test_rows_and_crosswalk_must_be_the_same_schools(
    connection, database_url, app_files, tmp_path, direction
):
    body = fixture_body()
    rows_ = answer(body)["rows"]
    if direction == "school without a row":
        rows_.pop()
        expected = "1 crosswalk school(s) have no row ['PNG-SEC-9004']"
    else:
        extra = copy.deepcopy(rows_[0])
        extra["key"] = "PNG-SEC-9099"
        rows_.append(extra)
        expected = "1 row(s) name no crosswalk school ['PNG-SEC-9099']"

    with mosaic_serving(body) as server:
        result = load_live(database_url, app_files, tmp_path / "archive", server)

    assert result.returncode == 1
    assert expected in result.stderr
    assert versions(connection) == 0
    assert not (tmp_path / "archive").exists()


# M7 -------------------------------------------------------------------------------------------


def test_the_archive_rebuilds_the_same_version_with_no_network(connection, database_url, app_files, tmp_path):
    with mosaic_serving() as server:
        live = load_live(database_url, app_files, tmp_path / "archive", server)
    assert live.returncode == 0, live.stderr
    (archived,) = [p for p in (tmp_path / "archive").iterdir() if not p.name.endswith(".meta.json")]

    # The server is gone; the URL points nowhere.
    rebuilt = run(database_url, *app_files, "--input-version", "rebuilt", "--from-archive", str(archived))
    rerun = run(database_url, *app_files, "--input-version", VERSION, "--from-archive", str(archived))

    assert rebuilt.returncode == 0, rebuilt.stderr
    assert rerun.returncode == 0, rerun.stderr
    assert "already present with identical inputs" in rerun.stdout
    first, second = (
        store.get_input_version(connection, VERSION),
        store.get_input_version(connection, "rebuilt"),
    )
    assert second.input_sha256 == first.input_sha256
    assert second.source_manifest == first.source_manifest
    assert store.read_provenance(connection, "rebuilt") == store.read_provenance(connection, VERSION)


# M8 -------------------------------------------------------------------------------------------


def test_an_unknown_unit_is_refused(connection, database_url, app_files, tmp_path):
    body = fixture_body()
    answer(body)["columns"][column_index(body, "emissions_co2e_100yr_within_10km")]["unit"] = "Mt"

    with mosaic_serving(body) as server:
        result = load_live(database_url, app_files, tmp_path / "archive", server)

    assert result.returncode == 1
    assert "declares unit 'Mt'; emissions_co2e_100yr_10km_tonnes takes only ['kg', 't']" in result.stderr
    assert versions(connection) == 0


# M9 -------------------------------------------------------------------------------------------


def test_the_key_is_sent_and_kept_nowhere(connection, database_url, app_files, tmp_path):
    with mosaic_serving() as server:
        result = load_live(database_url, app_files, tmp_path / "archive", server)

    assert result.returncode == 0, result.stderr
    assert server.requests == [(f"/v1/datasets/school?release={RELEASE}", f"Bearer {KEY}")]
    manifest = scalar(
        connection,
        "select source_manifest::text from screening_input_versions where input_version = %s",
        (VERSION,),
    )
    archived = b"".join(path.read_bytes() for path in (tmp_path / "archive").iterdir())
    assert KEY not in result.stdout + result.stderr
    assert KEY not in manifest
    assert KEY.encode() not in archived


# M10 ------------------------------------------------------------------------------------------


def test_a_mosaic_version_reads_only_the_apps_own_columns(connection, database_url, app_files, tmp_path):
    with mosaic_serving() as server:
        result = load_live(database_url, app_files, tmp_path / "archive", server)

    assert result.returncode == 0, result.stderr  # EXP-20 does not exist in app_files
    inputs = stored(connection)
    expected_files = record("Synthetic School 9001", **FILE_VALUES, district="District 0")
    assert inputs["Synthetic School 9001"] == replace(
        expected_files,
        walking_catchment_population=3429.5,
        aqi_p95_selected=41.8,
        emissions_co2e_100yr_10km_tonnes=12.345,
        water_flooded_vegetation_fraction_500m=0.125,
        district_luminosity_area_integral=5021.75,
        conflict_population_exposure=1520.0,
    )
    manifest = store.get_input_version(connection, VERSION).source_manifest
    relative = {t.value: p for t, _, p in SOURCE_FILES}
    assert [m.get("path") for m in manifest] == [
        relative[Table.RAW_SCHOOLS.value],
        relative[Table.PREPARED_SCHOOLS.value],
        None,
    ]
    body_sha256 = mosaic.MosaicBody(RELEASE, json.dumps(fixture_body()).encode(), ETAG).sha256
    assert manifest[2] == {
        "table": "mosaic school dataset",
        "root": "mosaic",
        "release": RELEASE,
        "dataset": "school",
        "dataset_version": "1.0.0",
        "etag": ETAG,
        "sha256": body_sha256,
        "crosswalk_sha256": mosaic.crosswalk_sha256(
            [(r["school_id"], r["school_name"]) for r in rows(connection, "select * from school_crosswalk")]
        ),
    }


# M11 ------------------------------------------------------------------------------------------


def _parse(body: dict) -> mosaic.MosaicDataset:
    return mosaic.parse_dataset(mosaic.MosaicBody(RELEASE, json.dumps(body).encode(), None))


@pytest.mark.parametrize(
    ("change", "refusal"),
    [
        ({"status": "not_recorded", "value": 0.0}, "a not_recorded value may not carry ['value']"),
        ({"status": "estimated", "value": 1.0}, "status 'estimated' is not one of Mosaic's"),
        ({"status": "measured"}, "value None is not a finite number"),
        ({"status": "measured", "value": "12"}, "value '12' is not a finite number"),
        (
            {"status": "none_found", "value": 5.0},
            "none_found carries 5.0, but the field declares none_found_value 0.0",
        ),
        ({"status": "withheld"}, "the value is withheld"),
    ],
)
def test_a_value_the_contract_forbids_is_refused(change, refusal):
    body = fixture_body()
    cell = value_of(body, "PNG-SEC-9001", "emissions_co2e_100yr_within_10km")
    cell.clear()
    cell.update(change, confidence={"level": "unknown", "reason_code": "no_value"})

    with pytest.raises(
        mosaic.MosaicRefused, match="row PNG-SEC-9001 emissions_co2e_100yr_within_10km"
    ) as refused:
        _parse(body)
    assert refusal in str(refused.value)


# M12 ------------------------------------------------------------------------------------------


def test_provenance_is_stored_and_a_changed_status_is_not_identical(
    connection, database_url, app_files, tmp_path
):
    with mosaic_serving() as server:
        first = load_live(database_url, app_files, tmp_path / "archive", server)
        again = load_live(database_url, app_files, tmp_path / "archive", server)
    body = fixture_body()
    value_of(body, "PNG-SEC-9001", "us_aqi_daily_p95")["confidence"] = {
        "level": "low",
        "reason_code": "so2_sets_p95",
    }
    with mosaic_serving(body) as server:
        changed = load_live(database_url, app_files, tmp_path / "archive", server)

    assert first.returncode == 0, first.stderr
    assert again.returncode == 0, again.stderr
    assert "already present with identical inputs" in again.stdout and "runs created: none" in again.stdout
    assert changed.returncode == 1
    assert "provenance row(s) that differ" in changed.stderr
    found = rows(
        connection,
        "select school_id, field_name, source_column, status, confidence_level, reason_code, source_ids "
        "from screening_input_provenance where input_version = %s",
        (VERSION,),
    )
    assert len(found) == 4 * 6
    by_key = {(r["school_id"], r["field_name"]): r for r in found}
    assert by_key["PNG-SEC-9002", "district_luminosity_area_integral"] == {
        "school_id": "PNG-SEC-9002",
        "field_name": "district_luminosity_area_integral",
        "source_column": "district_ntl_monthly_radiance_integral",
        "status": "not_recorded",
        "confidence_level": "unknown",
        "reason_code": "no_value",
        "source_ids": ["night_lights_monthly.PNG", "school_app_crosswalk.PNG"],
    }
    assert by_key["PNG-SEC-9001", "aqi_p95_selected"]["reason_code"] == "forecast_model_not_observed"


def test_a_mosaic_load_reports_the_default_unchanged(connection, database_url, app_files, tmp_path):
    reference, datasets = tmp_path / "paper-reference", tmp_path / "paper-datasets"
    write_source_files(tuple(record(name) for name in NAMES), reference, datasets)
    paper = run(database_url, reference, datasets, "--input-version", "paper-v1")
    with mosaic_serving() as server:
        result = load_live(database_url, app_files, tmp_path / "archive", server)

    assert paper.returncode == 0, paper.stderr
    assert result.returncode == 0, result.stderr
    assert f"input version {VERSION}: created (4 records" in result.stdout
    assert "default: unchanged (paper-v1)" in result.stdout
    assert store.get_default_input_version(connection) == "paper-v1"


# M13 ------------------------------------------------------------------------------------------


def test_a_file_load_works_before_011_and_after_it(connection_before_provenance):
    connection = connection_before_provenance
    records = tuple(record(name) for name in NAMES)

    first = load(connection, records, "paper-v1")
    again = load(connection, records, "paper-v1")
    apply_migrations(connection, [SQL_DIR / "011_input_provenance.sql"])
    after = load(connection, records, "paper-v1")

    assert first.version_created and not again.version_created and not after.version_created
    assert store.read_provenance(connection, "paper-v1") == ()


# M14 ------------------------------------------------------------------------------------------


def test_a_redirect_is_refused_and_the_key_never_reaches_its_target(
    connection, database_url, app_files, tmp_path
):
    # Another host name for the same machine: urllib's default handler would send the key on to it.
    with (
        mosaic_serving() as target,
        mosaic_serving(redirect_to=f"http://localhost:{target.port}") as server,
    ):
        result = load_live(database_url, app_files, tmp_path / "archive", server)

    assert result.returncode == 1
    assert "Mosaic answered 302, a redirect to localhost" in result.stderr
    assert server.requests == [(f"/v1/datasets/school?release={RELEASE}", f"Bearer {KEY}")]
    assert target.requests == []
    assert KEY not in result.stdout + result.stderr
    assert versions(connection) == 0
    assert not (tmp_path / "archive").exists()


# M15 ------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("url", "refusal"),
    [
        ("http://mosaic.example.invalid", "MOSAIC_API_URL uses http to mosaic.example.invalid"),
        ("mosaic.example.invalid", "MOSAIC_API_URL must be an https URL with a host"),
        ("https://", "MOSAIC_API_URL must be an https URL with a host"),
        ("ftp://127.0.0.1", "MOSAIC_API_URL must be an https URL with a host"),
    ],
)
def test_the_key_goes_only_over_https_or_to_loopback(
    connection, database_url, app_files, tmp_path, url, refusal
):
    result = run(
        database_url,
        *app_files,
        "--input-version",
        VERSION,
        "--mosaic-release",
        RELEASE,
        "--archive-dir",
        str(tmp_path / "archive"),
        url=url,
    )

    assert result.returncode == 1
    assert refusal in result.stderr
    assert "Traceback" not in result.stderr
    assert versions(connection) == 0
    assert not (tmp_path / "archive").exists()


# M16 ------------------------------------------------------------------------------------------


def test_a_load_refused_in_the_database_leaves_no_archive(connection, database_url, app_files, tmp_path):
    # The same version id already holds other inputs, so the load is refused inside its transaction.
    other = tmp_path / "other"
    write_source_files(tuple(record(name) for name in NAMES), other / "reference", other / "datasets")
    assert (
        run(database_url, other / "reference", other / "datasets", "--input-version", VERSION).returncode == 0
    )

    with mosaic_serving() as server:
        result = load_live(database_url, app_files, tmp_path / "deep" / "er" / "archive", server)

    assert result.returncode == 1
    assert "already exists with input hash" in result.stderr
    assert not (tmp_path / "deep").exists()  # every folder the load made is gone, not only the last


# M17 ------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("options", "refusal"),
    [
        ({"raw": b'{"answers": [', "length": None}, "Mosaic's body is not JSON"),
        ({"raw": b'{"answers": []}', "length": 4096}, "ended early"),
    ],
)
def test_a_broken_body_is_refused_cleanly(connection, database_url, app_files, tmp_path, options, refusal):
    with mosaic_serving(**options) as server:
        result = load_live(database_url, app_files, tmp_path / "archive", server)

    assert result.returncode == 1
    assert refusal in result.stderr
    assert "Traceback" not in result.stderr
    assert versions(connection) == 0
    assert not (tmp_path / "archive").exists()


# M18 ------------------------------------------------------------------------------------------


def test_an_archive_edited_after_the_load_is_refused(connection, database_url, app_files, tmp_path):
    with mosaic_serving() as server:
        assert load_live(database_url, app_files, tmp_path / "archive", server).returncode == 0
    (archived,) = [p for p in (tmp_path / "archive").iterdir() if not p.name.endswith(".meta.json")]
    archived.write_bytes(archived.read_bytes().replace(b"12345.0", b"12346.0"))

    result = run(database_url, *app_files, "--input-version", "rebuilt", "--from-archive", str(archived))

    assert result.returncode == 1
    assert (
        "but its metadata records" in result.stderr
        and "The body changed after it was archived" in result.stderr
    )
    assert versions(connection) == 1


# M19 ------------------------------------------------------------------------------------------


def test_a_rebuild_after_the_crosswalk_changed_names_both_crosswalks(
    connection, database_url, app_files, tmp_path
):
    with mosaic_serving() as server:
        assert load_live(database_url, app_files, tmp_path / "archive", server).returncode == 0
    (archived,) = [p for p in (tmp_path / "archive").iterdir() if not p.name.endswith(".meta.json")]
    before = store.get_input_version(connection, VERSION).source_manifest[2]["crosswalk_sha256"]
    add_crosswalk(connection, ["Synthetic School 9005"])
    after = mosaic.crosswalk_sha256(
        [(r["school_id"], r["school_name"]) for r in rows(connection, "select * from school_crosswalk")]
    )

    result = run(database_url, *app_files, "--input-version", "rebuilt", "--from-archive", str(archived))

    assert before != after
    assert result.returncode == 1
    assert (
        f"the archive was made against crosswalk {before}, and the database's crosswalk hashes to {after}"
        in (result.stderr)
    )
    assert versions(connection) == 1


def test_a_rebuild_after_a_case_only_crosswalk_change_is_refused(
    connection, database_url, app_files, tmp_path
):
    with mosaic_serving() as server:
        assert load_live(database_url, app_files, tmp_path / "archive", server).returncode == 0
    (archived,) = [p for p in (tmp_path / "archive").iterdir() if not p.name.endswith(".meta.json")]
    before = store.get_input_version(connection, VERSION).source_manifest[2]["crosswalk_sha256"]
    # The IDs and the normalized names stay equal, so only the hash can tell.
    connection.execute(
        "update school_crosswalk set school_name = upper(school_name) where school_id = 'PNG-SEC-9002'"
    )
    after = mosaic.crosswalk_sha256(
        [(r["school_id"], r["school_name"]) for r in rows(connection, "select * from school_crosswalk")]
    )

    result = run(database_url, *app_files, "--input-version", "rebuilt", "--from-archive", str(archived))

    assert before != after
    assert result.returncode == 1
    assert f"made against crosswalk {before}, and the database's crosswalk hashes to {after}" in result.stderr
    assert versions(connection) == 1


# M20 ------------------------------------------------------------------------------------------


class RecordingProxy:
    """A forward proxy that records every request it is sent, CONNECT included, and forwards none."""

    def __init__(self) -> None:
        self.requests: list[tuple[str, str, str | None]] = []
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def _record(self) -> None:
                outer.requests.append((self.command, self.path, self.headers.get("Authorization")))
                self.send_response(502)
                self.end_headers()

            do_GET = do_CONNECT = do_POST = _record

            def log_message(self, *args) -> None:
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self) -> RecordingProxy:
        self.thread.start()
        return self

    def __exit__(self, *exc) -> None:
        self.server.shutdown()
        self.server.server_close()


def test_no_proxy_ever_sees_the_request(connection, database_url, app_files, tmp_path):
    with RecordingProxy() as proxy, mosaic_serving() as server:
        names = ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy")
        env = {name: proxy.url for name in names} | {"NO_PROXY": "", "no_proxy": ""}
        result = load_live(database_url, app_files, tmp_path / "archive", server, env=env)

    assert result.returncode == 0, result.stderr
    assert proxy.requests == []
    assert server.requests == [(f"/v1/datasets/school?release={RELEASE}", f"Bearer {KEY}")]


# M21 ------------------------------------------------------------------------------------------


def test_a_failed_commit_leaves_no_archive(connection, database_url, app_files, tmp_path):
    # A deferred constraint trigger fails only at COMMIT, after every statement of the load has succeeded.
    connection.execute(
        "create function fail_at_commit() returns trigger language plpgsql as "
        "$$ begin raise exception 'refused at commit'; end $$"
    )
    connection.execute(
        "create constraint trigger fail_at_commit after insert on screening_input_versions "
        "deferrable initially deferred for each row execute function fail_at_commit()"
    )

    with mosaic_serving() as server:
        result = load_live(database_url, app_files, tmp_path / "archive", server)

    assert result.returncode == 1
    assert "refused at commit" in result.stderr
    assert versions(connection) == 0
    assert not (tmp_path / "archive").exists()


# M22 ------------------------------------------------------------------------------------------


def test_an_archive_folder_under_a_file_is_refused_cleanly(connection, database_url, app_files, tmp_path):
    (tmp_path / "plain-file").write_text("not a folder")

    with mosaic_serving() as server:
        result = load_live(database_url, app_files, tmp_path / "plain-file" / "archive", server)

    assert result.returncode == 1
    assert "the archive cannot be written to" in result.stderr
    assert "Traceback" not in result.stderr
    assert versions(connection) == 0


# M23 ------------------------------------------------------------------------------------------


@pytest.mark.parametrize("stray", ["\r", "\n", " ", "\t"])
def test_a_key_with_a_stray_character_is_refused_and_never_printed(
    connection, database_url, app_files, tmp_path, stray
):
    with mosaic_serving() as server:
        result = run(
            database_url,
            *app_files,
            "--input-version",
            VERSION,
            "--mosaic-release",
            RELEASE,
            "--archive-dir",
            str(tmp_path / "archive"),
            url=server.url,
            env={"MOSAIC_API_KEY": KEY + stray},
        )

    assert result.returncode == 1
    assert "MOSAIC_API_KEY holds a space, a line ending" in result.stderr
    assert "Traceback" not in result.stderr
    assert KEY not in result.stdout + result.stderr
    assert server.requests == []
    assert versions(connection) == 0
    assert not (tmp_path / "archive").exists()


# PE36: persistence numbers go only with the inputs their experiment ran on ------------------------------------


def archived_body(database_url, app_files, tmp_path) -> tuple[Path, str]:
    """Load the fixture once to archive it; return the archived body and its SHA-256."""
    with mosaic_serving() as server:
        live = load_live(database_url, app_files, tmp_path / "archive", server)
    assert live.returncode == 0, live.stderr
    (meta,) = (tmp_path / "archive").glob("*.meta.json")
    body = meta.with_name(meta.name.removesuffix(".meta.json") + ".json")
    return body, json.loads(meta.read_text())["sha256"]


FREQUENCIES_2025 = {name: (0.9, 0.95, 0.99) if i == 0 else (0.1, 0.2, 0.3) for i, name in enumerate(NAMES)}


def rebuild_with_persistence(database_url, app_files, body: Path, relative: str):
    return run(
        database_url,
        *app_files,
        "--input-version",
        "rebuilt",
        "--from-archive",
        str(body),
        "--persistence",
        f"additive_no_u={relative}",
    )


def test_a_version_from_a_release_takes_persistence_from_an_experiment_on_the_same_body(
    connection, database_url, app_files, tmp_path
):  # PE36
    body, sha = archived_body(database_url, app_files, tmp_path)
    relative = write_persistence_files(
        app_files[0], FREQUENCIES_2025, urgency_omitted=True, input_dataset_sha256=sha
    )

    result = rebuild_with_persistence(database_url, app_files, body, relative)

    assert result.returncode == 0, result.stderr
    assert "persistence additive_no_u: created" in result.stdout
    assert store.read_persistence(connection, "rebuilt")


def test_an_experiment_on_the_studys_files_cannot_go_with_a_version_from_a_release(
    connection, database_url, app_files, tmp_path
):  # PE36
    body, _ = archived_body(database_url, app_files, tmp_path)
    relative = write_persistence_files(app_files[0], FREQUENCIES_2025, urgency_omitted=True)
    before = versions(connection)

    result = rebuild_with_persistence(database_url, app_files, body, relative)

    assert result.returncode == 1
    assert "ran on the study's own files" in result.stderr
    assert versions(connection) == before


def test_an_experiment_on_another_body_is_refused_and_both_bodies_are_named(
    connection, database_url, app_files, tmp_path
):  # PE36
    body, sha = archived_body(database_url, app_files, tmp_path)
    other = "f" * 64
    relative = write_persistence_files(
        app_files[0], FREQUENCIES_2025, urgency_omitted=True, input_dataset_sha256=other
    )
    before = versions(connection)

    result = rebuild_with_persistence(database_url, app_files, body, relative)

    assert result.returncode == 1
    assert other in result.stderr and sha in result.stderr
    assert versions(connection) == before


def test_an_experiment_on_a_release_cannot_go_with_the_studys_files(
    connection, database_url, tmp_path
):  # PE36
    reference, datasets = tmp_path / "reference", tmp_path / "datasets"
    write_source_files(tuple(record(name, **FILE_VALUES) for name in NAMES), reference, datasets)
    relative = write_persistence_files(
        reference, FREQUENCIES_2025, urgency_omitted=True, input_dataset_sha256="e" * 64
    )
    before = versions(connection)

    result = run(
        database_url,
        reference,
        datasets,
        "--input-version",
        "files",
        "--persistence",
        f"additive_no_u={relative}",
    )

    assert result.returncode == 1
    assert "ran on the dataset body " + "e" * 64 in result.stderr
    assert versions(connection) == before
