/**
 * Where a data version's values came from, read from the API's `sources` and put into words. A version built only
 * from the study's files has no release and no sourced inputs, so the help text, the data version line and the
 * files' first line read as they did before Mosaic. Only the method details' sources line names its files.
 */
import { formatCount, joinList } from "./format";
import type { InputSource } from "../types";

/** The inputs Mosaic can supply, by the copy's own names. */
export type SourcedInput = "reach" | "air" | "emissions" | "land" | "activity" | "conflict";

/** Each Mosaic field the engine scores, by the copy's name for the input. */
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
  /** How many measured values Mosaic rated high, medium or low (not `unknown`), and how many of those low. */
  readonly rated: number;
  readonly low: number;
}

export interface DataSources {
  readonly version: string;
  /** The exact Mosaic release, such as PNG-2025.2; null for a version built only from the study's files. */
  readonly release: string | null;
  readonly inputs: Readonly<Partial<Record<SourcedInput, SourcedInputWords>>>;
  /** The study's files the version reads, by their short names, in manifest order. */
  readonly files: readonly string[];
}

/** A study file's short name: its experiment (EXP-15) or, for the raw table, the school table. */
const fileName = (name: string): string => /^EXP-\d+/.exec(name)?.[0] ?? "the school table";

/** The sources of one version, or null when the API sent none (an API from before `sources`). */
export function dataSources(
  version: string,
  sources: readonly InputSource[] | undefined
): DataSources | null {
  if (!sources) return null;
  const mosaic = sources.find((s) => s.kind === "mosaic_dataset" && s.release !== null) ?? null;
  const inputs: Partial<Record<SourcedInput, SourcedInputWords>> = {};
  for (const field of mosaic?.fields ?? []) {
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
    release: mosaic?.release ?? null,
    inputs,
    files: sources.filter((s) => s.kind === "study_file").map((s) => fileName(s.name)),
  };
}

/**
 * The one sentence an input's help text adds on a Mosaic version: its sources and the release, and how Mosaic rated
 * the values when it rated any low. Null when the input does not come from Mosaic.
 */
export function sourceSentence(sources: DataSources | null | undefined, input: SourcedInput): string | null {
  const words = sources?.release ? sources.inputs[input] : undefined;
  if (!sources?.release || !words) return null;
  const from = `Taken from ${joinList(words.names)} through Mosaic release ${sources.release}`;
  if (words.low === 0) return `${from}.`;
  if (words.low === words.rated)
    return `${from}, which rates the reliability of every one of these figures as low.`;
  return `${from}, which rates the reliability as low for ${formatCount(words.low)} of the ${formatCount(words.rated)} schools it rated.`;
}
