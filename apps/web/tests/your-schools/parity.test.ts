/**
 * The map screen's "Add or complete a school" panel works out school need and ranks in the browser. These tests hold it to the scoring engine: every
 * expected figure was written by the engine (services/api/scripts/generate_your_schools_fixture.py) for invented
 * schools, and is compared exactly, to the last bit.
 *
 * Failure modes, each with the test that catches it:
 *  1. A scale value, a clipped share, the count of facility types or the order of the sum differs from the engine's
 *                                                                          -> "school need equals the engine's..."
 *  2. A record's own words are read as another choice than the engine reads: the first matching step does not win, or
 *     a word off the scale is taken for one on it                          -> "a record's words..."
 *  3. A score, a rank, a range or the number of schools counted differs from a real run: a weight, the tie rule, two
 *     completed schools that do not count against each other, a missing land-cover figure filled in, or an unknown
 *     part of a new school not bounded                                     -> "ranks: ..."
 *  4. Equal scores go by the browser's order of names, or bounds that meet exactly are counted the wrong way
 *                                                                          -> "names and bounds that tie..."
 *  5. Answers that do not belong together (two data versions, a rule of another kind) give a wrong rank instead of
 *     none                                                                 -> "answers that cannot be used..."
 *  6. A completed school stays in the pool after the study's list gains it, so it counts twice
 *                                                                          -> "a school the study's list gained..."
 *     A school added before the study had it is counted against itself     -> "a school added before..."
 *     A district with two context figures lends one of them                -> "a district whose schools..."
 *     One rank hides how many schools with a range it leaves out            -> "one rank says..."
 *  7. A 0 the method cannot use, or the permanent count beside it, reads as a good value in the form, or opens
 *     already filled in, so a reader can leave it
 *                                                                          -> "a record's details..."
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  type ChoiceField,
  type Details,
  choiceOf,
  needOf,
  needPartsOf,
  recordedDetail,
} from "@/lib/your-schools/needs";
import {
  type OwnSchool,
  byCodePoint,
  districtOf,
  envelope,
  readStudy,
  standingsOf,
} from "@/lib/your-schools/ranks";
import { parseWith } from "@/lib/screening/schema";
import { type ResultsResponse, inputsResponse, resultsResponse, rulesResponse } from "@/lib/screening/types";

import { type Dataset, readFixture } from "../screening/fixtures";

interface Expected {
  need: number;
  parts: Record<string, number>;
  adds: Record<string, number>;
  lower: number;
  upper: number;
  unknown: string[];
  rank: Record<string, unknown>;
  byNeed: Record<string, number>;
}
interface Saved {
  cases: {
    name: string;
    dataset: string;
    withoutLand: string[];
    own: (OwnSchool & { expected: Expected })[];
  }[];
  needs: { details: Details; need: number; parts: Record<string, number> }[];
  texts: { field: ChoiceField; text: string; deficit: number | null }[];
  ties: {
    nameOrder: string[];
    schools: { name: string; lower: number; upper: number; first: number; last: number }[];
  };
}
const SAVED = JSON.parse(
  readFileSync(path.resolve(__dirname, "../../e2e/fixtures/your-schools.json"), "utf8")
) as Saved;

function answers(dataset: Dataset, rule = "additive_no_u") {
  return {
    rules: parseWith(rulesResponse, readFixture("rules.json", dataset), "rules"),
    results: parseWith(resultsResponse, readFixture(`results/${rule}.json`, dataset), "results"),
    inputs: parseWith(inputsResponse, readFixture("inputs.json", dataset), "inputs"),
  };
}
function studyOf(dataset: Dataset, change: (results: ResultsResponse) => ResultsResponse = (r) => r) {
  const { rules, results, inputs } = answers(dataset);
  const study = readStudy(rules, change(results), inputs);
  if (!study) throw new Error("the saved answers could not be read together");
  return study;
}

describe("school need equals the engine's", () => {
  it("for every choice of power, water and remoteness, and for shares from none to past the whole", () => {
    expect(SAVED.needs).toHaveLength(4 * 3 * 6);
    for (const { details, need, parts } of SAVED.needs) {
      expect(needPartsOf(details)).toEqual(parts);
      expect(needOf(needPartsOf(details))).toBe(need);
    }
  });

  it("a record's words give the choice the engine gives them, or none when they are off its scale", () => {
    const base = SAVED.needs[0].details;
    // The base school's water counts 1, so a power choice is read back as twice the part less 1, and the reverse.
    const part = (field: ChoiceField, choice: string) => {
      const parts = needPartsOf({
        ...base,
        power_source: "generator",
        water_source: "surface",
        [field]: choice,
      });
      return field === "locality" ? parts.locality_disadvantage : parts.service_deficit;
    };
    const asPart = (field: ChoiceField, deficit: number) =>
      field === "locality" ? deficit : field === "power_source" ? (deficit + 1) / 2 : (0.7 + deficit) / 2;
    for (const { field, text, deficit } of SAVED.texts) {
      const choice = choiceOf(field, text);
      if (deficit === null) expect(choice, text).toBeNull();
      else expect(part(field, choice!), text).toBe(asPart(field, deficit));
    }
  });
});

describe("ranks", () => {
  it.each(SAVED.cases.map((c) => [c.name, c] as const))("%s", (_name, saved) => {
    const dataset = (saved.dataset === "default" ? "" : saved.dataset) as Dataset;
    const study = studyOf(dataset, (results) => ({
      ...results,
      rows: results.rows.map((row) =>
        saved.withoutLand.includes(row.school.school_key)
          ? { ...row, components: { ...row.components, L: null } }
          : row
      ),
    }));
    const standings = standingsOf(study, saved.own);
    for (const { id, name, expected } of saved.own) {
      const got = standings.get(id);
      if (!got || typeof got === "string") throw new Error(`${name} has no figure`);
      const { rank, needWeight, ...rest } = got;
      expect(needWeight).toBe(study.weights.N);
      expect({ ...rest, rank: {} }, name).toEqual({ ...expected, rank: {} });
      expect(rank, name).toMatchObject(expected.rank);
    }
  });

  it("names and bounds that tie go as the engine's do, by code point and not by the browser's order", () => {
    const { nameOrder, schools } = SAVED.ties;
    expect([...nameOrder].reverse().sort(byCodePoint)).toEqual(nameOrder);
    // The names tell the two orders apart, or the check above proves nothing.
    expect([...nameOrder].sort()).not.toEqual(nameOrder);
    const pool = schools.map((s) => ({ ...s, sourceName: s.name }));
    for (const s of pool) expect(envelope(s, pool), s.name).toEqual({ first: s.first, last: s.last });
  });

  it("a school the study's list gained, or no longer has, has no figure and counts for nothing", () => {
    const study = studyOf("");
    const details = SAVED.needs[0].details;
    const listed = study.listed[0].id;
    const [queued] = study.queue.keys();
    const own = (id: string): OwnSchool => ({ kind: "study", id, name: id, details });
    const all = standingsOf(study, [own(listed), own("PNG-SEC-none"), own(queued)]);
    expect(all.get(listed)).toBe("listed");
    expect(all.get("PNG-SEC-none")).toBe("gone");
    expect(all.get(queued)).toEqual(standingsOf(study, [own(queued)]).get(queued));
  });

  it("a school added before the study had it is not counted against itself, however its name is spelled", () => {
    const study = studyOf("");
    const details = SAVED.needs[0].details;
    const added = (id: string, name: string): OwnSchool => ({
      kind: "new",
      id,
      name,
      province: "North Province",
      district: "North One",
      details,
    });
    const all = standingsOf(study, [
      added("a", "sample  school 08"),
      added("b", "Sample School 21"),
      added("c", "Still Outside"),
    ]);
    expect(all.get("a")).toBe("joined");
    expect(all.get("b")).toBe("joined");
    expect(all.get("c")).toEqual(standingsOf(study, [added("c", "Still Outside")]).get("c"));
  });

  it("a district whose schools have two context figures has none, so a new school there is bounded", () => {
    const study = studyOf("");
    // The invented schools of North One were given figures of their own, which the real data never does.
    expect(districtOf(study, "North Province", "North One")).toEqual({ name: "North One", context: null });
    const school: OwnSchool = {
      kind: "new",
      id: "n",
      name: "New",
      province: "North Province",
      district: "North One",
      details: SAVED.needs[0].details,
    };
    expect(standingsOf(study, [school]).get("n")).toMatchObject({ unknown: ["A", "R", "Q", "E", "L"] });
  });

  it("one rank says how many schools with a range it leaves out, the reader's own included", () => {
    const study = studyOf("");
    const [first] = study.queue.keys();
    const details = SAVED.needs[0].details;
    const ranges = (own: OwnSchool[]) => {
      const got = standingsOf(study, own).get(first);
      return typeof got === "object" && got.rank.kind === "one" ? got.rank.ranges : null;
    };
    const completed: OwnSchool = { kind: "study", id: first, name: "x", details };
    const added: OwnSchool = { kind: "new", id: "n", name: "New", province: "P", district: "D", details };
    expect(study.listed.filter((s) => !s.exact)).toHaveLength(5);
    expect(ranges([completed])).toBe(5);
    expect(ranges([completed, added])).toBe(6);
  });

  it("answers that cannot be used together give no study at all", () => {
    const { rules, results, inputs } = answers("");
    expect(readStudy(rules, results, { ...inputs, input_version: "another" })).toBeNull();
    // An urgency rule, a need-first rule and a largest-factor rule each add up another way.
    for (const rule of ["additive_u", "need_first_no_u", "bottleneck_no_u"])
      expect(readStudy(rules, answers("", rule).results, inputs), rule).toBeNull();
  });
});

describe("a record's details", () => {
  const record = { total_classrooms: 8, permanent_classrooms: 6, teachers: 10, power_source: "Generator " };
  it.each([
    ["a usable count", record, "total_classrooms", { state: "known", value: "8" }],
    ["a blank", { teachers: null }, "teachers", { state: "missing" }],
    ["a field the record does not have", {}, "libraries", { state: "missing" }],
    ["0 classrooms", { total_classrooms: 0 }, "total_classrooms", { state: "check", said: "0" }],
    [
      "0 permanent beside 0 in total",
      { total_classrooms: 0, permanent_classrooms: 0 },
      "permanent_classrooms",
      { state: "check", said: "0" },
    ],
    [
      "more permanent classrooms than classrooms",
      { total_classrooms: 4, permanent_classrooms: 9 },
      "permanent_classrooms",
      { state: "check", said: "9" },
    ],
    [
      "every classroom permanent",
      { total_classrooms: 4, permanent_classrooms: 4 },
      "permanent_classrooms",
      { state: "known", value: "4" },
    ],
    ["no library", { libraries: 0 }, "libraries", { state: "known", value: "0" }],
    ["a negative count", { libraries: -1 }, "libraries", { state: "check", said: "-1" }],
    ["a part of a room", { workshops: 1.5 }, "workshops", { state: "check", said: "1.5" }],
    ["a power source", record, "power_source", { state: "known", value: "generator" }],
    [
      "a word off the scale",
      { power_source: "Candles" },
      "power_source",
      { state: "check", said: "Candles" },
    ],
  ] as const)("%s", (_what, inputs, field, expected) => {
    expect(recordedDetail(inputs, field)).toEqual(expected);
  });
});
