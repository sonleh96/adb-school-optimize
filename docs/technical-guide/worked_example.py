"""Compute the worked example of the technical guide with the tool's own scoring engine.

Every school here is invented. Run with Python 3.10 or later, numpy and pandas:

    python docs/technical-guide/worked_example.py

The engine scales some inputs against the 5th and 95th percentiles of all the records it is given.
To give an invented school the scale of the real list, the script adds invented filler records whose values
put those percentiles on the anchors of the 2025 data. The fillers record 0 classrooms, so the evidence gate holds
them back from the ranking, but they still count for the scale, as the 88 held-back records do in the real data.
"""

from __future__ import annotations

import math
import sys
from dataclasses import asdict, replace
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "packages/school_scoring"))

from school_scoring.screening.components import prepare  # noqa: E402
from school_scoring.screening.engine import screen  # noqa: E402
from school_scoring.screening.inputs import SchoolRecord  # noqa: E402

# The 5th and 95th percentiles over the 212 records of the 2025 data, as the engine reports them.
# The second element says whether they are on the log(1 + x) scale.
ANCHORS = {
    "secondary_students_per_1000": (39.650000000000006, 248.0, False),
    "district_luminosity_area_integral": (4.996244004314811, 7.95783051696818, True),
    "conflict_population_exposure": (0.0, 11.212057532076635, True),
    "walking_catchment_population": (6.002585973808853, 10.417140375122482, True),
    "aqi_p95_selected": (31.4399995803833, 64.810001373291, False),
    "emissions_co2e_100yr_10km_tonnes": (0.0, 9.748863788427288, True),
}

W = SchoolRecord(
    school_name="School W",
    province="Example Province",
    district="District W",
    locality="Remote",
    permanent_classrooms=3.0,
    total_classrooms=8.0,
    teachers=15.0,
    teacher_houses=6.0,
    libraries=1.0,
    workshops=0.0,
    practical_skills_buildings=0.0,
    home_economics_buildings=1.0,
    computer_labs=0.0,
    specialized_classrooms=0.0,
    power_source="Solar",
    water_source="Tank",
    secondary_students_per_1000=110.0,
    female_students_g7_12=900.0,
    total_enrollment_g7_12=2000.0,
    conflict_population_exposure=0.0,
    progression_g10_corrected_pct=62.0,
    progression_g12_corrected_pct=18.0,
    district_luminosity_area_integral=800.0,
    urgency_source_scalar=0.0,
    walking_catchment_population=6000.0,
    aqi_p95_selected=50.0,
    emissions_co2e_100yr_10km_tonnes=0.0,
    water_flooded_vegetation_fraction_500m=0.08,
)
# A little less school need than W, in a district with worse figures, with more people and worse modelled air.
X = replace(
    W,
    school_name="School X",
    district="District X",
    permanent_classrooms=4.0,
    teacher_houses=7.0,
    secondary_students_per_1000=60.0,
    progression_g10_corrected_pct=35.0,
    progression_g12_corrected_pct=10.0,
    district_luminosity_area_integral=300.0,
    walking_catchment_population=20000.0,
    aqi_p95_selected=62.0,
)
# Low school need in the district with the worst figures.
Y = replace(
    W,
    school_name="School Y",
    district="District Y",
    locality="Accessible",
    permanent_classrooms=6.0,
    teacher_houses=11.0,
    libraries=1.0,
    workshops=1.0,
    computer_labs=1.0,
    power_source="Grid",
    water_source="Tank",
    secondary_students_per_1000=35.0,
    female_students_g7_12=700.0,
    conflict_population_exposure=40000.0,
    progression_g10_corrected_pct=20.0,
    progression_g12_corrected_pct=5.0,
    district_luminosity_area_integral=150.0,
)
# Close to W, with no air-quality value.
Z = replace(
    W,
    school_name="School Z",
    district="District Z",
    teacher_houses=7.0,
    aqi_p95_selected=None,
)


def fillers(count: int = 17) -> list[SchoolRecord]:
    """Two records at each anchor and the rest halfway, so that with 4 schools the anchors are the percentiles."""
    made = []
    for i in range(count):
        share = 0.0 if i < 2 else 1.0 if i >= count - 2 else 0.5
        values = {}
        for field, (low, high, logged) in ANCHORS.items():
            at = low + share * (high - low)
            values[field] = math.expm1(at) if logged else at
        made.append(replace(W, school_name=f"Filler {i:02d}", total_classrooms=0.0, **values))
    return made


def main() -> None:
    # With 21 values the percentiles fall on the 2nd and 20th. The 4 schools and 17 fillers give 21 values of every
    # field but air quality, which School Z lacks, so one more filler supplies only an air-quality value.
    extra = replace(fillers()[8], school_name="Filler air", **{f: None for f in ANCHORS if f != "aqi_p95_selected"})
    prepared = prepare((W, X, Y, Z, *fillers(), extra))
    print("Anchors")
    for a in prepared.anchors:
        if a.source_field in ANCHORS:
            low, high, _ = ANCHORS[a.source_field]
            assert a.n_valid == 21 and math.isclose(a.p05, low, abs_tol=1e-9) and math.isclose(a.p95, high), a
            print(f"  {a.source_field:38s} p05 {a.p05:9.4f}  p95 {a.p95:9.4f}")

    runs = {r: screen(prepared, r) for r in ("additive_no_u", "need_first_no_u", "bottleneck_no_u")}
    main_run = {r.school_name: r for r in runs["additive_no_u"].results}
    w = main_run["School W"]
    print("\nSchool W, step by step")
    for title, parts in (("need", w.need_parts), ("area", w.area_parts)):
        for name, value in asdict(parts).items():
            print(f"  {title} {name:34s} {value:.4f}")
    for c in "NARQEL":
        print(f"  {c} = {getattr(w.components, c):.4f}")
    for c in w.contributions:
        print(f"  {c.component.value} weight {c.weight:.4f} adds {c.lower:.4f}")
    print(f"  S0 = {w.score_point:.4f}")
    v = w.components
    by_hand = (12 * v.N + 3 * v.A + v.R + v.Q + v.E + v.L) / 19
    assert math.isclose(by_hand, w.score_point, rel_tol=1e-12)
    b = next(r for r in runs["bottleneck_no_u"].results if r.school_name == "School W")
    print(f"  T0 = {b.score_point:.4f}")

    for rule, run in runs.items():
        print(f"\n{rule}: {run.manifest.rule_formula}")
        for r in run.results[:4]:
            print(
                f"  {r.school_name} {r.cohort.value:9s} N {r.components.N:.4f} A {r.components.A:.4f} "
                f"score {r.score_lower:.4f} to {r.score_upper:.4f} "
                f"point rank {r.rank_point} bounds {r.rank_best} to {r.rank_worst}"
            )
    held = [r for r in runs["additive_no_u"].results if r.gate_failures]
    print(f"\nHeld back: {len(held)} fillers, reasons {sorted({f.value for r in held for f in r.gate_failures})}")


if __name__ == "__main__":
    main()
