"""Tests for write_method_omissions.py, on invented results. Run: python3 -m unittest discover -s scripts

Failure modes, each with its test:
 1. A scenario the chart needs is missing, so a row would be blank      -> test_missing_scenario_stops
 2. A count is not a whole number from 0 to 20                          -> test_count_out_of_range_stops
 3. The two files disagree, so the chart and the stay count would differ -> test_files_that_disagree_stop
 4. A failed run leaves a half-written or stale file                     -> each failing test checks nothing is written
 5. A school's name reaches the public page                              -> test_output_holds_counts_only
 6. The stay count counts the wrong schools                               -> test_output_holds_counts_only (6 of 20)
"""

import csv
import tempfile
import unittest
from pathlib import Path

import write_method_omissions as w

NAME = "INVENTED-SCHOOL-{}"
SCENARIOS = [w.PRIMARY, *(s for s, _, _ in w.ROWS)]
NEED = [s for s, g, _ in w.ROWS if g == "need"]


def ranks(scenario):
    """30 invented schools ranked 1 to 30. Each part of school need pushes a different few of schools 6 to 19 out of
    the top 20, and together they push out all of them, so schools 0 to 5 alone stay whichever part is left out."""
    order = list(range(30))
    if scenario in NEED:
        i = NEED.index(scenario)
        out = [s for s in range(6 + 3 * i, 9 + 3 * i) if s < 20]
        rest = [s for s in order if s not in out]
        order = rest[:20] + out + rest[20:]
    return {school: rank + 1 for rank, school in enumerate(order)}


def write_sources(folder, kept=None, drop=None):
    tops = {s: {k for k, r in ranks(s).items() if r <= 20} for s in SCENARIOS}
    kept = kept or {}
    with open(folder / w.COMPARISONS, "w", newline="") as f:
        out = csv.writer(f)
        out.writerow(["scenario_id", "top20_overlap"])
        for s in SCENARIOS:
            if s != drop:
                out.writerow([s, kept.get(s, len(tops[w.PRIMARY] & tops[s]))])
    with open(folder / w.SCHOOLS, "w", newline="") as f:
        out = csv.writer(f)
        out.writerow(
            [
                "School Name",
                "scenario_id",
                "Province",
                "District",
                "Locality",
                "condition_eligible",
                "rank_point_complete_cohort",
            ]
        )
        for s in SCENARIOS:
            for school, rank in ranks(s).items():
                out.writerow([NAME.format(school), s, "P", "D", "Remote", "True", rank])


class WriteTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name)
        self.output = self.folder / "out.generated.ts"

    def tearDown(self):
        self.tmp.cleanup()

    def run_script(self):
        return w.main(["--source", str(self.folder), "--output", str(self.output)])

    def test_output_holds_counts_only(self):
        write_sources(self.folder)
        self.assertEqual(self.run_script(), 0)
        text = self.output.read_text()
        self.assertNotIn("INVENTED-SCHOOL", text)
        self.assertIn("stayWhateverNeedPartIsLeftOut: 6,", text)
        self.assertIn(
            'id: "omit_teacher_housing", group: "need", label: "Teacher housing", kept: 17, of: 20', text
        )
        self.assertEqual(text.count("Object.freeze({ id:"), len(w.ROWS))

    def test_missing_scenario_stops(self):
        write_sources(self.folder, drop="omit_land")
        self.assertEqual(self.run_script(), 1)
        self.assertFalse(self.output.exists())

    def test_count_out_of_range_stops(self):
        for bad in (21, -1, "x"):
            write_sources(self.folder, kept={"omit_aqi": bad})
            self.assertEqual(self.run_script(), 1, bad)
            self.assertFalse(self.output.exists())

    def test_files_that_disagree_stop(self):
        write_sources(self.folder, kept={"omit_classroom": 20})
        self.assertEqual(self.run_script(), 1)
        self.assertFalse(self.output.exists())


if __name__ == "__main__":
    unittest.main()
