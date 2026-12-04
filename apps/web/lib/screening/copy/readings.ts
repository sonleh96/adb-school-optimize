/**
 * The air-quality, nearby emissions and land-cover figures a school can lack and still be put in order, and the
 * names every sentence calls them by, so a school's own sentence and the guide never name a different figure.
 */
import { joinList } from "./format";
import type { CopyRaw, MissingEnv } from "./model";

// Which environment readings a school lacks, in reading order.
export type Reading = "aqi" | "emissions" | "land";
export const READINGS: readonly Reading[] = ["aqi", "emissions", "land"];
export const READING_NAMES: Record<Reading, string> = {
  aqi: "air-quality figure",
  emissions: "nearby emissions figure",
  land: "land-cover figure",
};
/** "an air-quality figure", "a land-cover figure". */
export const aReading = (k: Reading): string => `${k === "aqi" ? "an" : "a"} ${READING_NAMES[k]}`;
/** "air-quality", "nearby emissions": the name without "figure", for a list of several. */
export const readingStem = (k: Reading): string => READING_NAMES[k].replace(/ figure$/, "");

export function missingReadings(school: {
  readonly missing_env?: Partial<MissingEnv>;
  readonly raw?: Partial<CopyRaw>;
}): Reading[] {
  const m = school.missing_env || {};
  const raw = school.raw || {};
  const out: Reading[] = [];
  if (m.aqi || raw.Q_raw === null) out.push("aqi");
  if (m.emissions || raw.E_raw === null) out.push("emissions");
  if (m.land || raw.L_raw === null) out.push("land");
  return out;
}

/**
 * The short note for one school that shows a range, as the map's tooltip gives it: "No land-cover figure", or
 * "No air-quality or nearby emissions figure" for a school that lacks both.
 */
export function noFigureNote(school: Parameters<typeof missingReadings>[0]): string {
  const keys = missingReadings(school);
  if (keys.length === 0) return "A figure is missing";
  if (keys.length === 1) return `No ${READING_NAMES[keys[0]]}`;
  return `No ${joinList(keys.map(readingStem), "or")} figure`;
}

/** The count key for the schools that show a range and lack this figure. */
export const RANGE_LACKS: Record<Reading, "rangeAqi" | "rangeEmissions" | "rangeLand"> = {
  aqi: "rangeAqi",
  emissions: "rangeEmissions",
  land: "rangeLand",
};
