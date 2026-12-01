/**
 * Where each value came from: the data version line, the export's first line, each input's help text, the method
 * details' sources line and the card's sentences, read from the API's `sources` and a school's `provenance`.
 *
 * Failure modes, each with the test that catches it:
 *  1. The paper's version gains Mosaic wording: a release, a Mosaic source or a reliability note appears in a line
 *     that read the same before Mosaic.
 *  2. A `none_found` value reads as missing on the card, or a missing value reads as a finding of none.
 *  3. A version with no `sources` (an API from before them), or a malformed `sources` block, breaks the data version
 *     line or the page's parse.
 *  4. A Mosaic version's line, export first line, help text or method details do not name its release and sources,
 *     or the method details also name a file the version does not read.
 *  5. The low reliability Mosaic gives a value is missing from the help text, said in more than one sentence, or said
 *     of an input Mosaic did not rate low.
 *  6. The new words break the copy system's rules: a banned word, a dash, a dangling clause.
 *  7. A version where every school has an air-quality figure, as Mosaic's has, says "No schools ... have no
 *     air-quality figure", a double negative.
 *
 * The schools are the API's own saved responses for invented schools (`e2e/fixtures/screening`), and the sources
 * are shaped as the API sends them for `PNG-2025.2`. No real school or value appears here.
 */
import { describe, expect, it } from "vitest";

import {
  type DataSources,
  buildTerms,
  copyFor,
  dataSources,
  inputSentence,
  LAYOUT,
  missingValueNote,
  schoolFromDetail,
  sourceSentence,
} from "@/lib/screening/copy";
import { buildMethod } from "@/lib/screening/copy/method";
import { parseWith } from "@/lib/screening/schema";
import { type InputSource, rulesResponse, schoolDetailResponse } from "@/lib/screening/types";
import { listHead } from "@/lib/screening/workspace/plain-list";

import { KEYS, textProblems } from "./screening/copy/helpers";
import { copy as clone, readFixture } from "./screening/fixtures";

const DAY = "3 Dec 2026";

const STUDY_FILES: InputSource[] = [
  {
    kind: "study_file",
    name: "datasets/png_curated_sec_schools_access_v3_clean.csv",
    release: null,
    fields: [],
  },
  {
    kind: "study_file",
    name: "EXP-15 results/tables/prepared_current_school_data.csv",
    release: null,
    fields: [],
  },
  { kind: "study_file", name: "EXP-20 features/results/environment_features.csv", release: null, fields: [] },
];
const field = (name: string, names: string[], levels: Record<string, number>) => ({
  field: name,
  source_names: names,
  confidence_levels: levels,
});
const MOSAIC: InputSource[] = [
  STUDY_FILES[0],
  STUDY_FILES[1],
  {
    kind: "mosaic_dataset",
    name: "mosaic school dataset",
    release: "PNG-2025.2",
    fields: [
      field("walking_catchment_population", ["WorldPop R2025A", "OpenStreetMap roads"], {
        medium: 20,
        low: 2,
      }),
      field("aqi_p95_selected", ["CAMS forecasts"], { low: 22 }),
      field("emissions_co2e_100yr_10km_tonnes", ["Climate TRACE v5.10.0"], { low: 3 }),
      field("water_flooded_vegetation_fraction_500m", ["Dynamic World 2025"], { medium: 9 }),
      field("district_luminosity_area_integral", ["VIIRS monthly night lights"], { high: 22 }),
      field("conflict_population_exposure", ["UCDP GED 26.1", "WorldPop R2025A"], { low: 4 }),
    ],
  },
];
const paper = dataSources("paper-2026-10-12", STUDY_FILES)!;
const mosaic = dataSources("mosaic-png-2025-2", MOSAIC)!;

const SOURCED_TERMS = [
  "reach",
  "air_quality",
  "emissions",
  "land_cover",
  "area_activity",
  "area_conflict",
] as const;

/** A school's detail as the API saves it, with Mosaic's statuses and the inputs they explain. */
function detail(
  key: string,
  provenance: { field: string; status: string }[],
  inputs: Record<string, number | null>
) {
  const raw = clone(readFixture(`schools/${key}.json`)) as Record<string, unknown> & {
    inputs: Record<string, unknown>;
  };
  Object.assign(raw.inputs, inputs);
  return parseWith(schoolDetailResponse, { ...raw, provenance }, "school");
}

// 1 -------------------------------------------------------------------------------------------

describe("the paper's version", () => {
  it("keeps its data version line, export first line and help texts word for word", () => {
    expect(paper.release).toBeNull();
    expect(LAYOUT.dataVersion("paper-2026-10-12", DAY, paper.release)).toBe(
      LAYOUT.dataVersion("paper-2026-10-12", DAY)
    );
    const before = buildTerms();
    const after = buildTerms({}, undefined, undefined, paper);
    for (const key of SOURCED_TERMS) expect(after[key].help).toBe(before[key].help);

    const day = new Date(2026, 11, 3);
    const [first] = listHead(
      copyFor({ sources: paper }),
      "additive_no_u",
      { version: "paper-2026-10-12", release: paper.release, status: null },
      day
    );
    // Word for word the first line a list with no release has always had.
    const [unsourced] = listHead(
      copyFor(),
      "additive_no_u",
      { version: "paper-2026-10-12", status: null },
      day
    );
    expect(first).toBe(unsourced);
  });

  it("lists only the study's files in the method details", () => {
    const line = buildMethod({ sources: paper }).sources!;
    expect(line).toBe(
      "Data version paper-2026-10-12 comes from the study's files: the school table, EXP-15 and EXP-20."
    );
  });

  it("words a school's inputs as before when the API sends no provenance", () => {
    const school = schoolFromDetail(detail(KEYS.interval, [], {}), "additive_u");
    const plain = schoolFromDetail(
      parseWith(schoolDetailResponse, readFixture(`schools/${KEYS.interval}.json`), "s"),
      "additive_u"
    );
    expect(school.statuses).toBeUndefined();
    for (const key of ["air", "emissions", "land"] as const)
      expect(inputSentence(school, key)).toBe(inputSentence(plain, key));
  });
});

// 2 -------------------------------------------------------------------------------------------

describe("a none_found value and a missing value on the card", () => {
  const school = (status: string, inputs: Record<string, number | null>, f: string) =>
    schoolFromDetail(detail(KEYS.interval, [{ field: f, status }], inputs), "additive_u");

  it("say no emission source lies within 10 km for none_found, and not recorded for missing", () => {
    const none = school(
      "none_found",
      { emissions_co2e_100yr_10km_tonnes: 0 },
      "emissions_co2e_100yr_10km_tonnes"
    );
    const missing = school(
      "missing",
      { emissions_co2e_100yr_10km_tonnes: null },
      "emissions_co2e_100yr_10km_tonnes"
    );
    expect(inputSentence(none, "emissions")).toBe(
      "The Climate TRACE inventory lists no fixed emission sources within 10 km."
    );
    expect(inputSentence(missing, "emissions")).toMatch(/not recorded/);
  });

  it("say no air-quality figure was found for none_found, apart from one that is not recorded", () => {
    const none = school("none_found", { aqi_p95_selected: null }, "aqi_p95_selected");
    const missing = school("missing", { aqi_p95_selected: null }, "aqi_p95_selected");
    expect(inputSentence(none, "air")).toBe(
      "No air-quality figure was found for its location, so it is not counted as 0."
    );
    expect(inputSentence(missing, "air")).toMatch(/^Its air-quality figure is not recorded\./);
  });

  it("keep that difference in the card's note for a value it cannot show", () => {
    const none = school("none_found", { aqi_p95_selected: null }, "aqi_p95_selected");
    const missing = school("missing", { aqi_p95_selected: null }, "aqi_p95_selected");
    expect(missingValueNote(none, "air")).toMatch(/^No air-quality figure was found for its location/);
    expect(missingValueNote(missing, "air")).toMatch(/^No air-quality figure is recorded for this school/);
  });

  it("say none of the area is water for a none_found land cover", () => {
    const none = school(
      "none_found",
      { water_flooded_vegetation_fraction_500m: 0 },
      "water_flooded_vegetation_fraction_500m"
    );
    expect(inputSentence(none, "land")).toMatch(/^Satellite maps class none of the area within 500 m/);
  });
});

// 3 -------------------------------------------------------------------------------------------

describe("a version with no sources", () => {
  it("parses and keeps its data version line when the API sends no sources", () => {
    const rules = parseWith(rulesResponse, readFixture("rules.json"), "rules");
    const version = rules.input_versions![0];
    expect(version.sources).toBeUndefined();
    expect(dataSources(version.input_version, version.sources)).toBeNull();
    expect(LAYOUT.dataVersion(version.input_version, DAY, null)).toBe(
      `Data version ${version.input_version}, loaded ${DAY}.`
    );
  });

  it("keeps the version and its day when the sources block is malformed", () => {
    const raw = clone(readFixture("rules.json")) as { input_versions: Record<string, unknown>[] };
    raw.input_versions[0].sources = [{ kind: "mosaic_dataset", release: 7 }];
    const rules = parseWith(rulesResponse, raw, "rules");
    expect(rules.input_versions?.[0].created_at).toBeTruthy();
    expect(rules.input_versions?.[0].sources).toBeUndefined();
  });

  it("names no sources in the method details", () => {
    expect(buildMethod({ sources: null }).sources).toBeNull();
  });
});

// 4 -------------------------------------------------------------------------------------------

describe("the Mosaic version", () => {
  it("names the release in the data version line", () => {
    expect(LAYOUT.dataVersion("mosaic-png-2025-2", DAY, mosaic.release)).toBe(
      `Data version mosaic-png-2025-2, loaded ${DAY}. Six of its inputs, such as air quality and how many people live nearby, come from the Mosaic data service, release PNG-2025.2.`
    );
  });

  it("names the method, the date, the data version and the release in the export's first line", () => {
    const bound = copyFor({ sources: mosaic });
    const day = new Date(2026, 11, 3);
    const [first] = listHead(
      bound,
      "additive_no_u",
      { version: "mosaic-png-2025-2", release: mosaic.release, status: null },
      day
    );
    expect(first).toContain(bound.rulePlainName("additive_no_u"));
    expect(first).toContain(bound.formatDay(day));
    expect(first).toContain("data version mosaic-png-2025-2");
    expect(first).toContain("PNG-2025.2");
  });

  it("names the release's Climate TRACE version in the emissions help text", () => {
    const help = copyFor({ sources: mosaic }).TERMS.emissions.help;
    expect(help).toContain("Climate TRACE v5.10.0 through Mosaic release PNG-2025.2");
    // The inventory is named once, with its version, not also as the paper's unversioned inventory.
    expect(help).not.toContain("the Climate TRACE inventory");
  });

  it("names the land-cover map once, by its source", () => {
    const help = copyFor({ sources: mosaic }).TERMS.land_cover.help;
    expect(help.match(/Taken from/g)).toHaveLength(1);
    expect(help).toContain("Dynamic World 2025 through Mosaic release PNG-2025.2");
  });

  it("lists its own sources in the method details and no file it does not read", () => {
    const line = buildMethod({ sources: mosaic }).sources!;
    expect(line).toContain("air quality from CAMS forecasts");
    expect(line).toContain("Mosaic release PNG-2025.2");
    expect(line).toContain("the school table and EXP-15");
    expect(line).not.toContain("EXP-20");
  });
});

// 5 -------------------------------------------------------------------------------------------

describe("low reliability", () => {
  const terms = copyFor({ sources: mosaic }).TERMS;
  const sentences = (text: string) => text.split(/(?<=\.)\s+(?=[A-Z])/);

  it("is said once, in one sentence that names CAMS, in the air-quality help text", () => {
    const low = sentences(terms.air_quality.help).filter((s) => /reliability/.test(s));
    expect(low).toEqual([
      "Taken from CAMS forecasts through Mosaic release PNG-2025.2, which rates the reliability of every one of these figures as low.",
    ]);
  });

  it("is said with its count when only some values are low, and not at all when none is", () => {
    expect(terms.reach.help).toContain(
      "which rates the reliability as low for 2 of the 22 schools it rated."
    );
    expect(terms.land_cover.help).not.toMatch(/reliability/);
    expect(terms.area_activity.help).not.toMatch(/reliability/);
  });

  it("counts only the values Mosaic rated, not those it rated unknown", () => {
    const sources = dataSources("mosaic-x", [
      { ...MOSAIC[2], fields: [field("aqi_p95_selected", ["CAMS forecasts"], { low: 2, unknown: 3 })] },
    ]);
    expect(sourceSentence(sources, "air")).toBe(
      "Taken from CAMS forecasts through Mosaic release PNG-2025.2, which rates the reliability of every one of these figures as low."
    );
  });

  it("never reaches the first screen's lines", () => {
    expect(LAYOUT.dataVersion("mosaic-png-2025-2", DAY, mosaic.release)).not.toMatch(/reliab|low/);
  });
});

// 6 -------------------------------------------------------------------------------------------

describe("the new words", () => {
  const sources: DataSources[] = [paper, mosaic];
  it.each(sources)("follow the copy system's rules for $version", (s) => {
    const terms = copyFor({ sources: s }).TERMS;
    const lines = [
      ...SOURCED_TERMS.map((key) => terms[key].help),
      LAYOUT.dataVersion(s.version, DAY, s.release),
      LAYOUT.listMade(
        copyFor().rulePlainName("additive_no_u"),
        copyFor().ruleLabel("additive_no_u"),
        DAY,
        s.version,
        s.release
      ),
      buildMethod({ sources: s }).sources!,
    ];
    for (const line of lines) expect(textProblems(line), line).toEqual([]);
  });
});

// 7 -------------------------------------------------------------------------------------------

describe("an air-quality count of 0", () => {
  it("says every school has a figure", () => {
    const help = buildTerms({ airMissing: 0, ranked: 20, all: 30 }).air_quality.help;
    expect(help).toContain("Every school that can be put in order has an air-quality figure.");
    expect(help).not.toMatch(/\bno air-quality figure/);
  });
});
