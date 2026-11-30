"""Load the school crosswalk, the permanent ID of every school, into ``school_crosswalk``.

    python -m app.ingestion.load_school_crosswalk <path to school-crosswalk.csv>

The file is kept outside the repository (docs/school-crosswalk.md). The repository holds only its SHA-256, pinned
here, and a file with any other hash is refused before a row is read.

An ID is permanent, and input versions find their schools by name, so the load is refused when the file gives an
existing ID a name that differs under ``normalize_join_key`` (a respelling, not only a change of case or spacing),
gives two IDs one name, or leaves out an ID that is loaded. These checks run in the database, with the same
``normalize_join_key`` the reads use. Coordinates, the administrative code, the Mosaic match, and a name's case and
spacing are updated. Everything is written in one transaction, and loading the same file again changes nothing.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import math
import re
import sys
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path

import psycopg
from psycopg.rows import tuple_row

from ..screening_queries import UnresolvedSchoolIds, resolve_school_ids
from ..settings import get_settings

# The approved crosswalk of 2026-11-30. docs/school-crosswalk.md states the same hash.
PINNED_SHA256 = "05fc9c3ec1673fb250cf9929b169f18ac4204a93f31f833468e3cb12eadc210e"

COLUMNS = ("school_id", "school_name", "lon", "lat", "admin2_code", "mosaic_entity_id")
ID_PATTERN = re.compile(r"PNG-SEC-[0-9]{4}")


class CrosswalkRefused(Exception):
    """The file is not the pinned crosswalk, is malformed, or would break a permanent ID."""


@dataclass(frozen=True)
class CrosswalkRow:
    school_id: str
    school_name: str
    longitude: float
    latitude: float
    admin2_code: str | None
    mosaic_entity_id: str | None


@dataclass
class CrosswalkReport:
    sha256: str
    inserted: list[str] = field(default_factory=list)
    updated: list[str] = field(default_factory=list)
    unchanged: int = 0
    # Each loaded input version, and whether all of its schools now resolve to one ID each.
    versions: dict[str, str] = field(default_factory=dict)

    def lines(self) -> list[str]:
        changed = bool(self.inserted or self.updated)
        lines = [
            f"crosswalk sha256 {self.sha256}: "
            + (
                f"inserted {len(self.inserted)}, updated {len(self.updated)}, unchanged {self.unchanged}"
                if changed
                else f"no change ({self.unchanged} IDs already loaded)"
            )
        ]
        lines += [f"  updated: {school_id}" for school_id in self.updated]
        lines += [f"input version {name}: {state}" for name, state in self.versions.items()]
        return lines


def _number(value: str, low: float, high: float, what: str, line: int) -> float:
    try:
        number = float(value)
    except ValueError:
        raise CrosswalkRefused(f"line {line}: {what} {value!r} is not a number") from None
    if not math.isfinite(number) or not low <= number <= high:
        raise CrosswalkRefused(f"line {line}: {what} {value!r} is outside {low} to {high}")
    return number


def parse_crosswalk(
    content: bytes, expected_sha256: str = PINNED_SHA256
) -> tuple[str, tuple[CrosswalkRow, ...]]:
    """The file's SHA-256 and rows, once its hash is the pinned one and every row is well formed."""
    digest = hashlib.sha256(content).hexdigest()
    if digest != expected_sha256:
        raise CrosswalkRefused(
            f"SHA-256 mismatch: the file is {digest}, the pinned crosswalk is {expected_sha256}"
        )
    try:
        text = content.decode("utf-8")
    except UnicodeDecodeError as error:
        raise CrosswalkRefused(f"the file is not UTF-8: {error}") from None
    reader = csv.reader(io.StringIO(text, newline=""))
    header = next(reader, None)
    if tuple(header or ()) != COLUMNS:
        raise CrosswalkRefused(f"the header must be {','.join(COLUMNS)}, not {','.join(header or ())}")
    rows: list[CrosswalkRow] = []
    ids: dict[str, int] = {}
    for line, cells in enumerate(reader, start=2):
        if len(cells) != len(COLUMNS):
            raise CrosswalkRefused(f"line {line}: {len(cells)} cells, not {len(COLUMNS)}")
        school_id, name, lon, lat, admin2_code, mosaic_entity_id = cells
        if not ID_PATTERN.fullmatch(school_id):
            raise CrosswalkRefused(
                f"line {line}: {school_id!r} is not an ID of the form PNG-SEC- and four digits"
            )
        if school_id in ids:
            raise CrosswalkRefused(f"line {line}: {school_id} is also on line {ids[school_id]}")
        if not name.strip():
            raise CrosswalkRefused(f"line {line}: {school_id} has no name")
        ids[school_id] = line
        rows.append(
            CrosswalkRow(
                school_id,
                name,
                _number(lon, -180, 180, "lon", line),
                _number(lat, -90, 90, "lat", line),
                admin2_code or None,
                mosaic_entity_id or None,
            )
        )
    if not rows:
        raise CrosswalkRefused("the file has no rows")
    return digest, tuple(rows)


def _check_permanence(cursor: psycopg.Cursor, rows: Sequence[CrosswalkRow]) -> None:
    """Refuse a file that gives two IDs one name, drops an ID, or gives one another school's name.

    The file's rows go to a temporary table first, so names are compared by the database's ``normalize_join_key``.
    """
    cursor.execute(
        "create temporary table crosswalk_incoming (school_id text primary key, school_name text not null) "
        "on commit drop"
    )
    with cursor.copy("copy crosswalk_incoming (school_id, school_name) from stdin") as copy:
        for row in rows:
            copy.write_row((row.school_id, row.school_name))
    cursor.execute(
        "select min(school_id), max(school_id) from crosswalk_incoming "
        "group by normalize_join_key(school_name) having count(*) > 1 order by 1 limit 1"
    )
    shared = cursor.fetchone()
    if shared:
        raise CrosswalkRefused(f"{shared[1]} has the same name as {shared[0]}")
    cursor.execute(
        "select count(*), min(school_id) from school_crosswalk c "
        "where not exists (select from crosswalk_incoming i where i.school_id = c.school_id)"
    )
    missing, first = cursor.fetchone()
    if missing:
        raise CrosswalkRefused(f"{missing} loaded IDs are not in the file, starting with {first}")
    cursor.execute(
        "select min(c.school_id) from school_crosswalk c join crosswalk_incoming i using (school_id) "
        "where c.school_name_norm is distinct from normalize_join_key(i.school_name)"
    )
    (renamed,) = cursor.fetchone()
    if renamed:
        raise CrosswalkRefused(
            f"the file gives {renamed} another school's name; a name may change only in case and spacing"
        )


def load_school_crosswalk(
    connection: psycopg.Connection, path: Path, expected_sha256: str = PINNED_SHA256
) -> CrosswalkReport:
    """Load the crosswalk at ``path`` in one transaction, after the checks in the module docstring."""
    digest, rows = parse_crosswalk(path.read_bytes(), expected_sha256)
    report = CrosswalkReport(digest)
    with connection.transaction(), connection.cursor(row_factory=tuple_row) as cursor:
        # Two loads at once would each check permanence against rows the other is changing.
        cursor.execute("lock table school_crosswalk in exclusive mode")
        cursor.execute(
            "select school_id, school_name, longitude, latitude, admin2_code, mosaic_entity_id from school_crosswalk"
        )
        current = {row[0]: CrosswalkRow(*row) for row in cursor.fetchall()}
        _check_permanence(cursor, rows)
        for row in rows:
            before = current.get(row.school_id)
            if before == row:
                report.unchanged += 1
                continue
            cursor.execute(
                "insert into school_crosswalk "
                "(school_id, school_name, longitude, latitude, admin2_code, mosaic_entity_id) "
                "values (%s, %s, %s, %s, %s, %s) on conflict (school_id) do update set "
                "school_name = excluded.school_name, longitude = excluded.longitude, latitude = excluded.latitude, "
                "admin2_code = excluded.admin2_code, mosaic_entity_id = excluded.mosaic_entity_id",
                (
                    row.school_id,
                    row.school_name,
                    row.longitude,
                    row.latitude,
                    row.admin2_code,
                    row.mosaic_entity_id,
                ),
            )
            (report.inserted if before is None else report.updated).append(row.school_id)
        cursor.execute("select input_version from screening_input_versions order by input_version")
        for (input_version,) in cursor.fetchall():
            try:
                count = len(resolve_school_ids(connection, input_version))
                report.versions[input_version] = f"all {count} schools have an ID"
            except UnresolvedSchoolIds as error:
                report.versions[input_version] = (
                    f"not served: {error.unmatched} schools with no ID, {error.shared} sharing one"
                )
    return report


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Load the school crosswalk, the permanent ID of every school."
    )
    parser.add_argument("path", type=Path, help="The crosswalk CSV, kept outside the repository.")
    args = parser.parse_args(argv)
    database_url = get_settings().database_url
    if not database_url:
        print("error: DATABASE_URL is not set", file=sys.stderr)
        return 2
    try:
        with psycopg.connect(database_url) as connection:
            report = load_school_crosswalk(connection, args.path)
    except (CrosswalkRefused, OSError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    except psycopg.Error as error:
        print(f"error: database: {error}", file=sys.stderr)
        return 1
    print("\n".join(report.lines()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
