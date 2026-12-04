/**
 * The words of the full map key's list of marks, "What the marks mean": what each mark says about a school, and how
 * many schools carry it. The marks keep the names the short key gives them (`LAYOUT.keyNumbers`, `keyDot`, `keyRange`,
 * `keyRing`), so the map, the list and the key name each mark the same way. First-time testers misread "a range of
 * ranks" and the records to verify, so each line says what the mark means for the school, not how it is drawn.
 */
import { formatCount, plural } from "./format";

export const KEY_MARKS = {
  heading: "What the marks mean",
  /** The heading while the find control holds a province or district: the counts under it are that place's. */
  headingIn: (where: string) => `What the marks mean in ${where}`,
  /** The heading while the find control holds a name. */
  headingMatching: "What the marks mean for the schools that match your search",
  numbered: "The first ten schools in the list.",
  dot: "A school after the first ten. Darker is earlier in the list.",
  range:
    "Its air-quality, nearby emissions or land-cover figure is missing. The school is listed where it would sit if that figure added nothing, and the range covers where it could sit.",
  ring: "A detail in its record is missing or needs checking. This says nothing about its need.",
  /** The total under the marks with nothing found by: every school the list header counts. */
  all: "All schools",
  /** The total while the find control holds a province or district, and nothing else. */
  inPlace: (where: string) => `Schools in ${where}`,
  /** The total while the find control holds a name, alone or with a place. */
  matching: "Schools that match your search",
  /** The total's figure while something is found by: the schools that match, out of every school. */
  ofAll: (n: number, all: number) => `${formatCount(n)} of ${formatCount(all)}`,
  /** Read after each count, for a screen reader: "10 schools". */
  countWord: (n: number) => plural(n, "school", "schools"),
  /** Under the total, when some of the schools counted have no coordinates: the list holds them, the map cannot. */
  unmapped: (n: number) =>
    n === 1
      ? "One of these schools has no location recorded, so it is in the list but not on the map."
      : `${formatCount(n)} of these schools have no location recorded, so they are in the list but not on the map.`,
} as const;
