"""Reads that the screening API adds to ``screening_store``: version listing, run choice and school identities.

Nothing here recomputes a score.
A school's identity is the source name, byte for byte, with the province, district and locality of the input version,
and the coordinates of the matching row of ``schools`` when the ingestion linked one.
Its key is its permanent ID from ``school_crosswalk``, the same in every input version.
"""

from __future__ import annotations

import hashlib
import re
import uuid
from dataclasses import dataclass
from typing import Any

import psycopg
from psycopg.rows import dict_row, tuple_row

from . import screening_store as store
from .errors import ApiError


@dataclass(frozen=True)
class VersionEntry:
    version: store.InputVersion
    rules_available: tuple[str, ...]
    is_default: bool


def legacy_school_key(input_version: str, source_school_name: str) -> str:
    """The key a school had before permanent IDs: derived from the input version and the exact name."""
    digest = hashlib.sha256(f"{input_version}\x00{source_school_name}".encode()).hexdigest()
    return digest[:32]


def legacy_school_ids(connection: psycopg.Connection) -> dict[str, str]:
    """Each key from before permanent IDs, to its school's ID.

    The keys are those of the versions served before IDs (``school_key_legacy_versions``), because links and saved
    views made then carry them. They map to the ID whatever version is served now, so an old link keeps opening its
    school after the default version changes. A name with no ID has no entry.
    """
    with connection.cursor(row_factory=tuple_row) as cursor:
        cursor.execute(
            "select i.input_version, i.source_school_name, c.school_id from school_key_legacy_versions v "
            "join screening_inputs i using (input_version) "
            "join school_crosswalk c on c.school_name_norm = i.source_school_name_norm"
        )
        return {legacy_school_key(version, name): school_id for version, name, school_id in cursor.fetchall()}


class UnresolvedSchoolIds(ApiError):
    """An input version some of whose schools have no permanent ID, or share one. Serving it would key a school
    by a guess, so none of it is served."""

    def __init__(self, input_version: str, unmatched: int, shared: int) -> None:
        super().__init__(
            f"Input version {input_version!r} has {unmatched} schools with no permanent ID and {shared} that share "
            "one. Load the school crosswalk that covers it.",
            status_code=409,
            code="school_ids_unresolved",
            details={"input_version": input_version, "unmatched": unmatched, "shared": shared},
        )
        self.unmatched = unmatched
        self.shared = shared


def resolve_school_ids(connection: psycopg.Connection, input_version: str) -> dict[str, str]:
    """Each school name of a version, as stored, to its permanent ID, matched through ``normalize_join_key``.

    The crosswalk holds each normalized name once, so a name matches one ID or none. A version where a name matches
    none, or two names match one ID, is refused whole with ``UnresolvedSchoolIds``.
    """
    with connection.cursor(row_factory=tuple_row) as cursor:
        cursor.execute(
            "select i.source_school_name, c.school_id from screening_inputs i "
            "left join school_crosswalk c on c.school_name_norm = i.source_school_name_norm "
            "where i.input_version = %s",
            (input_version,),
        )
        found = dict(cursor.fetchall())
    ids = [school_id for school_id in found.values() if school_id is not None]
    unmatched = len(found) - len(ids)
    shared = len(ids) - len(set(ids))
    if unmatched or shared:
        raise UnresolvedSchoolIds(input_version, unmatched, shared)
    return found


@dataclass(frozen=True)
class SchoolIdentity:
    school_key: str
    school_id: uuid.UUID | None
    source_school_name: str
    province: str | None
    district: str | None
    locality: str | None
    latitude: float | None
    longitude: float | None


@dataclass(frozen=True)
class SchoolRow:
    """One school under one run: its identity and the stored result."""

    identity: SchoolIdentity
    result: store.ResultRow

    @property
    def name(self) -> str:
        return self.identity.source_school_name


def list_versions(connection: psycopg.Connection) -> tuple[VersionEntry, ...]:
    """Every input version, newest first, with the rules that have a stored run and whether it is the default.

    The default is the stored flag, not the position: loading a newer version does not make it the default.
    """
    with connection.cursor(row_factory=dict_row) as cursor:
        cursor.execute(
            "select v.input_version, v.description, v.source_manifest, v.input_sha256, v.record_count, v.created_at, "
            "v.is_default, coalesce(array_agg(distinct r.rule_id) filter (where r.rule_id is not null), '{}') as rules "
            "from screening_input_versions v left join screening_runs r using (input_version) "
            "group by v.input_version order by v.created_at desc, v.input_version desc"
        )
        rows: list[dict[str, Any]] = cursor.fetchall()
    return tuple(
        VersionEntry(
            store.InputVersion(**{k: v for k, v in row.items() if k not in ("rules", "is_default")}),
            tuple(sorted(row["rules"])),
            row["is_default"],
        )
        for row in rows
    )


def package_version_key(version: str) -> tuple:
    """Order package versions by their numeric parts, so that 0.10.0 is above 0.9.0."""
    return tuple(
        (0, int(part), "") if part.isdigit() else (1, 0, part)
        for part in re.findall(r"\d+|[A-Za-z]+", version)
    )


def current_runs(
    connection: psycopg.Connection, input_version: str, package_version: str | None = None
) -> dict[str, store.StoredRun]:
    """One stored run per rule for a version.

    With ``package_version`` it is the run of that engine version, if there is one.
    Without it, it is the run of the highest engine version, whatever order the runs were stored in.
    """
    chosen: dict[str, store.StoredRun] = {}
    for run in store.list_runs(connection, input_version):
        if package_version is not None and run.package_version != package_version:
            continue
        best = chosen.get(run.rule_id)
        if best is None or package_version_key(run.package_version) > package_version_key(
            best.package_version
        ):
            chosen[run.rule_id] = run
    return chosen


def read_identities(connection: psycopg.Connection, input_version: str) -> dict[str, SchoolIdentity]:
    ids = resolve_school_ids(connection, input_version)
    with connection.cursor(row_factory=dict_row) as cursor:
        cursor.execute(
            "select i.source_school_name, i.school_id, i.province, i.district, i.locality, s.latitude, s.longitude "
            "from screening_inputs i left join schools s on s.school_id = i.school_id "
            "where i.input_version = %s order by i.record_position",
            (input_version,),
        )
        return {
            row["source_school_name"]: SchoolIdentity(
                ids[row["source_school_name"]],
                **row,
            )
            for row in cursor.fetchall()
        }


def read_school_rows(connection: psycopg.Connection, run: store.StoredRun) -> tuple[SchoolRow, ...]:
    """Every school of a run in the store's reading order, joined to its identity."""
    identities = read_identities(connection, run.input_version)
    return tuple(
        SchoolRow(identities[result.source_school_name], result)
        for result in store.read_results(connection, run.run_id)
    )
