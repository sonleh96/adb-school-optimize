"""Permanent school IDs: the crosswalk loader and the keys the API answers with. Synthetic schools only.

The ways this can fail, one test or more each:
  1. A version's name with surrounding spaces matches no ID, because the crosswalk stores names trimmed.
  2. Two names of one version match one ID, and two schools are served under one key.
  3. A name of a version matches no ID, and the school is served under a guessed or missing key.
  4. A reload renumbers a school, gives an ID another school, or drops an ID, and old links open another school.
  5. A changed crosswalk file loads without refusal.
  6. Loading the same file again changes something, or a correction that keeps every ID is refused.
  7. A link made before IDs, with the 32-character key, no longer opens its school, in particular once a newer
     version is the default, or a version loaded after IDs is given old keys no link ever carried.
  8. A name respelled in the crosswalk, or two names equal only to the database's normalize_join_key, gets through
     the loader's checks and fails later, or as a raw database error.
"""

from __future__ import annotations

import hashlib
from pathlib import Path

import pytest
from app import screening_store as store
from app.ingestion.load_school_crosswalk import (
    PINNED_SHA256,
    CrosswalkRefused,
    load_school_crosswalk,
    main,
)
from screening_api_helpers import api_records, load_synthetic, load_with_ids, served_before_ids
from screening_db_factories import AWKWARD_NAMES as AWK
from screening_db_factories import record
from screening_db_helpers import SQL_DIR, apply_migrations, load, rows

API = "/api/v1/screening"
HEADER = "school_id,school_name,lon,lat,admin2_code,mosaic_entity_id\n"
DOC = Path(__file__).resolve().parents[3] / "docs" / "school-crosswalk.md"


def write_crosswalk(path: Path, rows: list[tuple[str, str]], lon: str = "147.1") -> tuple[Path, str]:
    """A crosswalk file of (ID, name) rows and its SHA-256."""
    body = HEADER + "".join(f'{i},"{name}",{lon},-6.2,ADM2-X,synthetic:{i}\n' for i, name in rows)
    path.write_bytes(body.encode())
    return path, hashlib.sha256(body.encode()).hexdigest()


def crosswalk(connection) -> dict[str, str]:
    return dict(connection.execute("select school_id, school_name from school_crosswalk").fetchall())


ONE_TWO = [("PNG-SEC-9001", "Alpha School"), ("PNG-SEC-9002", "Beta School")]


# 1. -----------------------------------------------------------------------------------------


def test_a_name_with_surrounding_spaces_resolves_to_its_trimmed_crosswalk_id(api, connection, tmp_path):
    path, sha = write_crosswalk(
        tmp_path / "c.csv", [("PNG-SEC-9001", "Spaced School"), ("PNG-SEC-9002", "Plain")]
    )
    load_school_crosswalk(connection, path, sha)
    load(connection, (record("  Spaced School "), record("Plain")))

    rows = api.get(f"{API}/results").json()["rows"]

    assert {r["school"]["source_school_name"]: r["school"]["school_key"] for r in rows} == {
        "  Spaced School ": "PNG-SEC-9001",
        "Plain": "PNG-SEC-9002",
    }


# 2, 3. --------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("names", "unmatched", "shared"),
    [
        (("Alpha School", "alpha  SCHOOL", "Beta School"), 0, 1),  # two names, one ID
        (("Alpha School", "Gamma School"), 1, 0),  # a name with no ID
    ],
)
def test_a_version_whose_names_do_not_map_one_to_one_is_refused_on_every_route(
    api, connection, tmp_path, names, unmatched, shared
):
    path, sha = write_crosswalk(tmp_path / "c.csv", ONE_TWO)
    load_school_crosswalk(connection, path, sha)
    load(connection, tuple(record(n) for n in names))

    for route in ("/results", "/inputs", "/schools/by-key/PNG-SEC-9001", "/exports/top.csv"):
        response = api.get(API + route)
        assert response.status_code == 409, (route, response.text)
        error = response.json()["error"]
        assert error["code"] == "school_ids_unresolved"
        assert (error["details"]["unmatched"], error["details"]["shared"]) == (unmatched, shared)


# 4, 5, 6. ----------------------------------------------------------------------------------


def test_loading_the_same_file_twice_reports_no_change_the_second_time(connection, tmp_path):
    path, sha = write_crosswalk(tmp_path / "c.csv", ONE_TWO)

    first = load_school_crosswalk(connection, path, sha)
    second = load_school_crosswalk(connection, path, sha)

    assert first.inserted == ["PNG-SEC-9001", "PNG-SEC-9002"]
    assert (second.inserted, second.updated, second.unchanged) == ([], [], 2)
    assert "no change" in second.lines()[0]


def test_a_correction_that_keeps_every_id_updates_in_place(connection, tmp_path):
    path, sha = write_crosswalk(tmp_path / "a.csv", ONE_TWO)
    load_school_crosswalk(connection, path, sha)
    # A new school, a respelled name with the same normalized form, and moved coordinates.
    rows = [
        ("PNG-SEC-9001", "ALPHA School"),
        ("PNG-SEC-9002", "Beta School"),
        ("PNG-SEC-9003", "Gamma School"),
    ]
    path, sha = write_crosswalk(tmp_path / "b.csv", rows, lon="147.3")

    report = load_school_crosswalk(connection, path, sha)

    assert (report.inserted, report.updated) == (["PNG-SEC-9003"], ["PNG-SEC-9001", "PNG-SEC-9002"])
    assert crosswalk(connection)["PNG-SEC-9001"] == "ALPHA School"


@pytest.mark.parametrize(
    ("rows", "reason"),
    [
        ([("PNG-SEC-9001", "Beta School"), ("PNG-SEC-9002", "Alpha School")], "another school's name"),
        ([("PNG-SEC-9001", "Alpha School"), ("PNG-SEC-9003", "Beta School")], "not in the file"),
        ([("PNG-SEC-9001", "Alpha School")], "not in the file"),
    ],
    ids=["swapped", "renumbered", "dropped"],
)
def test_a_reload_that_breaks_a_permanent_id_is_refused_and_changes_nothing(
    connection, tmp_path, rows, reason
):
    path, sha = write_crosswalk(tmp_path / "a.csv", ONE_TWO)
    load_school_crosswalk(connection, path, sha)
    before = crosswalk(connection)
    path, sha = write_crosswalk(tmp_path / "b.csv", rows)

    with pytest.raises(CrosswalkRefused, match=reason):
        load_school_crosswalk(connection, path, sha)

    assert crosswalk(connection) == before


def test_a_school_given_a_second_id_is_refused(connection, tmp_path):
    path, sha = write_crosswalk(tmp_path / "a.csv", ONE_TWO)
    load_school_crosswalk(connection, path, sha)
    rows = [*ONE_TWO, ("PNG-SEC-9003", "alpha school")]
    path, sha = write_crosswalk(tmp_path / "b.csv", rows)

    with pytest.raises(CrosswalkRefused, match="same name as PNG-SEC-9001"):
        load_school_crosswalk(connection, path, sha)


def test_a_file_with_one_byte_changed_is_refused_before_anything_is_read(connection, tmp_path):
    path, sha = write_crosswalk(tmp_path / "c.csv", ONE_TWO)
    path.write_bytes(path.read_bytes().replace(b"Alpha", b"Alphb"))

    with pytest.raises(CrosswalkRefused, match="SHA-256 mismatch"):
        load_school_crosswalk(connection, path, sha)
    assert crosswalk(connection) == {}


def test_the_command_refuses_any_file_but_the_pinned_one_and_exits_non_zero(
    connection, database_url, tmp_path, monkeypatch, capsys
):
    monkeypatch.setenv("DATABASE_URL", database_url)
    path, _ = write_crosswalk(tmp_path / "c.csv", ONE_TWO)

    assert main([str(path)]) == 1
    assert "SHA-256 mismatch" in capsys.readouterr().err
    assert crosswalk(connection) == {}


def test_the_document_pins_the_hash_the_loader_enforces():
    assert f"`{PINNED_SHA256}`" in DOC.read_text(encoding="utf-8")


@pytest.mark.parametrize(
    "bad",
    ["PNG-SEC-901,Alpha School,147,-6,,", "PNG-SEC-9001,Alpha School,nan,-6,,", "PNG-SEC-9001,  ,147,-6,,"],
    ids=["short-id", "nan", "blank-name"],
)
def test_a_malformed_row_is_refused(connection, tmp_path, bad):
    body = (HEADER + bad + "\n").encode()
    path = tmp_path / "c.csv"
    path.write_bytes(body)

    with pytest.raises(CrosswalkRefused):
        load_school_crosswalk(connection, path, hashlib.sha256(body).hexdigest())


# 7. -----------------------------------------------------------------------------------------


# The key the API answered with for AWK[7] before permanent IDs, in version "synthetic-v1".
OLD_KEY = "521c380ccd4eb8405e00621adc037ddb"


def test_a_key_made_before_ids_opens_its_school_after_a_newer_version_becomes_the_default(api, connection):
    loaded = load_synthetic(connection, api_records())
    served_before_ids(connection, loaded.input_version)
    load_with_ids(connection, api_records(), "synthetic-v2")
    store.set_default_input_version(connection, "synthetic-v2")
    assert api.get(f"{API}/rules").json()["input_versions"][0]["input_version"] == "synthetic-v2"

    inputs = api.get(f"{API}/inputs").json()
    detail = api.get(f"{API}/schools/by-key/{OLD_KEY}").json()

    assert inputs["input_version"] == "synthetic-v2"
    assert next(s for s in inputs["schools"] if s["source_school_name"] == AWK[7])["legacy_keys"] == [OLD_KEY]
    assert detail["input_version"] == "synthetic-v2"
    assert detail["school"]["school_key"] == loaded.keys[AWK[7]]
    assert detail["school"]["source_school_name"] == AWK[7]
    # The version that was served then still opens it too.
    pinned = api.get(f"{API}/schools/by-key/{OLD_KEY}", params={"input_version": "synthetic-v1"}).json()
    assert pinned["school"]["school_key"] == loaded.keys[AWK[7]]


def test_a_version_loaded_after_ids_gives_no_old_keys(api, connection):
    load_synthetic(connection, api_records())  # never recorded as served before IDs

    inputs = api.get(f"{API}/inputs").json()["schools"]

    assert {tuple(s["legacy_keys"]) for s in inputs} == {()}
    assert api.get(f"{API}/schools/by-key/{OLD_KEY}").status_code == 404


def test_010_records_the_versions_loaded_before_it_and_no_later_one(connection_before_crosswalk):
    connection = connection_before_crosswalk
    load(connection, (record("Before School"),), "served-before")
    migration = SQL_DIR / "010_school_crosswalk.sql"

    apply_migrations(connection, [migration])
    load(connection, (record("After School"),), "loaded-after")
    apply_migrations(connection, [migration])  # applied again, as an operator might

    assert rows(connection, "select input_version from school_key_legacy_versions") == [
        {"input_version": "served-before"}
    ]


# 8. -----------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("rows_", "reason"),
    [
        ([("PNG-SEC-9001", "Alpha Schol"), ("PNG-SEC-9002", "Beta School")], "case and spacing"),
        # Two IDs whose names differ only by a tab: one name to normalize_join_key, refused before the unique index.
        (
            [
                ("PNG-SEC-9001", "Alpha School"),
                ("PNG-SEC-9002", "Beta School"),
                ("PNG-SEC-9003", "beta\tSchool"),
            ],
            "same name",
        ),
    ],
    ids=["respelled", "same-name-in-sql"],
)
def test_the_loader_refuses_by_the_databases_own_name_rule(connection, tmp_path, rows_, reason):
    path, sha = write_crosswalk(tmp_path / "a.csv", ONE_TWO)
    load_school_crosswalk(connection, path, sha)
    path, sha = write_crosswalk(tmp_path / "b.csv", rows_)

    with pytest.raises(CrosswalkRefused, match=reason):
        load_school_crosswalk(connection, path, sha)
