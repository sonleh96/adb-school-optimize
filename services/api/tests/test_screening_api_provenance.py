"""Where each value came from: ``sources`` on every input version and ``provenance`` on a school, through the real
loader and the real app on a real database.

The Mosaic version is loaded by the command from ``fixtures/mosaic_school_dataset.json`` (four synthetic schools,
PNG-SEC-9001 to 9004) served on a local port, as ``test_mosaic_dataset`` does. No real school appears here.

Failure modes, one test each:

P1. A Mosaic version's sources do not name its release, or a version built from the study's files names a release
    or Mosaic fields, so the web would word one version's sources as the other's.
P2. A field's source names include the sources that only place the school, or count a ``none_found`` value as a
    rated one, so the help text claims a confidence Mosaic never gave.
P3. A school's provenance is missing on the Mosaic version, present on the study files' version, or belongs to
    another school, so the card words a ``none_found`` value as missing or the reverse.
P4. A database where 011 is not applied answers 500 on ``/input-versions`` or ``/schools/by-key`` instead of serving
    no provenance.
P5. A release missing from the catalogue of source names borrows another release's names and versions.
P6. A downloaded file of the Mosaic version does not name its release, or a file of the study files' version names
    one.
"""

from __future__ import annotations

import pytest
from app.main import app
from app.models.screening import MOSAIC_SOURCE_NAMES
from app.settings import get_settings
from fastapi.testclient import TestClient
from psycopg.conninfo import make_conninfo
from screening_api_helpers import add_crosswalk, parse_csv_export
from screening_db_factories import record
from screening_db_helpers import load
from test_mosaic_dataset import (  # noqa: F401 - app_files is a fixture this module uses
    IDS,
    NAMES,
    RELEASE,
    VERSION,
    app_files,
    fixture_body,
    load_live,
    mosaic_serving,
)

PAPER = "paper-v1"
BASE = "/api/v1/screening"


def get(api, path: str, **params) -> dict:
    response = api.get(f"{BASE}{path}", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def version_of(body: dict, name: str) -> dict:
    return next(v for v in body["input_versions"] if v["input_version"] == name)


@pytest.fixture
def both_versions(connection, database_url, app_files, tmp_path):  # noqa: F811 - the fixture imported above
    """The study files' version first, so it is the default, then the Mosaic version from the fake service."""
    load(connection, tuple(record(name) for name in NAMES), PAPER)
    with mosaic_serving() as server:
        result = load_live(database_url, app_files, tmp_path / "archive", server)
    assert result.returncode == 0, result.stderr


# P1 -------------------------------------------------------------------------------------------


def test_each_version_names_its_own_sources(api, both_versions):
    body = get(api, "/input-versions")
    mosaic, paper = version_of(body, VERSION), version_of(body, PAPER)

    datasets = [s for s in mosaic["sources"] if s["kind"] == "mosaic_dataset"]
    assert [(s["release"], s["dataset_version"]) for s in datasets] == [(RELEASE, "1.0.0")]
    assert [f["field"] for f in datasets[0]["fields"]] == [
        "walking_catchment_population",
        "aqi_p95_selected",
        "emissions_co2e_100yr_10km_tonnes",
        "water_flooded_vegetation_fraction_500m",
        "district_luminosity_area_integral",
        "conflict_population_exposure",
    ]
    # The app's own files stay part of a Mosaic version (decision 3), and they are named as study files.
    assert {s["kind"] for s in mosaic["sources"]} == {"study_file", "mosaic_dataset"}

    assert paper["sources"], "the study files' version lists its files"
    assert all(
        s["kind"] == "study_file" and s["release"] is None and s["fields"] == [] for s in paper["sources"]
    )
    # /rules carries the same sources, since the web reads the versions from there.
    assert version_of(get(api, "/rules"), VERSION)["sources"] == mosaic["sources"]


# P2 -------------------------------------------------------------------------------------------


def test_a_fields_sources_and_confidence_come_from_what_mosaic_said(api, both_versions):
    (dataset,) = [s for s in version_of(get(api, "/input-versions"), VERSION)["sources"] if s["release"]]
    fields = {f["field"]: f for f in dataset["fields"]}

    air = fields["aqi_p95_selected"]
    assert air["source_names"] == ["CAMS forecasts"]
    assert "entities_osm.PNG" in air["source_ids"] and "school_app_crosswalk.PNG" in air["source_ids"]
    # The fixture's four schools: three measured values rated low, one missing.
    assert air["statuses"] == {"measured": 3, "missing": 1}
    assert air["confidence_levels"] == {"low": 3}

    emissions = fields["emissions_co2e_100yr_10km_tonnes"]
    assert emissions["source_names"] == ["Climate TRACE v5.10.0"]
    # Two none_found values carry Mosaic's "unknown" level, which rates nothing, so they are not counted.
    assert emissions["statuses"] == {"measured": 2, "none_found": 2}
    assert emissions["confidence_levels"] == {"medium": 1, "low": 1}


# P3 -------------------------------------------------------------------------------------------


def test_a_school_carries_its_own_provenance_on_the_mosaic_version_only(api, both_versions):
    on_mosaic = get(api, f"/schools/by-key/{IDS[1]}", input_version=VERSION)
    on_paper = get(api, f"/schools/by-key/{IDS[1]}", input_version=PAPER)
    other = get(api, f"/schools/by-key/{IDS[0]}", input_version=VERSION)

    statuses = {p["field"]: p["status"] for p in on_mosaic["provenance"]}
    # PNG-SEC-9002 in the fixture: emissions none_found (stored as 0), night light not_recorded (stored as null).
    assert statuses["emissions_co2e_100yr_10km_tonnes"] == "none_found"
    assert on_mosaic["inputs"]["emissions_co2e_100yr_10km_tonnes"] == 0
    assert statuses["district_luminosity_area_integral"] == "not_recorded"
    assert on_mosaic["inputs"]["district_luminosity_area_integral"] is None
    assert {p["field"]: p["status"] for p in other["provenance"]}[
        "emissions_co2e_100yr_10km_tonnes"
    ] == "measured"
    assert on_paper["provenance"] == []


# P4 -------------------------------------------------------------------------------------------


@pytest.fixture
def api_before_provenance(connection_before_provenance, monkeypatch):
    """The app on a database where 011 is not applied, with one version from the study's files."""
    connection = connection_before_provenance
    add_crosswalk(connection, NAMES)
    load(connection, tuple(record(name) for name in NAMES), PAPER)
    url = make_conninfo(connection.info.dsn, dbname=connection.info.dbname, password=connection.info.password)
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    get_settings.cache_clear()
    try:
        with TestClient(app) as client:
            yield client
    finally:
        get_settings.cache_clear()


def test_a_database_before_011_serves_no_provenance(api_before_provenance):
    paper = version_of(get(api_before_provenance, "/input-versions"), PAPER)
    detail = get(api_before_provenance, f"/schools/by-key/{IDS[0]}")

    assert all(s["fields"] == [] for s in paper["sources"])
    assert detail["provenance"] == []


# P5 -------------------------------------------------------------------------------------------


def test_a_release_without_names_prints_its_source_ids(api, connection, both_versions):
    other = "PNG-2026.1"
    assert not any(release == other for release, _ in MOSAIC_SOURCE_NAMES)
    # The same version as if it had come from a release the catalogue does not know.
    connection.execute(
        "update screening_input_versions set source_manifest = ("
        "select jsonb_agg(case when e->>'root' = 'mosaic' then jsonb_set(e, '{release}', to_jsonb(%s::text)) "
        "else e end) from jsonb_array_elements(source_manifest) e) where input_version = %s",
        (other, VERSION),
    )

    (dataset,) = [s for s in version_of(get(api, "/input-versions"), VERSION)["sources"] if s["release"]]
    names = {f["field"]: f["source_names"] for f in dataset["fields"]}
    assert dataset["release"] == other
    assert names["emissions_co2e_100yr_10km_tonnes"] == ["emissions.PNG"]
    assert names["aqi_p95_selected"] == ["air_quality.PNG"]


# P6 -------------------------------------------------------------------------------------------


def test_a_downloaded_file_never_names_the_location_data_service_or_its_release(api, both_versions):
    # Son asked for the service's name out of everything a reader downloads; the version id is what names the data.
    for version in (VERSION, PAPER):
        for path in ("top.csv", "incomplete.csv"):
            response = api.get(f"{BASE}/exports/{path}", params={"input_version": version})
            assert response.status_code == 200, response.text
            method = parse_csv_export(response.content)[0]
            assert method["input_version"] == version
            # The version id is the operator's own name for the data (this fixture's names the service); every
            # line the API writes about the data must not.
            words = " ".join([*method.keys(), *(v for k, v in method.items() if k != "input_version")])
            assert "mosaic" not in words.lower(), (version, path)
            assert RELEASE not in words, (version, path)
