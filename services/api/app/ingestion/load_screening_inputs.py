"""Load the screening inputs of the study and materialize every screening rule from them.

    python -m app.ingestion.load_screening_inputs --input-version <id> \
        --reference-root <methodology dir> --datasets-root <datasets dir> [--description <text>] \
        [--persistence <rule>=<path under the reference root>]... [--persistence-sha256 <rule>=<hash>]...
        [--mosaic-release <release id> --archive-dir <dir> | --from-archive <archived body>]

The three source tables go through the engine's input contract (``assemble_frame``, ``parse_records``),
the records are stored as one input version, and all registered rules are run and stored.
Everything is written in one transaction.

Rerunning with identical inputs changes nothing.
The first version loaded into a database that holds none becomes the default the API serves.
Once any version exists, a load never changes the default; ``set_default_input_version`` does that.
An existing version with a different input hash is refused, and so is a stored run that no longer equals the engine's output.
Schools that match no row of ``schools`` are stored with a null ``school_id`` and listed in the output.

``--persistence <rule>=<path>`` also stores the top-20 persistence numbers of the experiment behind that rule
(see ``read_persistence_source``). Give it once per rule: ``additive_u`` (the circulated paper's experiment, with
urgency) and ``additive_no_u`` (the revised paper's experiment, without it) are the rules that can have a set.
Each file is checked against its own experiment's record: its recorded hash, its receipt and its named persistent list.
The experiment must have run on this version's inputs: a version built from a dataset body takes numbers only from an
experiment whose receipt's ``input_dataset`` names the same body SHA-256, and a version of the study's files only from
an experiment that names none.
Its school names are joined to the version's schools through ``normalize_join_key``.
A name that matches no school or several refuses the whole load, and a stored set that differs from the file is never overwritten.

``--mosaic-release <id>`` takes the six fields Mosaic supplies from its ``school`` dataset of that exact release
instead (``mosaic_dataset``), with ``MOSAIC_API_URL`` and the key in ``MOSAIC_API_KEY``. Every other field still
comes from the raw school table and EXP-15; EXP-20 is not read. The schools are matched to the dataset's rows through
the crosswalk's permanent IDs. The body goes to ``--archive-dir`` under a temporary name and is renamed into place
only once the load commits, so a refused load leaves nothing there; ``--from-archive <path>`` rebuilds the same version
from that file with no network. ``source_manifest`` records the release, the dataset version, the ETag, the body's
SHA-256 and the crosswalk's, and ``screening_input_provenance`` what Mosaic said about each value.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import re
import sys
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from pathlib import Path, PurePosixPath
from typing import Any

import pandas as pd
import psycopg
from psycopg import sql
from psycopg.rows import tuple_row
from psycopg.types.json import Json
from school_scoring.screening import (
    INPUT_CONTRACT,
    InputContractError,
    SchoolRecord,
    ScreeningRun,
    Table,
    assemble_frame,
    get_rule,
    parse_records,
    prepare,
    records_sha256,
    screen_all,
)

from .. import screening_store as store
from ..settings import get_settings
from . import mosaic_dataset as mosaic

# Where each source table of the study lives, relative to the root named by ``root``.
SOURCE_FILES: tuple[tuple[Table, str, str], ...] = (
    (Table.RAW_SCHOOLS, "datasets", "png_curated_sec_schools_access_v3_clean.csv"),
    (
        Table.PREPARED_SCHOOLS,
        "reference",
        "experiments/nightlights/EXP-15-v0.1.0-20261008/results/tables/prepared_current_school_data.csv",
    ),
    (
        Table.ENVIRONMENT_FEATURES,
        "reference",
        "experiments/environment/EXP-20-v0.1.0-20261012/features/results/environment_features.csv",
    ),
)


# A version built from Mosaic's dataset reads only the raw table and EXP-15 (decision 3 of docs/mosaic-input.md):
# Mosaic replaces EXP-20 and the three Mosaic-supplied columns of the other two.
APP_FILES = tuple(entry for entry in SOURCE_FILES if entry[0] is not Table.ENVIRONMENT_FEATURES)

# Every source table lists the schools under this column; the engine joins the tables on it.
KEY_COLUMN = INPUT_CONTRACT[0].source_column


class ScreeningLoadError(Exception):
    """The load was refused. Nothing was written."""


class VersionConflict(ScreeningLoadError):
    """The input version exists with a different input hash."""


class InputsConflict(ScreeningLoadError):
    """The stored input rows of a version no longer equal its records."""


class RunConflict(ScreeningLoadError):
    """A stored run differs from what the engine produces for the same version, rule and package version."""


class PersistenceConflict(ScreeningLoadError):
    """The stored persistence numbers of a version differ from the file."""


class ProvenanceConflict(ScreeningLoadError):
    """The stored provenance of a version differs from what the dataset says now."""


@dataclass(frozen=True)
class LoadReport:
    input_version: str
    version_created: bool
    record_count: int
    input_sha256: str
    runs_created: tuple[str, ...]
    runs_unchanged: tuple[str, ...]
    matched: int
    unmatched: tuple[str, ...]
    ambiguous: tuple[str, ...]
    links_changed: int
    # What happened to the persistence set of each rule that was supplied, by rule id.
    persistence: dict[str, str] = field(default_factory=dict)
    # True when this load was the first version in the database and marked itself as the default.
    default_set: bool = False
    # The default after the load, when the database has the flag (009) and a version carries it.
    default_input_version: str | None = None

    def lines(self) -> list[str]:
        state = "created" if self.version_created else "already present with identical inputs"
        lines = [
            f"input version {self.input_version}: {state} ({self.record_count} records, sha256 {self.input_sha256})",
            f"runs created: {', '.join(self.runs_created) or 'none'}",
            f"runs unchanged: {', '.join(self.runs_unchanged) or 'none'}",
            f"schools: matched {self.matched}, unmatched {len(self.unmatched)}, "
            f"ambiguous {len(self.ambiguous)}, links changed {self.links_changed}",
        ]
        lines += [f"  unmatched: {name!r}" for name in self.unmatched]
        lines += [f"  ambiguous: {name!r}" for name in self.ambiguous]
        lines += [f"persistence {rule_id}: {state}" for rule_id, state in self.persistence.items()]
        if self.default_set:
            lines.append(f"default input version: {self.input_version} (the first version in this database)")
        else:
            lines.append(f"default: unchanged ({self.default_input_version or 'none set'})")
        return lines


def read_source_tables(
    reference_root: Path, datasets_root: Path, files: Sequence[tuple[Table, str, str]] = SOURCE_FILES
) -> tuple[dict[Table, pd.DataFrame], list[dict[str, str]]]:
    """Read the study's source tables and describe each by its relative path and SHA-256."""
    roots = {"reference": Path(reference_root), "datasets": Path(datasets_root)}
    tables: dict[Table, pd.DataFrame] = {}
    manifest = []
    for table, root, relative in files:
        path = roots[root] / relative
        if not path.is_file():
            raise ScreeningLoadError(f"source table not found: {root} root / {relative}")
        try:
            tables[table] = pd.read_csv(path, float_precision="round_trip")
        except (pd.errors.ParserError, pd.errors.EmptyDataError, UnicodeDecodeError) as error:
            raise ScreeningLoadError(
                f"source table {root} root / {relative} cannot be read: {error}"
            ) from error
        if KEY_COLUMN not in tables[table].columns:
            raise ScreeningLoadError(f"{table.value} has no column {KEY_COLUMN!r}")
        manifest.append(
            {
                "table": table.value,
                "root": root,
                "path": relative,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            }
        )
    return tables, manifest


# ---------------------------------------------------------------------------------------------
# A version built from Mosaic's school dataset: the app's own columns from its files, Mosaic's six from the dataset.
# ---------------------------------------------------------------------------------------------

_CROSSWALK_IDS = """
select n.name, c.school_id
from unnest(%(names)s::text[]) with ordinality as n(name, position)
left join school_crosswalk c on c.school_name_norm = normalize_join_key(n.name)
order by n.position
"""


def crosswalk_ids(
    connection: psycopg.Connection, names: Sequence[str]
) -> tuple[dict[str, str], list[str], str]:
    """Each school name's permanent ID, matched as the API matches it, every ID the crosswalk holds, and its hash.

    A name with no ID, or two names with one, refuses the load: Mosaic's values would land on a guessed school.
    """
    ids = dict(_fetch(connection, _CROSSWALK_IDS, {"names": list(names)}))
    unmatched = [name for name, school_id in ids.items() if school_id is None]
    owners: dict[str, list[str]] = {}
    for name, school_id in ids.items():
        if school_id is not None:
            owners.setdefault(school_id, []).append(name)
    shared = {school_id: listed for school_id, listed in owners.items() if len(listed) > 1}
    if unmatched or shared:
        raise ScreeningLoadError(
            f"the crosswalk does not give every school one permanent ID: {len(unmatched)} name(s) have none "
            f"{unmatched[:5]!r}, and {len(shared)} ID(s) are shared {list(shared)[:5]}. "
            "Load the school crosswalk that covers these files. Nothing was loaded."
        )
    rows = _fetch(connection, "select school_id, school_name from school_crosswalk", ())
    return ids, [row[0] for row in rows], mosaic.crosswalk_sha256(rows)


def mosaic_records(
    tables: Mapping[Table, pd.DataFrame], dataset: mosaic.MosaicDataset, ids: Mapping[str, str]
) -> tuple[tuple[SchoolRecord, ...], tuple[store.Provenance, ...]]:
    """The engine's records, in the raw table's order, with Mosaic's six fields, and what Mosaic said of each."""
    names = tables[Table.RAW_SCHOOLS][KEY_COLUMN].tolist()
    columns: dict[str, list[Any]] = {}
    for input_field in INPUT_CONTRACT:
        if input_field.name in mosaic.MOSAIC_FIELDS:
            columns[input_field.name] = [dataset.values[ids[name]][input_field.name].value for name in names]
            continue
        table = tables[input_field.source_table]
        if table[KEY_COLUMN].tolist() != names:
            raise ScreeningLoadError(
                f"{input_field.source_table.value} lists different schools or a different order"
            )
        if input_field.source_column not in table.columns:
            raise ScreeningLoadError(
                f"{input_field.source_table.value} has no column {input_field.source_column!r}"
            )
        columns[input_field.name] = table[input_field.source_column].tolist()
    # object dtype, so a column that is all None stays None rather than becoming NaN or a boolean column.
    records = parse_records(
        pd.DataFrame({name: pd.Series(values, dtype=object) for name, values in columns.items()})
    )
    column_of = {c.field: c.column for c in mosaic.SCORED_COLUMNS}
    provenance = tuple(
        store.Provenance(
            school_id=ids[name],
            field_name=field_name,
            source_column=column_of[field_name],
            status=value.status,
            confidence_level=value.confidence_level,
            reason_code=value.reason_code,
            source_ids=dataset.sources[field_name],
        )
        for name in names
        for field_name, value in dataset.values[ids[name]].items()
    )
    return records, provenance


def build_mosaic_version(
    connection: psycopg.Connection,
    reference_root: Path,
    datasets_root: Path,
    body: mosaic.MosaicBody,
) -> tuple[tuple[SchoolRecord, ...], list[dict[str, str]], tuple[store.Provenance, ...]]:
    """Records, manifest and provenance of a version from the app's files and one Mosaic body. Writes nothing."""
    dataset = mosaic.parse_dataset(body)
    tables, manifest = read_source_tables(reference_root, datasets_root, APP_FILES)
    names = tables[Table.RAW_SCHOOLS][KEY_COLUMN].tolist()
    if not all(isinstance(name, str) for name in names):
        raise ScreeningLoadError(f"{Table.RAW_SCHOOLS.value} has a school with no name")
    ids, every_id, crosswalk = crosswalk_ids(connection, names)
    mosaic.check_keys(dataset, every_id, body, crosswalk)
    records, provenance = mosaic_records(tables, dataset, ids)
    return records, [*manifest, mosaic.manifest_entry(body, dataset, crosswalk)], provenance


# ---------------------------------------------------------------------------------------------
# Persistence of top-20 membership: the recorded experiment's table, read and checked before the database is touched.
# ---------------------------------------------------------------------------------------------

# An experiment's numbers describe the one rule whose factors it drew shares for: the circulated paper's experiment
# included urgency, the revised paper's left it out. ``store.PERSISTENCE_RULE_IDS`` lists the rules that can have a set.
# The file's own convention: a school is persistent at lower top-20 frequency 0.80 in every setting.
PERSISTENCE_THRESHOLD = 0.80
PERSISTENCE_FLAG_COLUMN = "persistent_at_0_80_all_settings"
PERSISTENCE_COUNT_KEY = "persistent_investigation_count_at_0_80_all_settings"
PERSISTENCE_FLAGGED_KEY = "persistent_investigation_candidates"
# What an experiment keeps beside its table: the hashes of its outputs, and how many schools sit near the threshold.
ARTIFACT_HASHES_FILE = "artifact_hashes.json"
THRESHOLD_ADJACENCY_FILE = "threshold_adjacency.json"
SHA256 = re.compile(r"[0-9a-f]{64}")
EXPERIMENT_FOLDER = re.compile(r"EXP-[A-Za-z0-9._-]+")


@dataclass(frozen=True)
class PersistenceSource:
    """The persistence table as the file states it, keyed by school name as the file spells it."""

    rule_id: str
    experiment_id: str
    source_path: str
    source_sha256: str
    draws: int
    threshold: float
    settings: tuple[store.PersistenceSetting, ...]
    rows: tuple[tuple[str, tuple[float, ...]], ...]
    # The names the experiment's receipt lists as persistent, spelled as the receipt spells them.
    receipt_flagged: tuple[str, ...]
    # The SHA-256 of the dataset body the experiment ran on, as its receipt names it; None for the study's own files.
    input_dataset_sha256: str | None = None


def _persistence_receipt(path: Path) -> dict[str, Any]:
    if not path.is_file():
        raise ScreeningLoadError(f"persistence receipt not found next to the file: {path.name}")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (ValueError, UnicodeDecodeError) as error:
        raise ScreeningLoadError(f"persistence receipt {path.name} cannot be read: {error}") from error


def _frequency(text: str, name: str, column: str) -> float:
    try:
        value = float(text)
    except ValueError:
        raise ScreeningLoadError(
            f"persistence file: {name!r} has {text!r} in {column}, not a number"
        ) from None
    if not (math.isfinite(value) and 0 <= value <= 1):
        raise ScreeningLoadError(f"persistence file: {name!r} has {text!r} in {column}, outside 0 to 1")
    return value


def _recorded_sha256(path: Path, relative: PurePosixPath) -> str | None:
    """The hash that the experiment recorded for this file in ``artifact_hashes.json``, if it keeps such a record.

    The record names files from the repository root, so an entry matches when its trailing path parts are
    ``relative``. A record that exists must list the file exactly once: a file it does not list is not the experiment's.
    """
    record = path.parent / ARTIFACT_HASHES_FILE
    if not record.is_file():
        return None
    try:
        artifacts = json.loads(record.read_text(encoding="utf-8"))["artifacts"]
        found = [
            entry["sha256"]
            for name, entry in artifacts.items()
            if PurePosixPath(name).parts[-len(relative.parts) :] == relative.parts
        ]
    except (ValueError, KeyError, TypeError, AttributeError, UnicodeDecodeError) as error:
        raise ScreeningLoadError(f"{ARTIFACT_HASHES_FILE} cannot be read: {error!r}") from error
    if len(found) != 1 or not isinstance(found[0], str) or not SHA256.fullmatch(found[0]):
        raise ScreeningLoadError(
            f"{ARTIFACT_HASHES_FILE} records {len(found)} hash(es) for {relative.name}, not exactly one valid SHA-256"
        )
    return found[0]


def _check_urgency_matches_rule(receipt: dict[str, Any], rule_id: str) -> None:
    """The experiment must have drawn shares for the factors of the rule it is stored for.

    An experiment that gave urgency a weight describes the urgency-included rule, and one that did not describes the
    urgency-omitted rule. Storing it under the other rule would put a result on a rule it does not describe.
    """
    try:
        weights = receipt["recommended_weights"]
        included = "urgency" in weights
    except (KeyError, TypeError) as error:
        raise ScreeningLoadError(f"persistence receipt lacks {error} or states it wrongly") from error
    rule = get_rule(rule_id)
    if included != rule.uses_urgency:
        raise ScreeningLoadError(
            f"persistence receipt: the experiment {'gave' if included else 'did not give'} urgency a weight, "
            f"but rule {rule_id} {'reads' if rule.uses_urgency else 'does not read'} urgency. "
            "Its numbers are not stored under this rule."
        )


def _check_threshold_adjacency(
    folder: Path, rule_id: str, threshold: float, draws: int, rows: Sequence[tuple[str, tuple[float, ...]]]
) -> None:
    """If the experiment counted the schools near the threshold, the count derived from the table must equal it.

    The experiment counts a school whose lowest frequency lies within the band of the threshold on either side, so a
    school just below the line counts too. The band is the standard-error multiple the rule's paper uses
    (``store.ADJACENCY_STANDARD_ERRORS``). What the app marks is narrower: ``store.is_threshold_adjacent`` flags only
    persistent schools just above the line.
    """
    path = folder / THRESHOLD_ADJACENCY_FILE
    if not path.is_file():
        return
    try:
        stated = json.loads(path.read_text(encoding="utf-8"))
        count, cutoff, stated_draws = (
            int(stated["adjacent_count"]),
            float(stated["cutoff"]),
            int(stated["draws_per_setting"]),
        )
    except (ValueError, KeyError, TypeError, UnicodeDecodeError) as error:
        raise ScreeningLoadError(
            f"{THRESHOLD_ADJACENCY_FILE} lacks {error!r} or states it wrongly"
        ) from error
    band = store.ADJACENCY_STANDARD_ERRORS[rule_id] * math.sqrt(threshold * (1 - threshold) / draws)
    derived = sum(abs(min(freqs) - threshold) <= band for _, freqs in rows)
    if (cutoff, stated_draws, count) != (threshold, draws, derived):
        raise ScreeningLoadError(
            f"{THRESHOLD_ADJACENCY_FILE} states cutoff {cutoff}, {stated_draws} draws and {count} school(s) near the "
            f"threshold, but the table gives cutoff {threshold}, {draws} draws and {derived} within "
            f"{store.ADJACENCY_STANDARD_ERRORS[rule_id]} standard error(s)"
        )


def read_persistence_source(
    reference_root: Path, relative_path: str, rule_id: str, expected_sha256: str | None = None
) -> PersistenceSource:
    """Read the experiment's persistence table for ``rule_id`` and check it against itself and its own records.

    The experiment folder must be the one the rule is backed by (``store.PERSISTENCE_EXPERIMENTS``).
    The settings and the number of draws come from ``run_receipt.json`` in the same folder, and that receipt must
    say whether urgency had a weight in the experiment, which has to agree with ``rule_id``.
    The file's flag column must equal the flag derived from its frequencies for every row,
    and the number of flagged rows must equal the receipt's count.
    The file must be vouched for: either its experiment records its hash in ``artifact_hashes.json`` and the file
    hashes to it, or ``expected_sha256`` pins it (a file whose experiment records no hash). Neither is a refusal.
    If both exist, the file must match both.
    If the experiment counted the schools near the threshold in ``threshold_adjacency.json``, the count must agree.
    """
    if rule_id not in store.PERSISTENCE_RULE_IDS:
        raise ScreeningLoadError(
            f"rule {rule_id!r} cannot have persistence numbers; the rules that can are {list(store.PERSISTENCE_RULE_IDS)}"
        )
    relative = PurePosixPath(relative_path)
    folder = next((part for part in relative.parts if EXPERIMENT_FOLDER.fullmatch(part)), None)
    if folder is None:
        raise ScreeningLoadError(
            f"persistence path {relative_path!r} has no EXP-... folder naming the experiment"
        )
    expected_experiment = store.PERSISTENCE_EXPERIMENTS[rule_id]
    if folder != expected_experiment and not folder.startswith(f"{expected_experiment}-"):
        raise ScreeningLoadError(
            f"persistence path {relative_path!r} is from experiment {folder}, but rule {rule_id} is backed by "
            f"{expected_experiment}. Nothing was loaded."
        )
    path = Path(reference_root) / relative
    if not path.is_file():
        raise ScreeningLoadError(f"persistence file not found: reference root / {relative_path}")
    content = path.read_bytes()
    sha256 = hashlib.sha256(content).hexdigest()
    if expected_sha256 is not None and sha256 != expected_sha256.lower():
        raise ScreeningLoadError(
            f"persistence file hashes to {sha256}, not the expected {expected_sha256}. Nothing was loaded."
        )
    recorded = _recorded_sha256(path, relative)
    if recorded is None and expected_sha256 is None:
        raise ScreeningLoadError(
            f"persistence file {relative.name} has no recorded hash and no pin: its experiment keeps no "
            f"{ARTIFACT_HASHES_FILE} beside it, so give its SHA-256 with --persistence-sha256 {rule_id}=<hash>. "
            "Nothing was loaded."
        )
    if recorded is not None and sha256 != recorded:
        raise ScreeningLoadError(
            f"persistence file hashes to {sha256}, but its experiment records {recorded} in {ARTIFACT_HASHES_FILE}. "
            "Nothing was loaded."
        )

    receipt = _persistence_receipt(path.parent / "run_receipt.json")
    _check_urgency_matches_rule(receipt, rule_id)
    try:
        settings = tuple(
            store.PersistenceSetting(
                s["setting_id"], float(s["top_level_concentration"]), float(s["school_need_concentration"])
            )
            for s in receipt["concentration_settings"]
        )
        draws = {int(s["draws"]) for s in receipt["concentration_settings"]}
        receipt_count = int(receipt[PERSISTENCE_COUNT_KEY])
        receipt_flagged = tuple(receipt[PERSISTENCE_FLAGGED_KEY])
        if not all(isinstance(name, str) for name in receipt_flagged):
            raise TypeError(PERSISTENCE_FLAGGED_KEY)
    except (KeyError, TypeError, ValueError) as error:
        raise ScreeningLoadError(f"persistence receipt lacks {error} or states it wrongly") from error
    if not settings or len(draws) != 1 or len({s.setting_id for s in settings}) != len(settings):
        raise ScreeningLoadError("persistence receipt must state one set of draws and distinct settings")

    try:
        table = list(csv.DictReader(io.StringIO(content.decode("utf-8-sig"), newline="")))
        header = set(table[0]) if table else set()
    except (csv.Error, UnicodeDecodeError) as error:
        raise ScreeningLoadError(f"persistence file cannot be read: {error}") from error
    needed = {KEY_COLUMN, PERSISTENCE_FLAG_COLUMN, *(s.setting_id for s in settings)}
    if not table or not needed <= header:
        raise ScreeningLoadError(
            f"persistence file must list schools and have the columns {sorted(needed)}; "
            f"missing: {sorted(needed - header)}"
        )

    rows = []
    for row in table:
        name = row[KEY_COLUMN]
        frequencies = tuple(_frequency(row[s.setting_id], name, s.setting_id) for s in settings)
        stated = {"True": True, "False": False}.get(row[PERSISTENCE_FLAG_COLUMN])
        if stated is None:
            raise ScreeningLoadError(
                f"persistence file: {name!r} has {row[PERSISTENCE_FLAG_COLUMN]!r} in {PERSISTENCE_FLAG_COLUMN}"
            )
        if stated != store.is_persistent(frequencies, PERSISTENCE_THRESHOLD):
            raise ScreeningLoadError(
                f"persistence file: {name!r} is {stated} in {PERSISTENCE_FLAG_COLUMN} "
                f"but its frequencies {frequencies} say otherwise at {PERSISTENCE_THRESHOLD}"
            )
        rows.append((name, frequencies))
    derived = sum(store.is_persistent(f, PERSISTENCE_THRESHOLD) for _, f in rows)
    if derived != receipt_count:
        raise ScreeningLoadError(
            f"persistence file flags {derived} schools but its receipt states {receipt_count}"
        )
    if len(receipt_flagged) != receipt_count:
        raise ScreeningLoadError(
            f"persistence receipt states {receipt_count} persistent schools but names {len(receipt_flagged)}"
        )
    draw_count = draws.pop()
    _check_threshold_adjacency(path.parent, rule_id, PERSISTENCE_THRESHOLD, draw_count, rows)
    return PersistenceSource(
        rule_id=rule_id,
        experiment_id=folder,
        source_path=str(relative),
        source_sha256=sha256,
        draws=draw_count,
        threshold=PERSISTENCE_THRESHOLD,
        settings=settings,
        rows=tuple(rows),
        receipt_flagged=receipt_flagged,
        input_dataset_sha256=_input_dataset_sha256(receipt),
    )


def _input_dataset_sha256(receipt: dict[str, Any]) -> str | None:
    """The dataset body an experiment's receipt says it ran on, or None when it names none (the study's files)."""
    entry = receipt.get("input_dataset")
    if entry is None:
        return None
    sha256 = entry.get("body_sha256") if isinstance(entry, dict) else None
    if not isinstance(sha256, str) or not SHA256.fullmatch(sha256):
        raise ScreeningLoadError("persistence receipt names an input dataset without a valid body_sha256")
    return sha256


def check_persistence_inputs(persistence: Sequence[PersistenceSource], body_sha256: str | None) -> None:
    """Each experiment must have run on the inputs of the version its numbers go with.

    A version built from a release goes only with an experiment whose receipt names the same dataset body, and a
    version of the study's own files only with an experiment that names none.
    """
    for source in persistence:
        ran_on = source.input_dataset_sha256
        if ran_on == body_sha256:
            continue
        if ran_on is None:
            raise ScreeningLoadError(
                f"persistence for {source.rule_id}: {source.experiment_id} ran on the study's own files, "
                f"not on the dataset body {body_sha256} this version is built from. Nothing was loaded."
            )
        if body_sha256 is None:
            raise ScreeningLoadError(
                f"persistence for {source.rule_id}: {source.experiment_id} ran on the dataset body {ran_on}, "
                "not on the study's own files this version is built from. Nothing was loaded."
            )
        raise ScreeningLoadError(
            f"persistence for {source.rule_id}: {source.experiment_id} ran on the dataset body {ran_on}, "
            f"not on {body_sha256}, the body this version is built from. Nothing was loaded."
        )


# ---------------------------------------------------------------------------------------------
# Writes. Each helper runs inside the caller's transaction.
# ---------------------------------------------------------------------------------------------


def _fetch(connection: psycopg.Connection, query: str, params: Any) -> list[tuple]:
    """Rows as tuples whatever row factory the caller's connection uses (the API pool uses dict_row)."""
    with connection.cursor(row_factory=tuple_row) as cursor:
        cursor.execute(query, params)
        return cursor.fetchall()


def _insert_version(
    connection: psycopg.Connection,
    input_version: str,
    description: str | None,
    source_manifest: Sequence[Mapping[str, str]],
    input_sha256: str,
    records: Sequence[SchoolRecord],
) -> None:
    connection.execute(
        "insert into screening_input_versions "
        "(input_version, description, source_manifest, input_sha256, record_count) values (%s, %s, %s, %s, %s)",
        (input_version, description, Json(list(source_manifest)), input_sha256, len(records)),
    )
    query = sql.SQL(
        "insert into screening_inputs (input_version, record_position, {columns}) values ({marks})"
    ).format(
        columns=sql.SQL(", ").join(map(sql.Identifier, store.INPUT_COLUMNS)),
        marks=sql.SQL(", ").join(sql.Placeholder() for _ in range(len(store.INPUT_COLUMNS) + 2)),
    )
    names = [field.name for field in INPUT_CONTRACT]
    with connection.cursor() as cursor:
        cursor.executemany(
            query,
            [
                (input_version, position, *(getattr(record, name) for name in names))
                for position, record in enumerate(records)
            ],
        )


def _result_values(row: store.ResultRow) -> list[Any]:
    values: list[Any] = []
    for column in store.RESULT_COLUMNS:
        if column == "school_id":
            continue
        value = getattr(row, column)
        if column == "cohort":
            value = value.value
        elif column == "gate_failures":
            value = [failure.value for failure in value]
        elif column in store.RESULT_JSON_COLUMNS and value is not None:
            value = Json(value)
        values.append(value)
    return values


def _insert_run(connection: psycopg.Connection, input_version: str, run: ScreeningRun) -> None:
    manifest = run.manifest
    ((run_id,),) = _fetch(
        connection,
        "insert into screening_runs (input_version, rule_id, provenance, policy_role, score_kind, manifest, "
        "input_sha256, anchors_sha256, package_version) values (%s, %s, %s, %s, %s, %s, %s, %s, %s) "
        "returning run_id",
        (
            input_version,
            manifest.rule_id,
            manifest.provenance,
            manifest.policy_role,
            manifest.score_kind,
            Json(manifest.to_dict()),
            manifest.input_sha256,
            manifest.anchors_sha256,
            manifest.package_version,
        ),
    )
    columns = [c for c in store.RESULT_COLUMNS if c != "school_id"]
    query = sql.SQL(
        "insert into screening_results (run_id, input_version, {columns}) values ({marks})"
    ).format(
        columns=sql.SQL(", ").join(map(sql.Identifier, columns)),
        marks=sql.SQL(", ").join(sql.Placeholder() for _ in range(len(columns) + 2)),
    )
    with connection.cursor() as cursor:
        cursor.executemany(
            query,
            [
                (run_id, input_version, *_result_values(store.result_row(result, manifest)))
                for result in run.results
            ],
        )


def _check_stored_run(connection: psycopg.Connection, stored: store.StoredRun, run: ScreeningRun) -> None:
    """A stored run must equal the engine's output exactly; otherwise the load is refused."""
    where = f"{stored.input_version}/{stored.rule_id}/{stored.package_version}"
    if stored.manifest != run.manifest.to_dict():
        raise RunConflict(
            f"stored manifest of {where} differs from the engine's. "
            "Bump the engine package version for a changed method, or investigate the stored run."
        )
    expected = {r.school_name: store.result_row(r, run.manifest) for r in run.results}
    actual = {
        r.source_school_name: replace(r, school_id=None)
        for r in store.read_results(connection, stored.run_id)
    }
    if actual != expected:
        differing = sorted(n for n in expected.keys() | actual.keys() if expected.get(n) != actual.get(n))
        raise RunConflict(
            f"stored results of {where} differ from the engine's for {len(differing)} school(s); "
            "the run is not overwritten."
        )


_LINK_INPUTS = """
with wanted as (
    select i.input_version, i.source_school_name,
           case when count(*) over (partition by i.source_school_name_norm) = 1 then s.school_id end as school_id
    from screening_inputs i
    left join schools s on s.school_name_norm = i.source_school_name_norm
    where i.input_version = %(version)s
)
update screening_inputs i set school_id = w.school_id
from wanted w
where i.input_version = w.input_version
  and i.source_school_name = w.source_school_name
  and i.school_id is distinct from w.school_id
"""

_LINK_RESULTS = """
update screening_results r set school_id = i.school_id
from screening_inputs i
where r.input_version = %(version)s
  and i.input_version = r.input_version
  and i.source_school_name = r.source_school_name
  and r.school_id is distinct from i.school_id
"""

_LINK_STATE = """
select source_school_name, school_id,
       count(*) over (partition by source_school_name_norm) as same_key
from screening_inputs
where input_version = %(version)s
order by record_position
"""


def _link_schools(
    connection: psycopg.Connection, input_version: str
) -> tuple[int, tuple[str, ...], tuple[str, ...], int]:
    """Match inputs to ``schools`` through ``normalize_join_key``.

    A key shared by two input names links neither, because the link would be a guess.
    Rerunning converges: schools loaded or removed since the last run change the links.
    """
    params = {"version": input_version}
    changed = connection.execute(_LINK_INPUTS, params).rowcount
    connection.execute(_LINK_RESULTS, params)
    rows = _fetch(connection, _LINK_STATE, params)
    matched = sum(1 for _, school_id, _ in rows if school_id is not None)
    ambiguous = tuple(name for name, _, same_key in rows if same_key > 1)
    unmatched = tuple(name for name, school_id, same_key in rows if school_id is None and same_key == 1)
    return matched, unmatched, ambiguous, changed


def _check_stored_inputs(
    connection: psycopg.Connection, input_version: str, records: tuple[SchoolRecord, ...], input_sha256: str
) -> None:
    """The version hash says the inputs are identical; the stored rows must say so too.

    The hash covers every field, the order and the names, bit for bit, so one comparison decides.
    """
    stored = store.read_inputs(connection, input_version)
    if records_sha256(stored) == input_sha256:
        return
    by_name = {r.school_name: r for r in stored}
    differing = sorted(r.school_name for r in records if by_name.get(r.school_name) != r)
    extra = sorted(by_name.keys() - {r.school_name for r in records})
    raise InputsConflict(
        f"stored input rows of version {input_version!r} no longer equal its records: "
        f"{len(stored)} stored for {len(records)} supplied, {len(differing)} supplied school(s) missing or different, "
        f"{len(extra)} stored school(s) not supplied. Rows were edited after the load; the version is not repaired."
    )


_MATCH_NAMES = """
select n.name,
       coalesce(array_agg(i.source_school_name order by i.record_position)
                filter (where i.source_school_name = n.name), '{}') as exact,
       coalesce(array_agg(i.source_school_name order by i.record_position)
                filter (where i.source_school_name is not null), '{}') as normalised
from unnest(%(names)s::text[]) as n(name)
left join screening_inputs i
  on i.input_version = %(version)s and i.source_school_name_norm = normalize_join_key(n.name)
group by n.name
"""


def _join_names(
    connection: psycopg.Connection, input_version: str, names: Sequence[str], where: str
) -> dict[str, str]:
    """The school of the version that each name stands for.

    A name equal to a stored name byte for byte is that school. Otherwise the name must match exactly one school
    through ``normalize_join_key``. A name that matches no school or several refuses the load: a guess would put
    a school's numbers on another school.
    """
    found = {
        name: (tuple(exact), tuple(normalised))
        for name, exact, normalised in _fetch(
            connection, _MATCH_NAMES, {"names": list(names), "version": input_version}
        )
    }
    joined: dict[str, str] = {}
    none, several = [], []
    for name in names:
        exact, normalised = found[name]
        if exact:
            joined[name] = exact[0]
        elif len(normalised) == 1:
            joined[name] = normalised[0]
        else:
            (several if normalised else none).append(name)
    if none or several:
        problems = [f"{n!r} matches no school of the version" for n in none[:5]]
        problems += [f"{n!r} matches {len(found[n][1])} schools: {list(found[n][1])!r}" for n in several[:5]]
        raise ScreeningLoadError(
            f"{where}: {len(none)} name(s) match no school and {len(several)} match several. "
            + "; ".join(problems)
            + ". Nothing was loaded."
        )
    return joined


def _join_persistence_names(
    connection: psycopg.Connection, input_version: str, source: PersistenceSource
) -> dict[str, str]:
    """The school each name of the file stands for. Two names for one school refuse the load."""
    joined = _join_names(connection, input_version, [name for name, _ in source.rows], "persistence file")
    owners: dict[str, list[str]] = {}
    for name, school in joined.items():
        owners.setdefault(school, []).append(name)
    shared = {school: n for school, n in owners.items() if len(n) > 1}
    if shared:
        school, listed = next(iter(shared.items()))
        raise ScreeningLoadError(
            f"persistence file: {len(shared)} school(s) are named by two rows, for example {school!r} by {listed!r}. "
            "Nothing was loaded."
        )
    return joined


def _check_against_receipt(
    connection: psycopg.Connection,
    input_version: str,
    source: PersistenceSource,
    school_of: dict[str, str],
) -> None:
    """The schools the file flags must be the schools the experiment's receipt names, under one normalisation.

    The receipt was written by the experiment, apart from the table, so it is an independent statement of who is
    persistent. Differences are reported by count.
    """
    listed = set(
        _join_names(connection, input_version, source.receipt_flagged, "persistence receipt").values()
    )
    flagged = {school_of[name] for name, freqs in source.rows if store.is_persistent(freqs, source.threshold)}
    if flagged != listed:
        raise ScreeningLoadError(
            f"persistence file and its receipt disagree about who is persistent: the file flags "
            f"{len(flagged - listed)} school(s) the receipt does not list, and the receipt lists "
            f"{len(listed - flagged)} the file does not flag. Nothing was loaded."
        )


def _store_persistence(
    connection: psycopg.Connection, input_version: str, source: PersistenceSource, version_created: bool
) -> str:
    """Store the persistence numbers of one rule on a version, or confirm that the stored ones equal the file.

    Numbers are attached when the version is created, never later: a stored version is frozen, and numbers attached
    afterwards would change what clients already hold for it.
    """
    school_of = _join_persistence_names(connection, input_version, source)
    _check_against_receipt(connection, input_version, source, school_of)
    rule_id = source.rule_id
    expected_set = store.PersistenceSet(
        input_version=input_version,
        rule_id=rule_id,
        experiment_id=source.experiment_id,
        source_path=source.source_path,
        source_sha256=source.source_sha256,
        draws=source.draws,
        threshold=source.threshold,
        settings=source.settings,
    )
    expected = store.Persistence(expected_set, {school_of[name]: freqs for name, freqs in source.rows})
    stored = store.read_persistence(connection, input_version, rule_id).get(rule_id)
    if stored is not None:
        if stored != expected:
            raise PersistenceConflict(
                f"stored persistence numbers of {rule_id} on input version {input_version!r} differ from the file "
                f"(stored from {stored.set.source_path}, sha256 {stored.set.source_sha256}). "
                "A stored set is never overwritten; use a new input version."
            )
        return f"unchanged ({len(expected.frequencies)} schools, sha256 {source.source_sha256})"
    if not version_created:
        raise PersistenceConflict(
            f"input version {input_version!r} was loaded without persistence numbers for {rule_id}, and responses that name a "
            "version are cached and a stored version is frozen, so numbers are not attached to it later. "
            "Load a new input version with the persistence file."
        )

    connection.execute(
        "insert into screening_persistence_sets "
        "(input_version, rule_id, experiment_id, source_path, source_sha256, draws, threshold) "
        "values (%s, %s, %s, %s, %s, %s, %s)",
        (
            input_version,
            rule_id,
            source.experiment_id,
            source.source_path,
            source.source_sha256,
            source.draws,
            source.threshold,
        ),
    )
    with connection.cursor() as cursor:
        cursor.executemany(
            "insert into screening_persistence_settings (input_version, rule_id, setting_id, setting_position, "
            "top_level_concentration, school_need_concentration) values (%s, %s, %s, %s, %s, %s)",
            [
                (
                    input_version,
                    rule_id,
                    s.setting_id,
                    position,
                    s.top_level_concentration,
                    s.school_need_concentration,
                )
                for position, s in enumerate(source.settings)
            ],
        )
        cursor.executemany(
            "insert into screening_persistence_frequencies (input_version, rule_id, source_school_name, setting_id, "
            "lower_top20_frequency) values (%s, %s, %s, %s, %s)",
            [
                (input_version, rule_id, school, setting.setting_id, frequency)
                for school, frequencies in expected.frequencies.items()
                for setting, frequency in zip(source.settings, frequencies, strict=True)
            ],
        )
    return f"created ({len(expected.frequencies)} schools, sha256 {source.source_sha256})"


def _has_provenance_table(connection: psycopg.Connection) -> bool:
    """Whether 011 is applied. Before it, a version from the study's files still loads; a Mosaic version cannot."""
    return _fetch(connection, "select to_regclass('screening_input_provenance') is not null", ())[0][0]


def _insert_provenance(
    connection: psycopg.Connection, input_version: str, provenance: Sequence[store.Provenance]
) -> None:
    if not provenance:
        return
    if not _has_provenance_table(connection):
        raise ScreeningLoadError(
            "a Mosaic version needs infra/sql/011_input_provenance.sql applied first. Nothing was loaded."
        )
    with connection.cursor() as cursor:
        cursor.executemany(
            "insert into screening_input_provenance (input_version, school_id, field_name, source_column, status, "
            "confidence_level, reason_code, source_ids) values (%s, %s, %s, %s, %s, %s, %s, %s)",
            [
                (
                    input_version,
                    p.school_id,
                    p.field_name,
                    p.source_column,
                    p.status,
                    p.confidence_level,
                    p.reason_code,
                    list(p.source_ids),
                )
                for p in provenance
            ],
        )


def _check_stored_provenance(
    connection: psycopg.Connection, input_version: str, provenance: Sequence[store.Provenance]
) -> None:
    """Equal values can come with a different status or confidence; a stored version keeps what it was loaded with."""
    if not _has_provenance_table(connection):
        if provenance:
            raise ScreeningLoadError(
                "a Mosaic version needs infra/sql/011_input_provenance.sql applied first. Nothing was loaded."
            )
        return
    stored = store.read_provenance(connection, input_version)
    if len(stored) != len(provenance) or set(stored) != set(provenance):
        raise ProvenanceConflict(
            f"input version {input_version!r} holds {len(stored)} provenance row(s) that differ from the "
            f"{len(provenance)} supplied. A stored version is never overwritten; use a new version id."
        )


def load_screening(
    connection: psycopg.Connection,
    *,
    input_version: str,
    records: tuple[SchoolRecord, ...],
    source_manifest: Sequence[Mapping[str, str]],
    description: str | None = None,
    persistence: Sequence[PersistenceSource] = (),
    provenance: Sequence[store.Provenance] = (),
) -> LoadReport:
    """Store the records as ``input_version`` and every rule's run on them, atomically and idempotently.

    With ``persistence`` the top-20 persistence numbers of each rule named are stored with the version in the same
    transaction. A rule may be named once.
    With ``provenance`` what Mosaic said about each of its values is stored too; a rerun must supply the same rows.
    """
    if not records:
        raise ScreeningLoadError("no records to load: the source tables list no schools")
    rule_ids = [source.rule_id for source in persistence]
    if len(set(rule_ids)) != len(rule_ids):
        raise ScreeningLoadError(
            f"persistence numbers are given more than once for one rule: {sorted(rule_ids)}"
        )
    input_sha256 = records_sha256(records)
    runs = screen_all(prepare(records))  # pure: nothing has touched the database yet
    with connection.transaction():
        # Two loads of one version queue here; the second then finds the first and changes nothing.
        connection.execute(
            "select pg_advisory_xact_lock(hashtextextended(%s, 0))",
            (f"screening-input-version:{input_version}",),
        )
        existing = store.get_input_version(connection, input_version)
        if existing is not None and existing.input_sha256 != input_sha256:
            raise VersionConflict(
                f"input version {input_version!r} already exists with input hash {existing.input_sha256}, "
                f"but these inputs hash to {input_sha256}. Use a new version id; a version is never overwritten."
            )
        default_set = False
        has_default = _fetch(
            connection,
            "select exists (select 1 from information_schema.columns where table_schema = current_schema() "
            "and table_name = 'screening_input_versions' and column_name = 'is_default')",
            (),
        )[0][0]
        if existing is None:
            # The switch's lock, so that two first loads at once cannot both find the store empty.
            connection.execute(
                "select pg_advisory_xact_lock(hashtextextended(%s, 0))", (store.DEFAULT_LOCK_KEY,)
            )
            first = not _fetch(connection, "select exists (select 1 from screening_input_versions)", ())[0][0]
            _insert_version(connection, input_version, description, source_manifest, input_sha256, records)
            _insert_provenance(connection, input_version, provenance)
            # Before 009 there is no flag to set; 009 marks the newest version when it is applied.
            if first and has_default:
                connection.execute(
                    "update screening_input_versions set is_default = true where input_version = %s",
                    (input_version,),
                )
                default_set = True
        else:
            _check_stored_inputs(connection, input_version, records, input_sha256)
            _check_stored_provenance(connection, input_version, provenance)

        created, unchanged = [], []
        for rule_id, run in runs.items():
            stored = store.find_run(connection, input_version, rule_id, run.manifest.package_version)
            if stored is None:
                _insert_run(connection, input_version, run)
                created.append(rule_id)
            else:
                _check_stored_run(connection, stored, run)
                unchanged.append(rule_id)

        matched, unmatched, ambiguous, changed = _link_schools(connection, input_version)
        persistence_state = {
            source.rule_id: _store_persistence(connection, input_version, source, existing is None)
            for source in persistence
        }
        default_now = store.get_default_input_version(connection) if has_default else None
    return LoadReport(
        input_version=input_version,
        version_created=existing is None,
        record_count=len(records),
        input_sha256=input_sha256,
        runs_created=tuple(created),
        runs_unchanged=tuple(unchanged),
        matched=matched,
        unmatched=unmatched,
        ambiguous=ambiguous,
        links_changed=changed,
        persistence=persistence_state,
        default_set=default_set,
        default_input_version=default_now,
    )


def _rule_arguments(flag: str, values: Sequence[str]) -> dict[str, str]:
    """``RULE=VALUE`` arguments by rule. A rule given twice or an argument without a rule is an error."""
    found: dict[str, str] = {}
    for value in values:
        rule_id, separator, rest = value.partition("=")
        if not separator or not rule_id or not rest:
            raise ValueError(f"{flag} must be RULE=VALUE, not {value!r}")
        if rule_id in found:
            raise ValueError(f"{flag} is given twice for {rule_id}")
        found[rule_id] = rest
    return found


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Load screening inputs and materialize every screening rule."
    )
    parser.add_argument("--input-version", required=True, help="Version id, for example paper-2026-10-12.")
    parser.add_argument(
        "--reference-root", type=Path, required=True, help="Methodology folder with the EXP tables."
    )
    parser.add_argument("--datasets-root", type=Path, required=True, help="Folder with the raw school table.")
    parser.add_argument("--description", default=None)
    parser.add_argument(
        "--persistence",
        action="append",
        default=[],
        metavar="RULE=PATH",
        help="Persistence numbers of one rule: its id, then the path under the reference root of the experiment's "
        "persistent_investigation_candidates.csv. Give it once for each of additive_u and additive_no_u.",
    )
    parser.add_argument(
        "--persistence-sha256",
        action="append",
        default=[],
        metavar="RULE=SHA256",
        help="SHA-256 that the file of a rule must have, for an experiment that records no hash; the load is "
        "refused otherwise.",
    )
    source = parser.add_mutually_exclusive_group()
    source.add_argument(
        "--mosaic-release",
        metavar="RELEASE_ID",
        help="Take Mosaic's six fields from its school dataset of this exact release, such as PNG-2025.2, "
        "fetched from MOSAIC_API_URL with MOSAIC_API_KEY. Needs --archive-dir.",
    )
    source.add_argument(
        "--from-archive",
        type=Path,
        metavar="PATH",
        help="Take Mosaic's six fields from a body an earlier --mosaic-release load archived, with no network.",
    )
    parser.add_argument(
        "--archive-dir", type=Path, help="Folder where --mosaic-release writes the body Mosaic sent."
    )
    args = parser.parse_args(argv)

    input_version = args.input_version
    if not input_version or input_version != input_version.strip():
        print("error: --input-version must be non-empty and have no surrounding whitespace", file=sys.stderr)
        return 2
    try:
        files = _rule_arguments("--persistence", args.persistence)
        pins = _rule_arguments("--persistence-sha256", args.persistence_sha256)
    except ValueError as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    if pins.keys() - files.keys():
        print("error: --persistence-sha256 needs --persistence for the same rule", file=sys.stderr)
        return 2
    if args.mosaic_release is not None and args.archive_dir is None:
        print(
            "error: --mosaic-release needs --archive-dir, so the version can be rebuilt offline",
            file=sys.stderr,
        )
        return 2
    if args.archive_dir is not None and args.mosaic_release is None:
        print("error: --archive-dir is only for --mosaic-release", file=sys.stderr)
        return 2
    settings = get_settings()
    database_url = settings.database_url
    if not database_url:
        print("error: DATABASE_URL is not set", file=sys.stderr)
        return 2
    notes: list[str] = []
    try:
        body = None
        if args.mosaic_release is not None:
            mosaic.check_release_id(args.mosaic_release)
            started = time.monotonic()
            body = mosaic.fetch_body(
                settings.mosaic_api_url or "", args.mosaic_release, settings.mosaic_api_key or ""
            )
            fetched = time.monotonic() - started
            notes.append(
                f"mosaic: release {body.release}, {len(body.body)} bytes, sha256 {body.sha256}, "
                f"fetched in {fetched:.2f} s"
            )
        elif args.from_archive is not None:
            body = mosaic.read_archive(args.from_archive)
            notes.append(
                f"mosaic: release {body.release}, sha256 {body.sha256}, rebuilt from {args.from_archive}"
            )
        persistence = [
            read_persistence_source(args.reference_root, path, rule_id, pins.get(rule_id))
            for rule_id, path in files.items()
        ]
        # An experiment's numbers go only with the inputs it ran on (PE30).
        check_persistence_inputs(persistence, body.sha256 if body is not None else None)
        with psycopg.connect(database_url) as connection:
            provenance: tuple[store.Provenance, ...] = ()
            staged = None
            if body is not None:
                records, source_manifest, provenance = build_mosaic_version(
                    connection, args.reference_root, args.datasets_root, body
                )
                if args.archive_dir is not None:
                    staged = mosaic.stage_archive(
                        args.archive_dir, body, source_manifest[-1]["crosswalk_sha256"]
                    )
            else:
                tables, source_manifest = read_source_tables(args.reference_root, args.datasets_root)
                records = parse_records(assemble_frame(tables))
            try:
                report = load_screening(
                    connection,
                    input_version=input_version,
                    records=records,
                    source_manifest=source_manifest,
                    description=args.description,
                    persistence=persistence,
                    provenance=provenance,
                )
                # The reads before the load opened the transaction, so this is the real commit; the archive follows it.
                connection.commit()
            except BaseException:
                if staged is not None:
                    staged.discard()
                raise
            if staged is not None:
                notes.append(f"mosaic: archived to {staged.commit()}")
    except (ScreeningLoadError, InputContractError, mosaic.MosaicRefused) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    except psycopg.Error as error:
        print(f"error: database: {error}", file=sys.stderr)
        return 1
    print("\n".join([*notes, *report.lines()]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
