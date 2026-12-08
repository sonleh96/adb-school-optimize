/**
 * Where a reader's own schools would sit in the main method's list, worked out in the browser from what the API
 * already sends. Nothing here changes the study's list.
 *
 * The rules are the engine's (`screening/engine.py` and `ranking.py`): scores are compared exactly, equal scores go by
 * school name in code point order, a school with every part known has one rank among such schools, and a school with
 * an unknown part has the range of ranks it could take among them all.
 *
 * One thing is wider than the engine. The engine bounds only air quality, emissions and land cover, and holds back a
 * school whose reach (R) or district context (A) is unknown. A school outside the study has no reach figure, and its
 * district may not be in the study, so here those two are bounded the same way: nothing at the low end, the part's
 * full weight at the high end. No unknown part is ever filled in.
 */
import { cleanName, isBlank } from "@/lib/screening/copy/format";
import type { InputsResponse, ResultsResponse, RulesResponse } from "@/lib/screening/types";

import { type Details, type NeedPartValues, NEED_PARTS, needOf, needPartsOf } from "./needs";

/** The parts of the main method's score, in the order the engine adds them. */
const SCORE_PARTS = ["N", "A", "R", "Q", "E", "L"] as const;
type ScorePart = (typeof SCORE_PARTS)[number];
/** The parts a reader does not enter. */
export type ContextPart = Exclude<ScorePart, "N">;
export const CONTEXT_PARTS = ["A", "R", "Q", "E", "L"] as const satisfies readonly ContextPart[];
type Context = Readonly<Record<ContextPart, number | null>>;

/** When a school was last sent to the research team, and whether the reader has changed it since. */
export interface Sent {
  readonly at: string;
  readonly changed: boolean;
}

/** A reader's own school: a study school they completed, or one from outside the study. */
export type OwnSchool =
  | {
      readonly kind: "study";
      readonly id: string;
      readonly name: string;
      readonly details: Details;
      readonly sent?: Sent;
    }
  | {
      readonly kind: "new";
      readonly id: string;
      readonly name: string;
      readonly province: string;
      readonly district: string;
      readonly details: Details;
      readonly sent?: Sent;
    };

export interface QueueSchool {
  readonly id: string;
  /** As the source writes it, which is what the engine breaks ties by. */
  readonly sourceName: string;
  readonly name: string;
  readonly province: string | null;
  readonly district: string | null;
  readonly inputs: InputsResponse["schools"][number]["inputs"];
  readonly context: Context;
}

interface Entrant {
  readonly id: string;
  readonly sourceName: string;
  readonly need: number;
  readonly lower: number;
  readonly upper: number;
  /** Every part is known, so the school has one rank. */
  readonly exact: boolean;
}

/** A district of the study, and its context figure when every school of it has the same one. */
export interface District {
  readonly name: string;
  readonly context: number | null;
}

export interface Study {
  readonly version: string;
  readonly weights: Readonly<Record<ScorePart, number>>;
  readonly listed: readonly Entrant[];
  readonly queue: ReadonlyMap<string, QueueSchool>;
  /** Every study school's name as shown, by id. */
  readonly names: ReadonlyMap<string, string>;
  /** The study's provinces and their districts, both in alphabetical order. */
  readonly provinces: ReadonlyMap<string, readonly District[]>;
}

/** Text as two spellings of one name compare: spaces cleaned, case dropped. */
export const sameText = (a: string, b: string) => cleanName(a).toLowerCase() === cleanName(b).toLowerCase();

/**
 * The study as this page reads it, or null when the answers cannot be used together: they are of two data versions, or
 * the rule is not a plain weighted sum of the parts above.
 */
export function readStudy(
  rules: RulesResponse,
  results: ResultsResponse,
  inputs: InputsResponse
): Study | null {
  const rule = rules.rules.find((r) => r.rule_id === results.run.rule_id);
  if (!rule || inputs.input_version !== results.run.input_version) return null;
  if (rule.primary_sort_key || rule.maximum_components?.length) return null;
  const given = new Map(rule.weights.map((w) => [w.component, w.value]));
  if (given.size !== SCORE_PARTS.length || SCORE_PARTS.some((part) => !given.has(part))) return null;

  const stored = new Map(inputs.schools.map((s) => [s.school_key as string, s.inputs]));
  const listed: Entrant[] = [];
  const queue = new Map<string, QueueSchool>();
  const names = new Map<string, string>();
  const areas = new Map<string, Map<string, Set<number | null>>>();
  for (const row of results.rows) {
    const { school, components, scores } = row;
    const id = school.school_key as string;
    names.set(id, cleanName(school.source_school_name));
    const province = isBlank(school.province) ? null : cleanName(school.province!);
    const district = isBlank(school.district) ? null : cleanName(school.district!);
    if (province && district) {
      const districts = areas.get(province) ?? new Map<string, Set<number | null>>();
      districts.set(district, (districts.get(district) ?? new Set()).add(components.A));
      areas.set(province, districts);
    }
    if (row.cohort === "verification_queue") {
      const record = stored.get(id);
      if (!record) return null;
      const { A, R, Q, E, L } = components;
      queue.set(id, {
        id,
        sourceName: school.source_school_name,
        name: names.get(id)!,
        province,
        district,
        inputs: record,
        context: { A, R, Q, E, L },
      });
    } else {
      if (components.N === null || scores.lower === null || scores.upper === null) return null;
      listed.push({
        id,
        sourceName: school.source_school_name,
        need: components.N,
        lower: scores.lower,
        upper: scores.upper,
        exact: row.cohort === "complete",
      });
    }
  }
  const byName = (a: [string, unknown], b: [string, unknown]) => a[0].localeCompare(b[0]);
  return {
    version: results.run.input_version,
    weights: Object.fromEntries(given) as Record<ScorePart, number>,
    listed,
    queue,
    names,
    provinces: new Map(
      [...areas].sort(byName).map(([province, districts]) => [
        province,
        [...districts].sort(byName).map(([name, values]) => ({
          name,
          // The study gives every school of a district one figure. If it ever gives two, neither is the district's.
          context: values.size === 1 ? [...values][0] : null,
        })),
      ])
    ),
  };
}

/** The id of the study's school of this name, however either is spelled, or null when it has none. */
export const studySchoolNamed = (study: Study, name: string): string | null =>
  [...study.names].find(([, other]) => sameText(other, name))?.[0] ?? null;

/** The study's district of this name, however the reader wrote it, or null when the study has none. */
export function districtOf(study: Study, province: string, district: string): District | null {
  for (const [name, districts] of study.provinces)
    if (sameText(name, province)) return districts.find((d) => sameText(d.name, district)) ?? null;
  return null;
}

/* -------------------------------------------------------------- the ranks */

/** The engine's order of names: by Unicode code point, which a JavaScript string comparison is not. */
export function byCodePoint(a: string, b: string): number {
  const [x, y] = [[...a], [...b]];
  for (let i = 0; i < Math.min(x.length, y.length); i += 1)
    if (x[i] !== y[i]) return x[i].codePointAt(0)! - y[i].codePointAt(0)!;
  return x.length - y.length;
}

export interface Neighbour {
  readonly id: string;
  readonly rank: number;
}

export type Rank =
  | {
      readonly kind: "one";
      readonly rank: number;
      /** The schools it counts: those with one rank, this one among them. */
      readonly of: number;
      /** The schools with a range, which one rank does not count. */
      readonly ranges: number;
      readonly above: Neighbour | null;
      readonly below: Neighbour | null;
    }
  | {
      readonly kind: "range";
      readonly first: number;
      readonly last: number;
      /** Every school in order, with one rank or a range, this one among them. */
      readonly of: number;
    };

export interface Standing {
  readonly need: number;
  readonly parts: NeedPartValues;
  /** What each part of school need adds to the score, and the most school need can add. */
  readonly adds: NeedPartValues;
  readonly needWeight: number;
  readonly lower: number;
  readonly upper: number;
  /** The parts that are not known for this school, each bounded from nothing to its full weight. */
  readonly unknown: readonly ContextPart[];
  readonly rank: Rank;
  /** By school need alone: the first rank schools with this figure share, and how many other schools share it. */
  readonly byNeed: { readonly rank: number; readonly sharedWith: number; readonly of: number };
}

/**
 * Why one of the reader's schools no longer has a figure here: the study's data moved under it. Its list gained a school
 * the reader completed, its data lost that school, or it gained one by the name of a school the reader added.
 */
export type Moved = "listed" | "gone" | "joined";

/** One plus the schools certainly ahead, and one plus the schools possibly ahead (`rank_envelope`). */
export function envelope<T extends Pick<Entrant, "sourceName" | "lower" | "upper">>(
  me: T,
  pool: readonly T[]
): { first: number; last: number } {
  let first = 1;
  let last = 1;
  for (const other of pool) {
    if (other === me) continue;
    const name = byCodePoint(other.sourceName, me.sourceName);
    if (other.lower > me.upper || (other.lower === me.upper && name < 0)) first += 1;
    if (other.upper > me.lower || (other.upper === me.lower && name < 0)) last += 1;
  }
  return { first, last };
}

/**
 * Every one of the reader's schools in one list with the study's, so several of them count against each other as they
 * would in a real run.
 */
export function standingsOf(study: Study, own: readonly OwnSchool[]): ReadonlyMap<string, Standing | Moved> {
  const out = new Map<string, Standing | Moved>();
  const entered: { entrant: Entrant; parts: NeedPartValues; unknown: ContextPart[] }[] = [];
  for (const school of own) {
    const record = school.kind === "study" ? study.queue.get(school.id) : undefined;
    if (school.kind === "study" && !record) {
      out.set(school.id, study.names.has(school.id) ? "listed" : "gone");
      continue;
    }
    // The study's own record stands for it now; counting both would rank the school against itself.
    if (school.kind === "new" && studySchoolNamed(study, school.name)) {
      out.set(school.id, "joined");
      continue;
    }
    const context: Context = record?.context ?? {
      A:
        school.kind === "new" ? (districtOf(study, school.province, school.district)?.context ?? null) : null,
      R: null,
      Q: null,
      E: null,
      L: null,
    };
    const parts = needPartsOf(school.details);
    const need = needOf(parts);
    let lower = study.weights.N * need;
    let upper = lower;
    for (const part of CONTEXT_PARTS) {
      const value = context[part];
      lower += study.weights[part] * (value ?? 0);
      upper += study.weights[part] * (value ?? 1);
    }
    const unknown = CONTEXT_PARTS.filter((part) => context[part] === null);
    const sourceName = record?.sourceName ?? school.name;
    entered.push({
      entrant: { id: school.id, sourceName, need, lower, upper, exact: unknown.length === 0 },
      parts,
      unknown,
    });
  }

  const pool = [...study.listed, ...entered.map((e) => e.entrant)];
  const ordered = pool
    .filter((e) => e.exact)
    .sort((a, b) => b.lower - a.lower || byCodePoint(a.sourceName, b.sourceName));
  for (const { entrant, parts, unknown } of entered) {
    const at = ordered.indexOf(entrant);
    const next = (i: number): Neighbour | null => (ordered[i] ? { id: ordered[i].id, rank: i + 1 } : null);
    out.set(entrant.id, {
      need: entrant.need,
      parts,
      adds: Object.fromEntries(
        NEED_PARTS.map((part) => [part, (parts[part] * study.weights.N) / NEED_PARTS.length])
      ) as Record<(typeof NEED_PARTS)[number], number>,
      needWeight: study.weights.N,
      lower: entrant.lower,
      upper: entrant.upper,
      unknown,
      rank: entrant.exact
        ? {
            kind: "one",
            rank: at + 1,
            of: ordered.length,
            ranges: pool.length - ordered.length,
            above: next(at - 1),
            below: next(at + 1),
          }
        : { kind: "range", ...envelope(entrant, pool), of: pool.length },
      byNeed: {
        rank: 1 + pool.filter((e) => e.need > entrant.need).length,
        sharedWith: pool.filter((e) => e !== entrant && e.need === entrant.need).length,
        of: pool.length,
      },
    });
  }
  return out;
}
