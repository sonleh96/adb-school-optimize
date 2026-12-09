/**
 * The leave-one-part-out test on the method page: for each part of the score, how many of the first 20 schools stay in
 * the first 20 when the research team leaves that part out and ranks the schools again. The figures come from
 * `omissions.generated.ts`, which scripts/write_method_omissions.py writes from the experiment's results. They are
 * counts only, with no school's name, because the method page is public.
 *
 * The sentences around the chart are built here from those figures, so they cannot say something the chart does not.
 * `omissionWords` throws when the figures no longer support a sentence, which fails the build rather than the reader.
 */
// Relative imports, as the homepage's copy uses, so the browser tests can read the same words.
import { capitalise, SMALL } from "../screening/copy/format";

/** A part of school need, or one of the parts outside it. */
export type OmissionGroup = "need" | "context";

/** One part left out: how many of the first 20 stayed in the first 20 without it. */
export interface Omission {
  /** The research team's scenario, such as `omit_teacher_housing`. */
  readonly id: string;
  readonly group: OmissionGroup;
  readonly label: string;
  readonly kept: number;
  readonly of: 20;
}

export interface Omissions {
  /** The experiment and its version, as the research team names them. */
  readonly experiment: string;
  /** In the chart's order: the five parts of school need, then the others. */
  readonly rows: readonly Omission[];
  /** How many of the first 20 stay in the first 20 under every one of the school need rows. */
  readonly stayWhateverNeedPartIsLeftOut: number;
}

/** The parts outside school need that the note calls the smaller parts: all but district context. */
const SMALLER = new Set(["omit_reach", "omit_aqi", "omit_emissions", "omit_land", "omit_environment"]);

/** A number as the copy writes a count: one to nine in words, 10 and up in figures. */
const count = (n: number): string => (n >= 0 && n < SMALL.length ? SMALL[n] : String(n));

/** The row of one scenario, or an error that names it. */
function row(data: Omissions, id: string): Omission {
  const found = data.rows.find((r) => r.id === id);
  if (!found) throw new Error(`the leave-one-part-out figures have no ${id}`);
  return found;
}

/**
 * The words around the chart: the statement above it and the note under it. The note's claim that the parts of school
 * need move the list more than the smaller parts holds only while every need row keeps fewer schools than every smaller
 * part's row, so it throws when that stops being true.
 */
export function omissionWords(data: Omissions): { statement: string; note: string } {
  const stay = data.stayWhateverNeedPartIsLeftOut;
  const statement = `${capitalise(count(stay))} ${stay === 1 ? "school stays" : "schools stay"} in the top 20 whichever part of school need is left out.`;

  const housing = row(data, "omit_teacher_housing");
  const need = data.rows.filter((r) => r.group === "need");
  const smaller = data.rows.filter((r) => SMALLER.has(r.id));
  if (need.length === 0 || smaller.length !== SMALLER.size)
    throw new Error("the leave-one-part-out figures lack a part of school need or a smaller part");
  if (Math.max(...need.map((r) => r.kept)) >= Math.min(...smaller.map((r) => r.kept)))
    throw new Error("a smaller part now moves the list as much as a part of school need; rewrite the note");

  const changed = housing.of - housing.kept;
  const note =
    `Teacher housing adds little to most schools' scores, yet leaving it out changes ${changed} of the top ${housing.of}, ` +
    "because the few schools with a large shortfall get a big lift from it. " +
    "Leaving out any part of school need moves the list more than leaving out any of the smaller parts.";
  return { statement, note };
}
