"""The default input version is a stored choice that only an operator moves (``009_default_input_version.sql``).

Each test names the failure mode it guards, DB25 to DB32 in ``SCREENING_DB_FAILURE_MODES.md``.
The records are invented.
"""

from __future__ import annotations

import os
import subprocess
import sys
import threading
from dataclasses import replace
from pathlib import Path

import psycopg
import pytest
from app import screening_store as store
from screening_api_helpers import api_records, load_synthetic
from screening_db_helpers import DEFAULT_VERSION_MIGRATION, load, scalar

API_ROOT = Path(__file__).resolve().parents[1]
API = "/api/v1/screening"


def other_records():
    """The invented schools with one changed value, so the records hash to another version."""
    records = api_records()
    return (replace(records[0], aqi_p95_selected=55.0), *records[1:])


def defaults(connection) -> list[str]:
    with connection.cursor() as cursor:
        cursor.execute("select input_version from screening_input_versions where is_default order by 1")
        return [row[0] for row in cursor.fetchall()]


def run_command(database_url: str, *args: str):
    return subprocess.run(
        [sys.executable, "-m", "app.ingestion.set_default_input_version", *args],
        cwd=API_ROOT,
        env={**os.environ, "DATABASE_URL": database_url},
        capture_output=True,
        text=True,
        timeout=60,
    )


def test_a_load_never_moves_the_default(api, connection):  # DB25
    load_synthetic(connection, version="paper-v1")  # the first version, so the default
    load(connection, other_records(), "mosaic-v2")  # a newer version
    load(connection, api_records(), "paper-v1")  # a rerun of the default
    load(connection, other_records(), "mosaic-v2")  # a rerun of the newer one

    assert defaults(connection) == ["paper-v1"]
    listing = api.get(f"{API}/input-versions").json()
    assert listing["default_input_version"] == "paper-v1"
    assert [v["input_version"] for v in listing["input_versions"]] == [
        "mosaic-v2",
        "paper-v1",
    ]  # newest first
    assert api.get(f"{API}/results").json()["run"]["input_version"] == "paper-v1"


def test_the_first_load_into_an_empty_database_becomes_the_default_and_no_later_load_moves_it(
    connection,
):  # DB31
    first = load(connection, api_records(), "paper-v1")
    assert first.default_set
    assert "default input version: paper-v1 (the first version in this database)" in first.lines()
    assert defaults(connection) == ["paper-v1"]

    second = load(connection, other_records(), "mosaic-v2")
    rerun = load(connection, api_records(), "paper-v1")
    assert not second.default_set and not rerun.default_set
    assert not any(line.startswith("default input version") for line in second.lines() + rerun.lines())
    assert defaults(connection) == ["paper-v1"]


def test_a_load_into_a_database_whose_default_was_cleared_does_not_mark_itself(connection):  # DB31
    load(connection, api_records(), "paper-v1")
    connection.execute("update screening_input_versions set is_default = false")

    report = load(connection, other_records(), "mosaic-v2")

    assert not report.default_set and defaults(connection) == []


def test_two_first_loads_at_once_both_succeed_and_leave_exactly_one_default(database_url, connection):  # DB32
    def first_load(version: str, records, start: threading.Barrier, outcomes: list) -> None:
        try:
            with psycopg.connect(database_url, autocommit=True) as own:
                start.wait()
                outcomes.append(load(own, records, version))
        except Exception as error:  # reported by the assertion below
            outcomes.append(error)

    for _ in range(5):
        connection.execute("delete from screening_input_versions")
        start = threading.Barrier(2)
        outcomes: list = []
        threads = [
            threading.Thread(target=first_load, args=(v, r, start, outcomes))
            for v, r in (("paper-v1", api_records()), ("mosaic-v2", other_records()))
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        assert [o for o in outcomes if isinstance(o, Exception)] == []
        assert sorted(o.default_set for o in outcomes) == [False, True]
        marked = next(o.input_version for o in outcomes if o.default_set)
        assert defaults(connection) == [marked]


def test_the_database_refuses_a_second_default(connection):  # DB26
    load_synthetic(connection, version="paper-v1")
    load(connection, other_records(), "mosaic-v2")

    with pytest.raises(psycopg.errors.UniqueViolation):
        connection.execute(
            "update screening_input_versions set is_default = true where input_version = 'mosaic-v2'"
        )
    assert defaults(connection) == ["paper-v1"]


def test_two_switches_at_once_both_succeed_and_leave_exactly_one_default(database_url, connection):  # DB26
    load_synthetic(connection, version="paper-v1")
    load(connection, other_records(), "mosaic-v2")
    load(connection, tuple(reversed(api_records())), "third-v3")

    def switch(version: str, start: threading.Barrier, errors: list[Exception]) -> None:
        try:
            with psycopg.connect(database_url, autocommit=True) as own:
                start.wait()
                store.set_default_input_version(own, version)
        except Exception as error:  # reported by the assertion below
            errors.append(error)

    for _ in range(10):
        start = threading.Barrier(2)
        errors: list[Exception] = []
        threads = [
            threading.Thread(target=switch, args=(v, start, errors)) for v in ("mosaic-v2", "third-v3")
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        assert errors == []
        assert defaults(connection) in (["mosaic-v2"], ["third-v3"])
        store.set_default_input_version(connection, "paper-v1")


def test_with_no_default_the_api_refuses_by_name_and_a_named_version_still_works(api, connection):  # DB27
    load_synthetic(connection, version="paper-v1")
    connection.execute("update screening_input_versions set is_default = false")

    for path in ("/results", "/inputs", "/exports/top.csv", "/compare?a=additive_u&b=additive_no_u"):
        response = api.get(f"{API}{path}")
        assert response.status_code == 503, path
        error = response.json()["error"]
        assert error["code"] == "no_default_input_version" and error["details"]["known"] == ["paper-v1"], path
        assert "etag" not in response.headers and "cache-control" not in response.headers, path

    listing = api.get(f"{API}/input-versions").json()
    assert listing["default_input_version"] is None
    assert [v["is_default"] for v in listing["input_versions"]] == [False]
    assert [v["is_default"] for v in api.get(f"{API}/rules").json()["input_versions"]] == [False]

    named = api.get(f"{API}/results", params={"input_version": "paper-v1"})
    assert named.status_code == 200 and named.json()["run"]["input_version"] == "paper-v1"


def test_an_unknown_version_changes_nothing(connection, database_url):  # DB28
    load_synthetic(connection, version="paper-v1")

    with pytest.raises(store.UnknownInputVersion):
        store.set_default_input_version(connection, "no-such-version")
    assert defaults(connection) == ["paper-v1"]

    for unknown in ("no-such-version", "", " paper-v1"):
        result = run_command(database_url, unknown)
        assert result.returncode == 1, unknown
        assert "the default is unchanged" in result.stderr and "Traceback" not in result.stderr
        assert result.stdout == ""
        assert defaults(connection) == ["paper-v1"]


def test_009_marks_the_newest_version_once_and_a_rerun_keeps_the_operators_choice(
    connection_before_default_version,
):  # DB29
    connection = connection_before_default_version
    # Before 009 there is no flag, so even the first load into the empty database marks nothing.
    assert not load(connection, api_records(), "paper-v1").default_set
    load(connection, other_records(), "mosaic-v2")
    migration = DEFAULT_VERSION_MIGRATION.read_text(encoding="utf-8")

    connection.execute(migration)
    # What the API served before 009 is what it serves after: the newest version.
    assert defaults(connection) == ["mosaic-v2"]

    store.set_default_input_version(connection, "paper-v1")
    connection.execute(migration)
    assert defaults(connection) == ["paper-v1"]
    assert scalar(connection, "select count(*) from screening_input_versions where is_default") == 1


def test_009_on_a_database_with_no_version_marks_nothing(connection_before_default_version):  # DB29
    connection = connection_before_default_version
    migration = DEFAULT_VERSION_MIGRATION.read_text(encoding="utf-8")

    connection.execute(migration)
    connection.execute(migration)

    assert defaults(connection) == []


def test_the_command_moves_the_default_and_prints_old_and_new(connection, database_url):  # DB30
    load(connection, api_records(), "paper-v1")  # the first load marks itself
    load(connection, other_records(), "mosaic-v2")

    switched = run_command(database_url, "mosaic-v2")
    assert (switched.returncode, switched.stdout) == (0, "default: paper-v1 -> mosaic-v2\n"), switched.stderr
    assert defaults(connection) == ["mosaic-v2"]

    again = run_command(database_url, "mosaic-v2")
    assert (again.returncode, again.stdout) == (0, "default: mosaic-v2 -> mosaic-v2\n"), again.stderr

    connection.execute("update screening_input_versions set is_default = false")
    restored = run_command(database_url, "paper-v1")
    assert (restored.returncode, restored.stdout) == (0, "default: none -> paper-v1\n"), restored.stderr
    assert defaults(connection) == ["paper-v1"]


def test_the_command_reports_a_missing_database_url_without_a_traceback():  # DB30
    result = subprocess.run(
        [sys.executable, "-m", "app.ingestion.set_default_input_version", "paper-v1"],
        cwd=API_ROOT,
        env={k: v for k, v in os.environ.items() if k != "DATABASE_URL"},
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert result.returncode == 2 and result.stderr == "error: DATABASE_URL is not set\n"
