/**
 * Where a data version's values came from, read from the API's `sources` and put into words. A version built only
 * from the study's files has no release and no sourced inputs, so the help text, the data version line and the
 * files' first line read as they did before the location data. Only the method details' sources line names its files.
 *
 * The words name each input's primary sources, such as CAMS forecasts, and the year of the release, never the service
 * the API read them through or the release's own ID: a reader knows the first and has no use for the second.
 */
import { formatCount, joinList } from "./format";
import { type InputSource, SOURCE_KIND } from "../types";

/** The inputs the location data can supply, by the copy's own names. */
export type SourcedInput = "reach" | "air" | "emissions" | "land" | "activity" | "conflict";

/** Each location-data field the engine scores, by the copy's name for the input. */
export const INPUT_OF_FIELD: Readonly<Record<string, SourcedInput>> = {
  walking_catchment_population: "reach",
  aqi_p95_selected: "air",
  emissions_co2e_100yr_10km_tonnes: "emissions",
  water_flooded_vegetation_fraction_500m: "land",
  district_luminosity_area_integral: "activity",
  conflict_population_exposure: "conflict",
};

export interface SourcedInputWords {
  /** The short names of the sources the value comes from, such as "CAMS forecasts". */
  readonly names: readonly string[];
  /** How many measured values the location data rated high, medium or low (not `unknown`), and how many low. */
  readonly rated: number;
  readonly low: number;
}

export interface DataSources {
  readonly version: string;
  /**
   * The release of the location data the version takes its sourced inputs from, as the API names it; null for a
   * version built only from the study's files. The words never show it; `sourcesOf` gives its year.
   */
  readonly release: string | null;
  readonly inputs: Readonly<Partial<Record<SourcedInput, SourcedInputWords>>>;
  /** The study's files the version reads, by their short names, in manifest order. */
  readonly files: readonly string[];
}

/** A study file in a reader's words: the raw table is the school table, a prepared table is the study's prepared data. */
const fileName = (name: string): string =>
  /^EXP-\d+/.test(name) ? "the study's prepared data" : "the school table";

/** The sources of one version, or null when the API sent none (an API from before `sources`). */
export function dataSources(
  version: string,
  sources: readonly InputSource[] | undefined
): DataSources | null {
  if (!sources) return null;
  const located = sources.find((s) => s.kind === SOURCE_KIND.locationData && s.release !== null) ?? null;
  const inputs: Partial<Record<SourcedInput, SourcedInputWords>> = {};
  for (const field of located?.fields ?? []) {
    const input = INPUT_OF_FIELD[field.field];
    if (!input || field.source_names.length === 0) continue;
    const levels = field.confidence_levels;
    inputs[input] = {
      names: field.source_names,
      rated: (levels.high ?? 0) + (levels.medium ?? 0) + (levels.low ?? 0),
      low: field.confidence_levels.low ?? 0,
    };
  }
  return {
    version,
    release: located?.release ?? null,
    inputs,
    // Two prepared tables read as one phrase, so each name is said once.
    files: [...new Set(sources.filter((s) => s.kind === SOURCE_KIND.studyFile).map((s) => fileName(s.name)))],
  };
}

/**
 * What a version's sourced inputs come from, as the words say it: "2025 sources", from the year in the release's ID
 * (PNG-2025.2), or "newer sources" for an ID with no year. Null for a version of the study's files only.
 */
export function sourcesOf(release: string | null | undefined): string | null {
  if (!release) return null;
  const year = /(?:^|\D)((?:19|20)\d\d)(?:\D|$)/.exec(release)?.[1];
  return year ? `${year} sources` : "newer sources";
}

/**
 * The words an input's help text adds when the input comes from the location data: its primary sources, and how
 * reliable the data rates its values when it rates any low. Null when the input does not come from there.
 */
export function sourceSentence(sources: DataSources | null | undefined, input: SourcedInput): string | null {
  const words = sources?.release ? sources.inputs[input] : undefined;
  if (!sources?.release || !words) return null;
  const from = `Taken from ${joinList(words.names)}`;
  if (words.low === 0) return `${from}.`;
  if (words.low === words.rated) return `${from}; every one of these figures has a low reliability rating.`;
  return `${from}; the figure has a low reliability rating at ${formatCount(words.low)} of the ${formatCount(words.rated)} schools with a rating.`;
}
