"""Mosaic's ``school`` dataset, fetched once by exact release and parsed into typed values at this boundary.

Mosaic supplies six of the fields the engine scores. ``SCORED_COLUMNS`` maps each Mosaic column to its engine field,
the units it may arrive in and the field's declared ``none_found_value`` (``contracts/fields/`` in Mosaic).
Everything past ``parse_dataset`` trusts those types.

A body is refused whole, never loaded in part: a release selector, a withheld scored column or rows tier, a unit the
map does not know, a status outside Mosaic's vocabulary, a value where the status forbids one, or a row set that
differs from the crosswalk. A value Mosaic does not have becomes ``None``, which the engine treats as missing.

The raw body is archived beside a small metadata file, so a version can be rebuilt from it with no network.
The API key goes only into the request's ``Authorization`` header. It is never printed, stored or archived.
"""

from __future__ import annotations

import hashlib
import http.client
import json
import math
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

DATASET = "school"

# An exact Mosaic release ID, in its one spelling (Mosaic's ADR 0022): PNG-2025.2, never PNG-latest or latest.
RELEASE_ID = re.compile(r"[A-Z]{3}-[1-9][0-9]{3}\.(0|[1-9][0-9]*)")


@dataclass(frozen=True)
class ScoredColumn:
    column: str
    field: str
    # Each unit the column may declare, with the divisor that turns it into the engine field's unit.
    divisors: Mapping[str, float]
    # The Mosaic field's ``none_found_value``: what a ``none_found`` row carries, or None when it carries no value.
    none_found_value: float | None


SCORED_COLUMNS: tuple[ScoredColumn, ...] = (
    ScoredColumn("pop_in_walking_catchment", "walking_catchment_population", {"{person}": 1.0}, None),
    ScoredColumn("us_aqi_daily_p95", "aqi_p95_selected", {"{AQI}": 1.0}, None),
    ScoredColumn(
        "emissions_co2e_100yr_within_10km", "emissions_co2e_100yr_10km_tonnes", {"kg": 1000.0, "t": 1.0}, 0.0
    ),
    ScoredColumn(
        "water_and_flooded_vegetation_share_500m", "water_flooded_vegetation_fraction_500m", {"1": 1.0}, 0.0
    ),
    ScoredColumn(
        "district_ntl_monthly_radiance_integral",
        "district_luminosity_area_integral",
        {"nW.km2/(cm2.sr)": 1.0},
        None,
    ),
    ScoredColumn("district_conflict_pop_exposed", "conflict_population_exposure", {"{person}": 1.0}, 0.0),
)
MOSAIC_FIELDS = frozenset(c.field for c in SCORED_COLUMNS)

# Mosaic's statuses (contracts/vocabulary.yaml). ``measured`` keeps its value and ``none_found`` gives the field's
# none_found_value. The others carry no value. ``withheld`` is refused: the key lacks a tier, and loading it as
# missing would score schools on data the caller was not allowed to see.
NO_VALUE_STATUSES = frozenset({"not_recorded", "not_applicable", "missing", "failed"})
STATUSES = NO_VALUE_STATUSES | {"measured", "none_found"}
CONFIDENCE_LEVELS = frozenset({"high", "medium", "low", "unknown"})
TIERS = frozenset({"open", "ours", "odbl", "research"})
# The properties each status may carry beside ``status`` and ``confidence`` (Mosaic's get_dataset.json).
EXTRA_PROPERTIES = {"measured": {"value", "n_obs", "value_lo", "value_hi"}, "none_found": {"value"}}


class MosaicRefused(Exception):
    """Mosaic's dataset cannot make a frozen input version. Nothing was written."""


@dataclass(frozen=True)
class MosaicBody:
    """The body exactly as Mosaic sent it, with what identifies it."""

    release: str
    body: bytes
    etag: str | None
    # The crosswalk the body was archived against (``crosswalk_sha256``), read back from an archive's metadata.
    crosswalk_sha256: str | None = None

    @property
    def sha256(self) -> str:
        return hashlib.sha256(self.body).hexdigest()


@dataclass(frozen=True)
class MosaicValue:
    """One scored value of one school, in the engine field's unit, with how Mosaic qualified it."""

    status: str
    value: float | None
    confidence_level: str
    reason_code: str


@dataclass(frozen=True)
class MosaicDataset:
    release: str
    dataset_version: str
    rows_tier: str
    # By engine field: the unit the column declared and the source IDs it names.
    units: Mapping[str, str]
    sources: Mapping[str, tuple[str, ...]]
    # By school ID, then engine field.
    values: Mapping[str, Mapping[str, MosaicValue]]


def check_release_id(release: str) -> None:
    """Only an exact release ID freezes a version; a selector such as PNG-latest moves when Mosaic publishes."""
    if not RELEASE_ID.fullmatch(release):
        raise MosaicRefused(
            f"--mosaic-release must be an exact release ID such as PNG-2025.2, not {release!r}. "
            "A selector names whichever release is newest, so it cannot make a frozen version."
        )


LOOPBACK_HOSTS = frozenset({"127.0.0.1", "::1", "localhost"})


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Never follow a redirect: urllib would send the Authorization header on to wherever it points."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


# No proxy, whatever HTTP_PROXY, HTTPS_PROXY or ALL_PROXY say: over plain http to loopback, a proxy would receive
# the request, key included, in clear text.
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect)


def check_base_url(base_url: str) -> None:
    """The key travels only over https, or over plain http to this machine."""
    if not base_url:
        raise MosaicRefused("MOSAIC_API_URL is not set")
    parsed = urllib.parse.urlsplit(base_url)
    try:
        host = parsed.hostname
        parsed.port  # noqa: B018 - raises ValueError on a malformed port
    except ValueError:
        host = None
    if parsed.scheme not in {"https", "http"} or not host:
        raise MosaicRefused(
            f"MOSAIC_API_URL must be an https URL with a host, such as https://mosaic.example.org, not {base_url!r}"
        )
    if parsed.scheme == "http" and host not in LOOPBACK_HOSTS:
        raise MosaicRefused(
            f"MOSAIC_API_URL uses http to {host}. The key is sent only over https, or over http to "
            f"{', '.join(sorted(LOOPBACK_HOSTS))}."
        )


def fetch_body(base_url: str, release: str, api_key: str, timeout: float = 30.0) -> MosaicBody:
    """``GET <base>/v1/datasets/school?release=<id>`` with the key as a bearer token. A redirect is refused."""
    check_release_id(release)
    if not api_key:
        raise MosaicRefused("MOSAIC_API_KEY is not set")
    # A key with a space, a line ending or another control character would be quoted whole by http.client's header
    # check. It is refused here instead, and the message never repeats it.
    if not all("\x21" <= ch <= "\x7e" for ch in api_key):
        raise MosaicRefused(
            "MOSAIC_API_KEY holds a space, a line ending or another character a key never has; "
            "check the file it was read from (a Windows line ending adds one)"
        )
    check_base_url(base_url)
    url = f"{base_url.rstrip('/')}/v1/datasets/{DATASET}?{urllib.parse.urlencode({'release': release})}"
    request = urllib.request.Request(
        url, headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    )
    try:
        with _OPENER.open(request, timeout=timeout) as response:
            return MosaicBody(release=release, body=response.read(), etag=response.headers.get("ETag"))
    except urllib.error.HTTPError as error:
        if 300 <= error.code < 400:
            target = urllib.parse.urlsplit(error.headers.get("Location") or "").hostname or "nowhere named"
            raise MosaicRefused(
                f"Mosaic answered {error.code}, a redirect to {target}, for {url}. "
                "The loader follows no redirect, so the key goes only to MOSAIC_API_URL; point it at the final host."
            ) from None
        raise MosaicRefused(f"Mosaic answered {error.code} for {url}: {_error_text(error.read())}") from None
    except http.client.IncompleteRead as error:
        raise MosaicRefused(
            f"Mosaic's body for {url} ended early: {len(error.partial)} bytes of the {error.expected} more expected"
        ) from None
    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError, ValueError) as error:
        # Library errors can quote a request header; the key is cut from the text before it is shown.
        reason = str(getattr(error, "reason", error)).replace(api_key, "<MOSAIC_API_KEY>")
        raise MosaicRefused(f"Mosaic could not be reached at {url}: {reason}") from None


def _error_text(body: bytes) -> str:
    """Mosaic's error code and message, or the start of whatever else came back."""
    try:
        error = json.loads(body)["error"]
        return f"{error['code']}: {error['message']}"
    except (ValueError, KeyError, TypeError):
        return body[:200].decode("utf-8", "replace")


# ---------------------------------------------------------------------------------------------
# The archive: the raw body and a metadata file beside it, so a version can be rebuilt offline.
# ---------------------------------------------------------------------------------------------


def archive_paths(archive_dir: Path, body: MosaicBody) -> tuple[Path, Path]:
    stem = f"{DATASET}-{body.release}-{body.sha256[:16]}"
    return archive_dir / f"{stem}.json", archive_dir / f"{stem}.meta.json"


@dataclass
class StagedArchive:
    """The body and its metadata written under temporary names, renamed into place only once the load succeeds."""

    body_path: Path
    files: list[tuple[Path, Path]] = field(default_factory=list)  # (temporary, final)
    # The folders this load created, deepest first, removed again on refusal when they are empty.
    created_dirs: list[Path] = field(default_factory=list)

    def commit(self) -> Path:
        for partial, final in self.files:
            os.replace(partial, final)
        return self.body_path

    def discard(self) -> None:
        for partial, _ in self.files:
            partial.unlink(missing_ok=True)
        for folder in self.created_dirs:
            if folder.is_dir() and not any(folder.iterdir()):
                folder.rmdir()


def stage_archive(archive_dir: Path, body: MosaicBody, crosswalk_sha256: str) -> StagedArchive:
    """Write the body and its metadata under temporary names. The name holds the hash, so a rerun rewrites equal bytes."""
    body_path, meta_path = archive_paths(archive_dir, body)
    meta = {
        "release": body.release,
        "dataset": DATASET,
        "etag": body.etag,
        "sha256": body.sha256,
        "crosswalk_sha256": crosswalk_sha256,
    }
    staged = StagedArchive(body_path=body_path)
    try:
        missing = archive_dir
        while not missing.exists() and missing != missing.parent:
            staged.created_dirs.append(missing)
            missing = missing.parent
        archive_dir.mkdir(parents=True, exist_ok=True)
        for path, content in (
            (body_path, body.body),
            (meta_path, (json.dumps(meta, indent=2) + "\n").encode()),
        ):
            partial = path.with_name(path.name + ".partial")
            staged.files.append((partial, path))
            partial.write_bytes(content)
    except OSError as error:
        staged.discard()
        raise MosaicRefused(f"the archive cannot be written to {archive_dir}: {error}") from None
    return staged


def read_archive(body_path: Path) -> MosaicBody:
    """The archived body, checked against the hash its metadata recorded."""
    meta_path = body_path.with_name(body_path.name.removesuffix(".json") + ".meta.json")
    try:
        body = body_path.read_bytes()
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        archived = MosaicBody(
            release=meta["release"],
            body=body,
            etag=meta["etag"],
            crosswalk_sha256=meta.get("crosswalk_sha256"),
        )
        recorded = meta["sha256"]
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise MosaicRefused(
            f"archive {body_path} cannot be read with its metadata {meta_path.name}: {error}"
        ) from None
    if meta.get("dataset") != DATASET:
        raise MosaicRefused(f"archive {body_path} holds dataset {meta.get('dataset')!r}, not {DATASET!r}")
    if archived.sha256 != recorded:
        raise MosaicRefused(
            f"archive {body_path} hashes to {archived.sha256}, but its metadata records {recorded}. "
            "The body changed after it was archived."
        )
    check_release_id(archived.release)
    return archived


# ---------------------------------------------------------------------------------------------
# Parsing. Everything a value relies on is checked here, once.
# ---------------------------------------------------------------------------------------------


def _need(mapping: Any, key: str, kind: type | tuple[type, ...], where: str) -> Any:
    if not isinstance(mapping, dict) or key not in mapping:
        raise MosaicRefused(f"{where} has no {key!r}")
    value = mapping[key]
    if not isinstance(value, kind) or (isinstance(value, bool) and kind is not bool):
        raise MosaicRefused(f"{where}: {key!r} is {type(value).__name__}, not the type the contract gives")
    return value


def _number(raw: Any, where: str) -> float:
    if isinstance(raw, bool) or not isinstance(raw, (int, float)) or not math.isfinite(raw):
        raise MosaicRefused(f"{where}: value {raw!r} is not a finite number")
    return float(raw)


def _value(raw: Any, column: ScoredColumn, divisor: float, where: str) -> MosaicValue:
    status = _need(raw, "status", str, where)
    confidence = _need(raw, "confidence", dict, where)
    level = _need(confidence, "level", str, f"{where} confidence")
    reason = _need(confidence, "reason_code", str, f"{where} confidence")
    if level not in CONFIDENCE_LEVELS:
        raise MosaicRefused(f"{where}: confidence level {level!r} is not one of Mosaic's")
    if status == "withheld":
        raise MosaicRefused(f"{where}: the value is withheld. Use a key that holds the column's tier.")
    if status not in STATUSES:
        raise MosaicRefused(f"{where}: status {status!r} is not one of Mosaic's")
    extra = set(raw) - {"status", "confidence"} - EXTRA_PROPERTIES.get(status, set())
    if extra:
        raise MosaicRefused(f"{where}: a {status} value may not carry {sorted(extra)}")

    if status == "measured":
        value: float | None = _number(raw.get("value"), where) / divisor
    elif status == "none_found":
        sent = raw.get("value")
        declared = column.none_found_value
        if sent is not None and (declared is None or _number(sent, where) != declared):
            raise MosaicRefused(
                f"{where}: none_found carries {sent!r}, but the field declares none_found_value {declared!r}"
            )
        value = None if declared is None else declared / divisor
    else:
        value = None
    return MosaicValue(status=status, value=value, confidence_level=level, reason_code=reason)


def parse_dataset(body: MosaicBody) -> MosaicDataset:
    """Parse a ``get_dataset`` body for ``school`` into each school's six scored values, or refuse it whole."""
    try:
        document = json.loads(body.body)
    except (ValueError, UnicodeDecodeError) as error:
        raise MosaicRefused(f"Mosaic's body is not JSON: {error}") from None
    answers = _need(document, "answers", list, "Mosaic's body")
    if len(answers) != 1:
        raise MosaicRefused(f"Mosaic's body holds {len(answers)} answers, not one")
    answer = answers[0]
    where = "the answer"
    dataset = _need(answer, "dataset", str, where)
    release = _need(answer, "release", str, where)
    version = _need(answer, "version", str, where)
    rows_tier = _need(answer, "rows_tier", str, where)
    available = _need(answer, "available", bool, where)
    columns = _need(answer, "columns", list, where)
    withheld = _need(answer, "withheld_columns", list, where)
    rows = _need(answer, "rows", list, where)
    if dataset != DATASET:
        raise MosaicRefused(f"Mosaic answered dataset {dataset!r}, not {DATASET!r}")
    if release != body.release:
        raise MosaicRefused(f"Mosaic answered release {release!r}, but {body.release!r} was asked for")
    if rows_tier not in TIERS:
        raise MosaicRefused(f"rows tier {rows_tier!r} is not one of Mosaic's")

    scored = {c.column: c for c in SCORED_COLUMNS}
    withheld_scored = sorted(
        f"{_need(w, 'name', str, 'a withheld column')} ({_need(w, 'tier', str, 'a withheld column')})"
        for w in withheld
        if isinstance(w, dict) and w.get("name") in scored
    )
    if not available or withheld_scored:
        named = ", ".join(withheld_scored) or "every column"
        raise MosaicRefused(
            f"Mosaic withheld {named}"
            + ("" if available else f", and the rows themselves (tier {rows_tier})")
            + ". The key lacks a tier the scored columns need; a withheld column is never loaded as missing."
        )

    position: dict[str, int] = {}
    units: dict[str, str] = {}
    sources: dict[str, tuple[str, ...]] = {}
    divisors: dict[str, float] = {}
    for index, column in enumerate(columns):
        name = _need(column, "name", str, f"column {index}")
        if name not in scored:
            continue
        spec = scored[name]
        unit = _need(column, "unit", str, f"column {name}")
        if unit not in spec.divisors:
            raise MosaicRefused(
                f"column {name} declares unit {unit!r}; {spec.field} takes only {sorted(spec.divisors)}"
            )
        listed = _need(column, "sources", list, f"column {name}")
        if not all(isinstance(s, str) for s in listed):
            raise MosaicRefused(f"column {name}: sources must be source IDs")
        if name in position:
            raise MosaicRefused(f"column {name} appears twice")
        position[name] = index
        units[spec.field] = unit
        sources[spec.field] = tuple(listed)
        divisors[name] = spec.divisors[unit]
    absent = [c.column for c in SCORED_COLUMNS if c.column not in position]
    if absent:
        raise MosaicRefused(f"Mosaic's {DATASET} dataset of {release} has no column {', '.join(absent)}")

    values: dict[str, dict[str, MosaicValue]] = {}
    for index, row in enumerate(rows):
        key = _need(row, "key", str, f"row {index}")
        if row.get("place") is None:
            raise MosaicRefused(f"row {key}: the dataset does not hold this school")
        cells = _need(row, "values", list, f"row {key}")
        if len(cells) != len(columns):
            raise MosaicRefused(f"row {key} has {len(cells)} values for {len(columns)} columns")
        if key in values:
            raise MosaicRefused(f"row {key} appears twice")
        values[key] = {
            spec.field: _value(
                cells[position[spec.column]], spec, divisors[spec.column], f"row {key} {spec.column}"
            )
            for spec in SCORED_COLUMNS
        }
    return MosaicDataset(
        release=release,
        dataset_version=version,
        rows_tier=rows_tier,
        units=units,
        sources=sources,
        values=values,
    )


def crosswalk_sha256(rows: Sequence[tuple[str, str]]) -> str:
    """SHA-256 of the crosswalk as the database holds it: one ``school_id<TAB>school_name`` line per ID, in ID order."""
    lines = "".join(f"{school_id}\t{name}\n" for school_id, name in sorted(rows))
    return hashlib.sha256(lines.encode("utf-8")).hexdigest()


def check_keys(
    dataset: MosaicDataset, crosswalk_ids: Sequence[str], body: MosaicBody, current_sha256: str
) -> None:
    """The dataset's rows must be the crosswalk's schools exactly: a school missing either way refuses the load.

    A rebuild from an archive also needs the very crosswalk it was archived against, even a change of case, so the
    rebuilt version's manifest is the original's.
    """
    if body.crosswalk_sha256 is not None and body.crosswalk_sha256 != current_sha256:
        raise MosaicRefused(
            f"the crosswalk changed since this body was archived: the archive was made against crosswalk "
            f"{body.crosswalk_sha256}, and the database's crosswalk hashes to {current_sha256}. "
            "Rebuild on a database holding that crosswalk, or load a new version from Mosaic."
        )
    rows, crosswalk = set(dataset.values), set(crosswalk_ids)
    if rows != crosswalk:
        only_crosswalk, only_rows = sorted(crosswalk - rows), sorted(rows - crosswalk)
        message = (
            f"Mosaic's rows and the crosswalk differ: {len(only_crosswalk)} crosswalk school(s) have no row "
            f"{only_crosswalk[:5]}, and {len(only_rows)} row(s) name no crosswalk school {only_rows[:5]}. "
            f"The database's crosswalk hashes to {current_sha256}."
        )
        raise MosaicRefused(message)


def manifest_entry(body: MosaicBody, dataset: MosaicDataset, crosswalk: str) -> dict[str, str]:
    """What ``source_manifest`` records of the body: enough to fetch it again and to know it is the same bytes."""
    return {
        "table": f"mosaic {DATASET} dataset",
        "root": "mosaic",
        "release": dataset.release,
        "dataset": DATASET,
        "dataset_version": dataset.dataset_version,
        "etag": body.etag or "",
        "sha256": body.sha256,
        "crosswalk_sha256": crosswalk,
    }
