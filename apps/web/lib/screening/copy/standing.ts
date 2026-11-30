/**
 * How a school's record for one part of school need compares with the other schools in the list, in one line with the
 * other schools as its subject, so the direction is said, never guessed: "5 in 10 schools in the list record more
 * facility types; 4 in 10 record the same." TEPI Explorer captions each input in this spirit ("Higher than 50% of block
 * groups"). The list is the schools the rule shown puts in order, those with one rank and those with a range. The school
 * itself and the schools not in the list yet are never counted.
 *
 * A part is compared on the figure its bar shows: the share of classrooms built of permanent materials and teacher
 * houses per teacher, each up to one as the engine counts them, or how many of the six facility types the school has.
 * So every school with at least one house per teacher, whose bar is empty, is one group. Power and water, and
 * remoteness, are recorded as types and categories, so they are compared as the method scores them, in whole points of
 * the research team's scale. A share of two whole counts needs no such care: two equal fractions divide to the same
 * number.
 *
 * Schools with exactly the same figure record neither more nor less. The line names the larger of two groups, the
 * schools that record more than this one and those that record less, then the schools that record the same when they
 * are at least 2 in 10 of the list. When the two groups are the same size, it names the schools whose bars are shorter.
 *
 * Every share is of the whole list, rounded down to whole tenths, so the line never claims more than the data holds:
 * 85 in 100 reads as 8 in 10. Below 20 other schools the line gives counts instead. A school outside the list, or one
 * whose own figure is not recorded, gets no line. Another school whose figure is not recorded is still one of the list:
 * it counts in the whole and in no group, so a share never reads larger than it is.
 */
import { REMOTENESS_CATEGORIES } from "./definitions";
import { capitalise, isBlank } from "./format";
import { FACILITIES } from "./inputs";
import type { CopyCondition, CopyRuleId, CopySchool, NeedKey } from "./model";
import { inputSentence, norm } from "./reasons";

/** Below this many other schools, a group is said as a count; from it, as a share of the list. */
const COUNT_BELOW = 20;
/** The schools level with this one are said when they are at least this many tenths of the list. */
const SAME_FROM = 2;

/** A verb phrase for a plural subject ("5 in 10 schools ... record") and for a singular one ("every other ... records"). */
interface Said {
  readonly many: string;
  readonly one: string;
}
const said = (many: string, one: string): Said => ({ many, one });

type Group = "more" | "less" | "same";

interface Part {
  /** The figure the record gives, or null when it is not recorded. */
  readonly figure: (school: CopySchool) => number | null;
  /** The group named first when the two are the same size: the schools whose bars are shorter than this one's. */
  readonly shorter: "more" | "less";
  /** What the schools that record more, or less, than this one record. */
  readonly more: Said;
  readonly less: Said;
  /** What the schools level with this one record, in a line of their own and after the first clause. */
  readonly same: (own: number) => { readonly alone: Said; readonly after: Said };
}

/**
 * A share of a whole up to one, as the engine counts it, or null when either is not recorded or the whole is not above
 * 0. All of a school's classrooms built of permanent materials is the most the share can say, as the sentence about
 * the school's own classrooms says "all" whenever the count reaches the total; one house per teacher is the most
 * teacher housing can say, and every school with at least one has an empty bar.
 */
function upToOne(part: number | null, whole: number | null): number | null {
  if (part == null || whole == null || whole <= 0) return null;
  return Math.min(part / whole, 1);
}

/**
 * A score on one of the research team's scales in whole points. Every score on them is a multiple of 0.05
 * (`packages/school_scoring/school_scoring/screening/components.py`), but the engine's power and water score is a
 * sum halved in floating point: a generator with piped water comes to 0.44999999999999996 and solar panels with a
 * tank to 0.45. In twentieths both are 9.
 */
const points = (score: number | null | undefined): number | null =>
  score == null ? null : Math.round(score * 20);

/** How many of the six facility types the record has at least one of; null when any count is blank. */
function facilityTypes(condition: CopyCondition): number | null {
  const counts = FACILITIES.map(([field]) => condition[field]);
  return counts.some((count) => count == null)
    ? null
    : counts.filter((count) => (count as number) > 0).length;
}

const PARTS: Readonly<Record<NeedKey, Part>> = {
  classrooms: {
    figure: (s) => upToOne(s.condition.classrooms_permanent, s.condition.classrooms_total),
    shorter: "more",
    more: said(
      "record a larger share of permanent classrooms",
      "records a larger share of permanent classrooms"
    ),
    less: said(
      "record a smaller share of permanent classrooms",
      "records a smaller share of permanent classrooms"
    ),
    same: () => ({
      alone: said(
        "record the same share of permanent classrooms",
        "records the same share of permanent classrooms"
      ),
      after: said("record the same share", "records the same share"),
    }),
  },
  housing: {
    figure: (s) => upToOne(s.condition.teacher_houses, s.condition.teachers),
    shorter: "more",
    more: said("record more teacher houses per teacher", "records more teacher houses per teacher"),
    less: said("record fewer teacher houses per teacher", "records fewer teacher houses per teacher"),
    // Schools level with one that has at least one house per teacher may record more than it, or fewer, so they are
    // said as a group, never as "the same".
    same: (own) => {
      if (own === 1) {
        const enough = said(
          "also record at least one house per teacher",
          "also records at least one house per teacher"
        );
        return { alone: enough, after: enough };
      }
      return {
        alone: said(
          "record the same number of teacher houses per teacher",
          "records the same number of teacher houses per teacher"
        ),
        after: said("record the same", "records the same"),
      };
    },
  },
  facilities: {
    figure: (s) => facilityTypes(s.condition),
    shorter: "more",
    more: said("record more facility types", "records more facility types"),
    less: said("record fewer facility types", "records fewer facility types"),
    same: () => ({
      alone: said("record the same number of facility types", "records the same number of facility types"),
      after: said("record the same", "records the same"),
    }),
  },
  // The research team's scale scores a generator, a river or water brought from home highest, so they add most.
  services: {
    figure: (s) => points(s.need_parts?.service_deficit),
    shorter: "less",
    more: said(
      "record power and water sources that add more to school need",
      "records power and water sources that add more to school need"
    ),
    less: said(
      "record power and water sources that add less to school need",
      "records power and water sources that add less to school need"
    ),
    same: () => ({
      alone: said(
        "record power and water sources that add the same to school need",
        "records power and water sources that add the same to school need"
      ),
      after: said("score the same", "scores the same"),
    }),
  },
  locality: {
    figure: (s) => points(s.need_parts?.locality_disadvantage),
    shorter: "less",
    more: said("are recorded as more remote", "is recorded as more remote"),
    less: said("are recorded as less remote", "is recorded as less remote"),
    same: () => ({
      alone: said(
        "are recorded in the same remoteness category",
        "is recorded in the same remoteness category"
      ),
      after: said("are in the same category", "is in the same category"),
    }),
  },
};

interface Who {
  readonly text: string;
  readonly one: boolean;
}

/**
 * A group of `count` of the `others` in the list, as the subject of a line: below `COUNT_BELOW` other schools the
 * count itself, and from there the share of the whole list, this school included, rounded down to whole tenths. The
 * share's three words are joined by no-break spaces, so a line never breaks inside "9 in 10".
 */
function group(count: number, others: number): Who {
  if (count === others)
    return others === 1
      ? { text: "the one other school in the list", one: true }
      : others === 2
        ? { text: "both other schools in the list", one: false }
        : { text: "every other school in the list", one: true };
  if (others < COUNT_BELOW)
    return { text: `${count} of the ${others} other schools in the list`, one: count === 1 };
  const tenths = Math.floor((10 * count) / (others + 1));
  return {
    text:
      tenths > 0
        ? `${tenths}\u00a0in\u00a010 schools in the list`
        : "fewer than 1\u00a0in\u00a010 schools in the list",
    one: false,
  };
}

/** The same, after the first clause of a line, where "of the list" is understood: "4 in 10", or below 20 "4". */
function then(count: number, others: number): Who {
  if (others < COUNT_BELOW) return { text: String(count), one: count === 1 };
  return { text: `${Math.floor((10 * count) / (others + 1))}\u00a0in\u00a010`, one: false };
}

const clause = (who: Who, what: Said): string => `${who.text} ${who.one ? what.one : what.many}`;

/** The school is one of the schools the rule puts in order: it has a rank or a range of ranks under it. */
export const inList = (school: CopySchool, ruleId: CopyRuleId): boolean => school.results?.[ruleId] != null;

/**
 * The figure the line compares for the part `key`, or null when the record gives none: the share of permanent
 * classrooms or of teacher houses per teacher, each up to one; how many of the six facility types the record has; and
 * power and water, and remoteness, in whole points of the research team's scale. The explore page's charts place each
 * school by it, so a chart and its line can never disagree.
 */
export const partFigure = (school: CopySchool, key: NeedKey): number | null => PARTS[key].figure(school);

/**
 * One line on how `school`'s record for the part `key` compares with the other schools `list` holds in order under
 * `ruleId`, or null when there is nothing to compare: the school is not in that list, its own figure is not recorded,
 * or no other school in the list has the figure recorded.
 */
export function partStanding(
  school: CopySchool,
  ruleId: CopyRuleId,
  key: NeedKey,
  list: readonly CopySchool[]
): string | null {
  const part = PARTS[key];
  const own = part.figure(school);
  if (own === null || !inList(school, ruleId)) return null;
  const groups: Record<Group, number> = { more: 0, less: 0, same: 0 };
  let others = 0;
  for (const other of list) {
    if (other.id === school.id || !inList(other, ruleId)) continue;
    others += 1;
    const figure = part.figure(other);
    if (figure === null) continue;
    if (figure > own) groups.more += 1;
    else if (figure < own) groups.less += 1;
    else groups.same += 1;
  }
  const same = part.same(own);
  const side = groups.more === groups.less ? part.shorter : groups.more > groups.less ? "more" : "less";
  // No school records more or less: the line is about the schools level with this one, when any has the figure.
  if (groups[side] === 0)
    return groups.same === 0 ? null : `${capitalise(clause(group(groups.same, others), same.alone))}.`;
  const first = capitalise(clause(group(groups[side], others), part[side]));
  const level =
    10 * groups.same >= SAME_FROM * (others + 1) ? `; ${clause(then(groups.same, others), same.after)}` : "";
  return `${first}${level}.`;
}

/**
 * The school's own record for the part `key`, said before the part's comparison line when the part is not one of the
 * card's reasons, so the line has a figure to start from. It is the reason sentence, except that remoteness leaves
 * out the six-step scale, which the part's help names.
 */
export function partOwnSentence(school: CopySchool, key: NeedKey): string {
  const category = isBlank(school.locality) ? null : norm(school.locality);
  if (key === "locality" && category !== null && REMOTENESS_CATEGORIES.includes(category))
    return `It is listed as ${category}.`;
  return inputSentence(school, key);
}
