"""Write what the scoring engine gives for records a reader completes or adds on the web app's map screen.

    python services/api/scripts/generate_your_schools_fixture.py

The app works out school need and ranks in the browser. This script gives its unit test figures from the engine
itself, so the two cannot drift apart unnoticed. It needs the scoring package and no database: the study is the web
tests' saved inputs for invented schools (``apps/web/e2e/fixtures/screening``), and the script stops if the engine no
longer gives the saved results for them.

A completed study school is a real run of the engine with that record completed. A school outside the study has
parts the engine never leaves unknown (reach, and district context where its district is not in the study), so its
two scores are two real runs, one with every unknown part at 0 and one with every unknown part at 1, and its range
comes from the engine's own ``rank_envelope``.

Nothing in the output comes from a real school, place or value.
"""

from __future__ import annotations

import json
import sys
from dataclasses import asdict, dataclass, replace
from itertools import product
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(REPO / "packages" / "school_scoring"))

from school_scoring.screening import Cohort, SchoolRecord, prepare, screen  # noqa: E402
from school_scoring.screening.components import (  # noqa: E402
    LOCALITY_DISADVANTAGE,
    POWER_DEFICIT,
    WATER_DEFICIT,
    PreparedRecord,
    PreparedRecords,
)
from school_scoring.screening.ranking import need_first_envelope, rank_envelope  # noqa: E402
from school_scoring.screening.rules import Component  # noqa: E402

FIXTURES = REPO / "apps" / "web" / "e2e" / "fixtures"
OUT = FIXTURES / "your-schools.json"
RULE = "additive_no_u"
LAND = "water_flooded_vegetation_fraction_500m"
UNKNOWN_ABLE = (Component.A, Component.R, Component.Q, Component.E, Component.L)

# The panel's choices, each with a text a record could hold.
POWER_TEXT = {"generator": "Generator ", "solar": "Solar", "hydro": "hydro", "grid": "PNG Power"}
WATER_TEXT = {"surface": "Creek", "tank": "Tank Water", "piped": "Town Supply"}
COUNTS = (
    "total_classrooms",
    "permanent_classrooms",
    "teachers",
    "teacher_houses",
    "libraries",
    "workshops",
    "practical_skills_buildings",
    "home_economics_buildings",
    "computer_labs",
    "specialized_classrooms",
)


def details(
    total=8, permanent=6, teachers=10, houses=5, facilities=(1, 0, 0, 0, 1, 1), power="generator", water="tank",
    locality="remote",
) -> dict:  # fmt: skip
    """The 13 details as the panel holds them. The defaults are those of the fixtures' base record."""
    return {
        **dict(zip(COUNTS, (total, permanent, teachers, houses, *facilities), strict=True)),
        "power_source": power,
        "water_source": water,
        "locality": locality,
    }


def as_inputs(d: dict) -> dict:
    """The same details as a record holds them."""
    return {
        **{name: float(d[name]) for name in COUNTS},
        "power_source": POWER_TEXT[d["power_source"]],
        "water_source": WATER_TEXT[d["water_source"]],
        "locality": d["locality"].title(),
    }


@dataclass(frozen=True)
class Completed:
    """A study school's record with its details filled in."""

    school: str
    details: dict


@dataclass(frozen=True)
class Added:
    """A school outside the study."""

    school: str
    province: str
    district: str
    details: dict


@dataclass(frozen=True)
class Case:
    name: str
    dataset: str
    own: tuple[Completed | Added, ...]
    # Study schools whose land-cover figure is taken away, as one real record to verify has none.
    without_land: tuple[str, ...] = ()


def cases() -> tuple[Case, ...]:
    # The fixtures' ``complete_record(3)``: completed with its own details, "Queue Locality" has the score of "Ranked 04".
    twin_of_ranked_04 = details(
        permanent=3, houses=3, facilities=(1, 1, 0, 0, 0, 1), locality="highly accessible"
    )
    return (
        Case("one completed school", "", (Completed("Sample School 21", details()),)),
        Case(
            "two completed schools count against each other",
            "",
            (
                Completed("Sample School 21", details(permanent=0, houses=0)),
                Completed("Sample School 22", details(permanent=0, houses=0, locality="extremely remote")),
            ),
        ),
        Case(
            "a completed school ties with a study school, and the name decides",
            "ties-and-ranges",
            (Completed("Queue Locality", twin_of_ranked_04),),
        ),
        Case(
            "a completed school with no land-cover figure has a range",
            "",
            (Completed("Sample School 21", details()), Completed("Sample School 22", details())),
            without_land=("Sample School 22",),
        ),
        Case(
            "a completed school whose other parts are all unknown",
            "",
            (Completed("Sample School 24", details()),),
        ),
        Case(
            "more permanent classrooms than classrooms, and more houses than teachers",
            "",
            (Completed("Sample School 21", details(total=4, permanent=9, teachers=3, houses=12)),),
        ),
        Case(
            "a school outside the study, in a district of the study",
            "province-map",
            (Added("New School", "Milne Bay", "Milne Bay Sample District", details(permanent=1)),),
        ),
        Case(
            "a school outside the study, in no district of the study",
            "province-map",
            (Added("New School", "Oro", "Elsewhere", details(permanent=1)),),
        ),
        Case(
            "completed and new schools together, two of them alike",
            "province-map",
            (
                Completed("Map Queue One", details(permanent=2)),
                Completed("Map Queue Two", details(permanent=0, power="solar", water="surface")),
                Added("New One", "Milne Bay", "Milne Bay Sample District", details(permanent=2)),
                Added("New Two", "Milne Bay", "Milne Bay Sample District", details(permanent=2)),
            ),
        ),
    )  # fmt: skip


def read(dataset: str, file: str) -> dict:
    return json.loads((FIXTURES / "screening" / dataset / file).read_text(encoding="utf-8"))


def study_records(dataset: str) -> tuple[dict[str, str], tuple[SchoolRecord, ...]]:
    """Each school's key by name, and the records, after checking that the engine still gives the saved results."""
    schools = read(dataset, "inputs.json")["schools"]
    records = tuple(
        SchoolRecord(**{k: float(v) if isinstance(v, int) else v for k, v in s["inputs"].items()})
        for s in schools
    )
    saved = {
        row["school"]["source_school_name"]: row for row in read(dataset, f"results/{RULE}.json")["rows"]
    }
    for result in screen(prepare(records), RULE).results:
        row = saved[result.school_name]
        same = (
            row["cohort"] == result.cohort.value
            and row["point_rank"]["rank"] == result.rank_point
            and all(
                a is b or (a is not None and b is not None and abs(a - b) < 1e-12)
                for a, b in ((row["scores"]["lower"], result.score_lower), (row["components"]["A"], result.components.A))
            )
        )  # fmt: skip
        if not same:
            raise SystemExit(
                f"{dataset or 'default'}: the saved results of {result.school_name!r} are not the engine's"
            )
    return {s["source_school_name"]: s["school_key"] for s in schools}, records


def district_context(prepared: PreparedRecords, school: Added) -> float | None:
    """The figure every study school of the district has, or None for a district outside the study."""
    values = {
        p.components.A
        for p in prepared.records
        if (p.record.province, p.record.district) == (school.province, school.district)
    }
    return values.pop() if len(values) == 1 else None


def at(p: PreparedRecord, unknown_as: float) -> PreparedRecord:
    """The record with every part the panel leaves unknown set to one value, and so let through the gate."""
    known = {c.value: unknown_as for c in UNKNOWN_ABLE if p.components.get(c) is None}
    return replace(p, components=replace(p.components, **known), gate_failures=(), missing_components=())


def expected(case: Case) -> dict:
    keys, records = study_records(case.dataset)
    completed = {own.school: own for own in case.own if isinstance(own, Completed)}
    added = [own for own in case.own if isinstance(own, Added)]
    records = tuple(
        replace(
            r,
            **(as_inputs(completed[r.school_name].details) if r.school_name in completed else {}),
            **({LAND: None} if r.school_name in case.without_land else {}),
        )
        for r in records
    )
    prepared = prepare(records)
    run = {r.school_name: r for r in screen(prepared, RULE).results}

    # The new records join after the anchors are fit, because none of them has a value an anchor is fit on.
    blank = {name: None for name in asdict(records[0])}
    new = []
    for own in added:
        record = SchoolRecord(
            **{**blank, "school_name": own.school, "province": own.province, "district": own.district},
        )
        alone = prepare((replace(record, **as_inputs(own.details)),)).records[0]
        new.append(replace(alone, components=replace(alone.components, A=district_context(prepared, own))))
    pool = [
        p
        for p in (*prepared.records, *new)
        if p.record.school_name in {own.school for own in case.own}
        or run[p.record.school_name].cohort is not Cohort.VERIFICATION_QUEUE
    ]
    low, high = (
        screen(replace(prepared, records=tuple(at(p, value) for p in pool)), RULE).results
        for value in (0.0, 1.0)
    )
    names = [p.record.school_name for p in pool]
    lower = np.array([r.score_point for r in low])
    upper = np.array([r.score_point for r in high])
    everyone = np.ones(len(pool), dtype=bool)
    first, last = rank_envelope(lower, upper, names, everyone)
    need = np.array([p.components.N for p in pool])
    by_need, _ = need_first_envelope(need, lower, lower, names, everyone)

    if "ties" in case.name and not any(
        lower[i] == lower[j] and names[i] in completed
        for i in range(len(pool))
        for j in range(len(pool))
        if i != j
    ):
        raise SystemExit(f"{case.name}: no score is equal to another")

    out = []
    for own in case.own:
        i = names.index(own.school)
        result = run.get(own.school)
        if result is not None and result.cohort is not Cohort.VERIFICATION_QUEUE:
            # A whole engine run gives this school, so the two-run route above must agree with it.
            found = (lower[i], upper[i])
            if found != (result.score_lower, result.score_upper):
                raise SystemExit(f"{case.name}: two routes to {own.school!r} disagree: {found}")
            if not added and (first[i], last[i]) != (result.rank_best, result.rank_worst):
                raise SystemExit(f"{case.name}: two routes to the range of {own.school!r} disagree")
        exact = result is not None and result.cohort is Cohort.COMPLETE
        alike = [j for j in range(len(pool)) if need[j] == need[i]]
        place = {} if isinstance(own, Completed) else {"province": own.province, "district": own.district}
        out.append(
            {
                "kind": "study" if isinstance(own, Completed) else "new",
                "id": keys.get(own.school, own.school),
                "name": own.school,
                **place,
                "details": own.details,
                "expected": {
                    "need": need[i],
                    "parts": asdict(pool[i].need_parts),
                    "adds": asdict(low[i].need_part_contributions),
                    "lower": lower[i],
                    "upper": upper[i],
                    "unknown": [c.value for c in UNKNOWN_ABLE if pool[i].components.get(c) is None],
                    "rank": {
                        "kind": "one",
                        "rank": result.rank_point,
                        "of": sum(r.cohort is Cohort.COMPLETE for r in run.values()),
                    }
                    if exact
                    else {"kind": "range", "first": first[i], "last": last[i], "of": len(pool)},
                    "byNeed": {
                        "rank": min(by_need[j] for j in alike),
                        "sharedWith": len(alike) - 1,
                        "of": len(pool),
                    },
                },
            }
        )
    return {
        "name": case.name,
        "dataset": case.dataset or "default",
        "withoutLand": [keys[name] for name in case.without_land],
        "own": out,
    }


def need_table(base: SchoolRecord) -> list[dict]:
    """School need for every choice of power, water and remoteness, with counts that cover shares from 0 to past 1."""
    counts = [
        dict(total=total, permanent=permanent, teachers=teachers, houses=houses, facilities=facilities)
        for total, permanent, teachers, houses, facilities in (
            (8, 6, 10, 5, (1, 0, 0, 0, 1, 1)),
            (3, 0, 7, 0, (0, 0, 0, 0, 0, 0)),
            (4, 9, 3, 12, (2, 1, 1, 3, 1, 1)),
            (7, 7, 13, 4, (0, 5, 0, 0, 0, 0)),
            (11, 3, 9, 9, (1, 1, 1, 1, 1, 0)),
        )
    ]
    filled = [
        details(**counts[i % len(counts)], power=power, water=water, locality=locality)
        for i, (power, water, locality) in enumerate(product(POWER_TEXT, WATER_TEXT, LOCALITY_DISADVANTAGE))
    ]
    records = tuple(replace(base, school_name=str(i), **as_inputs(d)) for i, d in enumerate(filled))
    return [
        {"details": d, "need": p.components.N, "parts": asdict(p.need_parts)}
        for d, p in zip(filled, prepare(records).records, strict=True)
    ]


def texts() -> list[dict]:
    """What the engine's scales make of a record's own words: every word they know, mixtures, and words they do not."""
    words = [
        *[("power_source", w, POWER_DEFICIT) for group, _ in POWER_DEFICIT.entries for w in group],
        *[("water_source", w, WATER_DEFICIT) for group, _ in WATER_DEFICIT.entries for w in group],
        ("power_source", "Solar and Generator", POWER_DEFICIT),
        ("power_source", "Grid, solar", POWER_DEFICIT),
        ("power_source", "Candles", POWER_DEFICIT),
        ("water_source", "Piped from a creek", WATER_DEFICIT),
        ("water_source", "Tap and tank", WATER_DEFICIT),
        ("water_source", "Ocean", WATER_DEFICIT),
    ]
    coded = [
        {"field": field, "text": text, "deficit": table.code(text)}
        for field, word, table in words
        for text in (word, f"  {word.upper()} ")
    ]
    localities = [(text.title() + " ", value) for text, value in LOCALITY_DISADVANTAGE.items()]
    return [
        *coded,
        *[
            {"field": "locality", "text": t, "deficit": v}
            for t, v in (*localities, ("Nowhere", None), ("Remote area", None))
        ],
    ]


# In code point order the full-width letter comes before the pictograph; in UTF-16 order, which JavaScript compares by,
# it comes after. The rest differ by case, accent, space and length.
AWKWARD_NAMES = (
    "\U0001f3eb School",
    "\uff33chool",
    "School",
    "School A",
    "School  A",
    "school",
    "\u00c9cole",
    "Zed",
)


def ties() -> dict:
    """The engine's ranges and ranks for small whole scores, so that most bounds meet exactly and the names decide."""
    draw = np.random.default_rng(20261208)
    lower = draw.integers(0, 4, len(AWKWARD_NAMES)).astype(float)
    upper = lower + draw.integers(0, 3, len(AWKWARD_NAMES))
    everyone = np.ones(len(AWKWARD_NAMES), dtype=bool)
    first, last = rank_envelope(lower, upper, AWKWARD_NAMES, everyone)
    if not any(lower[i] == upper[j] for i in range(len(lower)) for j in range(len(lower)) if i != j):
        raise SystemExit("no two bounds meet, so the names decide nothing")
    return {
        "nameOrder": sorted(AWKWARD_NAMES),
        "schools": [
            {"name": name, "lower": lower[i], "upper": upper[i], "first": first[i], "last": last[i]}
            for i, name in enumerate(AWKWARD_NAMES)
        ],
    }


def build() -> dict:
    _, records = study_records("")
    return {
        "generatedBy": "services/api/scripts/generate_your_schools_fixture.py",
        "cases": [expected(case) for case in cases()],
        "needs": need_table(records[0]),
        "texts": texts(),
        "ties": ties(),
    }


def main() -> None:
    # A NumPy number is written as the plain number it holds.
    text = json.dumps(build(), ensure_ascii=False, indent=1, default=lambda value: value.item())
    OUT.write_text(f"{text}\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(REPO)}")


if __name__ == "__main__":
    main()
