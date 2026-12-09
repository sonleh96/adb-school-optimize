/**
 * The words around the method page's leave-one-part-out chart, built from the figures.
 *
 * Failure modes, each with the test that catches it:
 *  1. The statement's count differs from the figures, or reads wrongly for one school or for 10 or more
 *                                                                  -> "the statement counts the schools..."
 *  2. The note's count of changed schools differs from the teacher housing row -> "the note's count..."
 *  3. New figures stop supporting the note's claim that the parts of school need move the list more than the smaller
 *     parts, and the page still says it                            -> "the note refuses figures..."
 *  4. A row the note needs is missing, and the note says "undefined" -> "the note refuses figures..."
 *  5. The generated figures lose a row, a group or a count outside 0 to 20 slips in -> "the generated figures..."
 */
import { describe, expect, it } from "vitest";

import { OMISSIONS } from "@/lib/home/omissions.generated";
import { omissionWords, type Omissions } from "@/lib/home/omissions";

/** The figures with some rows' kept counts, or the stay count, changed. */
function withKept(kept: Record<string, number>, stay = OMISSIONS.stayWhateverNeedPartIsLeftOut): Omissions {
  return {
    ...OMISSIONS,
    rows: OMISSIONS.rows.map((r) => (r.id in kept ? { ...r, kept: kept[r.id] } : r)),
    stayWhateverNeedPartIsLeftOut: stay,
  };
}

describe("the leave-one-part-out words", () => {
  it("the statement counts the schools that stay, in words to nine and in figures from 10", () => {
    expect(omissionWords(OMISSIONS).statement).toBe(
      "Six schools stay in the top 20 whichever part of school need is left out."
    );
    expect(omissionWords(withKept({}, 1)).statement).toMatch(/^One school stays in the top 20 /);
    expect(omissionWords(withKept({}, 0)).statement).toMatch(/^No schools stay in the top 20 /);
    expect(omissionWords(withKept({}, 12)).statement).toMatch(/^12 schools stay in the top 20 /);
  });

  it("the note's count of changed schools is 20 less those teacher housing keeps", () => {
    const housing = OMISSIONS.rows.find((r) => r.id === "omit_teacher_housing")!;
    expect(omissionWords(OMISSIONS).note).toContain(`changes ${20 - housing.kept} of the top 20,`);
    expect(omissionWords(withKept({ omit_teacher_housing: 15 })).note).toContain("changes 5 of the top 20,");
  });

  it("the note refuses figures that no longer support it", () => {
    // A smaller part that moves the list as much as a part of school need.
    expect(() => omissionWords(withKept({ omit_aqi: 18 }))).toThrow(/smaller part/);
    // No teacher housing row.
    expect(() =>
      omissionWords({ ...OMISSIONS, rows: OMISSIONS.rows.filter((r) => r.id !== "omit_teacher_housing") })
    ).toThrow(/omit_teacher_housing/);
  });

  it("the generated figures hold the five parts of school need, then six others, each a count of 20", () => {
    expect(OMISSIONS.rows.map((r) => r.group)).toEqual([
      ...Array(5).fill("need"),
      ...Array(6).fill("context"),
    ]);
    for (const r of OMISSIONS.rows) {
      expect(r.of).toBe(20);
      expect(Number.isInteger(r.kept) && r.kept >= 0 && r.kept <= 20, r.id).toBe(true);
    }
    const leastKept = Math.min(...OMISSIONS.rows.filter((r) => r.group === "need").map((r) => r.kept));
    expect(OMISSIONS.stayWhateverNeedPartIsLeftOut).toBeLessThanOrEqual(leastKept);
  });
});
