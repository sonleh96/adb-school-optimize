/**
 * The air-quality, nearby emissions and land-cover figures a school can lack and still be put in order, and the
 * names every sentence calls them by, so a school's own sentence and the guide never name a different figure.
 */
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

/** The count key for the schools that show a range and lack this figure. */
export const RANGE_LACKS: Record<Reading, "rangeAqi" | "rangeEmissions" | "rangeLand"> = {
  aqi: "rangeAqi",
  emissions: "rangeEmissions",
  land: "rangeLand",
};
