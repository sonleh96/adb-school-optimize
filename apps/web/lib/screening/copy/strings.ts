/** Fixed strings: the caveats, the scope lines and the notes that several screens repeat. */
import {
  AIR_DEFINITION,
  GROUPS_MEANING,
  SCHOOL_NEED_DEFINITION,
  SEPARATE_MEASURES,
  SOURCE_LINE,
} from "./definitions";
import { capitalise, formatCount, lowerFirst, plural } from "./format";
import {
  amongAllOrdered,
  completePhrase,
  everyInput,
  groupsSentence,
  known,
  queueGroups,
  rangeSubject,
  theirScore,
  theyWould,
  urgencyDefinition,
  type Reads,
} from "./counts";
import type { CountBag, PersistenceRule } from "./model";

/* ------------------------------------------------------ the persistence flag */

// The margin in percentage points to one decimal, or null when it is unknown or rounds to 0.
function marginPoints(se: number | undefined): number | null {
  if (se === undefined || !(se > 0)) return null;
  const v = Number((se * 100).toFixed(1));
  return v > 0 ? v : null;
}

/**
 * What the flag means under each rule the stochastic test ran for, in plain words for the card. Each rule has its own
 * experiment: the circulated one names urgency among the inputs and the main rule's names neither, so neither reads
 * as the other's result. The "a little, moderately or a lot" are the paper's three concentration settings, and "at
 * least 8 of every 10 runs" its 0.80 line. Why the main rule's test is a run of its own, not the circulated one with
 * urgency taken out, is in the term's help.
 */
const PERSISTENT_FLAG: Readonly<Record<PersistenceRule, string>> = Object.freeze({
  additive_no_u:
    "Often in the top 20 when the shares of its inputs change. The paper reran this rule many times with those shares changed at random, a little, moderately or a lot. At each size of change, this school stayed in the top 20 in at least 8 of every 10 runs.",
  additive_u:
    "Often in the top 20 when the shares of its inputs change. The circulated paper reran this rule, which uses urgency, many times with those shares changed at random, a little, moderately or a lot. At each size of change, this school stayed in the top 20 in at least 8 of every 10 runs. It is not a result for the rule without urgency, which has its own test.",
});

/**
 * The most a school just above the line can have stayed in the top 20, in percent of runs, rounded up to one decimal so
 * the stated ceiling is never below the true one (a margin of 1.131 points says 81.2, not 81.1). Null when the margin is
 * unknown or rounds to 0, as `marginPoints` decides.
 */
function nearLineCeiling(margin: number | undefined): number | null {
  if (marginPoints(margin) === null) return null;
  // toFixed(6) drops binary noise first, so a ceiling that is exact to one decimal is not pushed up a step.
  return Math.ceil(Number(((80 + margin! * 100) * 10).toFixed(6))) / 10;
}

/**
 * A flagged school whose lowest frequency is just above the line, in one sentence. The margin is how far above the
 * line the rule's test counts as just above, as a fraction: its standard error times the number of standard errors
 * its band spans, from the provenance block of the list of the rule the test was run for. Without it the sentence
 * states no number.
 */
export function persistentNearLine(margin?: number): string {
  const ceiling = nearLineCeiling(margin);
  return `It only just cleared 8 in 10${ceiling === null ? "" : `: at one size of change it stayed in the top 20 in no more than ${ceiling}% of runs`}, so another set of random runs could take it under 8 in 10.`;
}

/* --------------------------------------------------------- fixed strings */

/**
 * The lines that say what the groups of schools are, for one rule: its counts and the inputs it reads. A rule that
 * leaves out urgency or the air-quality, emissions and land-cover figures puts a school in order without them, so
 * its group is "a record for every input the rule uses", and the benchmark, which reads no air-quality figure, has no range
 * schools to mention. They are bound per rule (`scope(ruleId)`) so a screen cannot show the main rule's words
 * under another rule.
 */
export function buildScope(c: CountBag = {}, reads?: Reads) {
  const every = everyInput(reads);
  const readsReadings = reads?.readings ?? true;
  // No school shows a range when the rule reads no air-quality figure or when none lacks a reading.
  const noRange = !readsReadings || (known(c, "range") && c.range === 0);
  const noComplete = known(c, "complete") && c.complete === 0;
  let fullShort: string;
  // The line under the tabs says only how many schools are in the list; the groups behind it go behind Read more.
  let scopeShort: string;
  if (known(c, "ranked") && known(c, "complete") && known(c, "range")) {
    const inOrder = `${formatCount(c.ranked)} ${plural(c.ranked, "school", "schools")} can be put in order`;
    const complete = c.complete === c.ranked ? "all" : formatCount(c.complete);
    const ranges =
      c.range === c.ranked
        ? "all showing"
        : `${formatCount(c.range)} that ${plural(c.range, "shows", "show")}`;
    if (c.ranked === 0) fullShort = "No school can be put in order.";
    else if (noRange) fullShort = `${inOrder}, ${complete} with ${every}.`;
    else if (noComplete) fullShort = `${inOrder}, ${ranges} a range of ranks.`;
    else fullShort = `${inOrder}, ${complete} with ${every} and ${ranges} a range of ranks.`;
    scopeShort =
      c.ranked === 0
        ? fullShort
        : `${formatCount(c.ranked)} ${plural(c.ranked, "school is", "schools are")} in the list.`;
  } else {
    fullShort = readsReadings
      ? `Schools with ${every} have one rank; schools that show a range have possible ranks.`
      : `Schools with ${every} have one rank each.`;
    scopeShort = "The schools that can be put in order are in the list.";
  }
  const groups = groupsSentence(c, reads);
  const rangesAmong = noRange ? "" : ` Ranges count among ${amongAllOrdered(c)}.`;
  return Object.freeze({
    groups,
    scopeComplete: `${groups} ${GROUPS_MEANING}${noComplete ? "" : ` Single ranks count among ${known(c, "complete") ? `the ${formatCount(c.complete)}` : `the schools with ${every}`}.`}`,
    scopeRanked: `${groups} ${GROUPS_MEANING}${rangesAmong}`,
    // Short line for under the tabs; the detail goes in a disclosure or help card.
    scopeShort,
    scopeDetail: `${fullShort} ${GROUPS_MEANING} Single ranks count among ${completePhrase(c, reads)}${noRange ? "" : `, and ranges among ${amongAllOrdered(c)}`}.`,
    // The label for the scale of a range, with the number of schools the rule puts in order.
    amongAll: capitalise(amongAllOrdered(c)),
    filterNote: `Filtered view. Ranks in the list still count among ${completePhrase(c, reads)}${noRange ? "" : `, and ranges among ${amongAllOrdered(c)}`}, because filtering never changes the scale.`,
    // A rule that reads no air-quality, emissions or land-cover figure shows no range, so it has nothing to place.
    listOrder: !readsReadings
      ? "No school shows a range under this rule, because it does not use the air-quality, emissions or land-cover figures."
      : noRange
        ? "No school shows a range in this list."
        : `${rangeSubject(c)} listed where ${theyWould(c)} if ${theirScore(c)} missing figures added nothing to ${theirScore(c)} score. The research team uses this as its main order.`,
    listOrderUpper: noRange
      ? !readsReadings
        ? "The sensitivity check for schools that show a range does not apply under this rule, because no school shows one."
        : "The sensitivity check for schools that show a range has nothing to show here, because no school shows one."
      : `Sensitivity check: ${lowerFirst(rangeSubject(c))} listed where ${theyWould(c)} if ${theirScore(c)} missing figures added as much as they can to ${theirScore(c)} score.`,
  });
}

// The fixed strings for a set of counts; STRINGS is the count-free version.
export function buildStrings(c: CountBag = {}) {
  return Object.freeze({
    caveat:
      "This screen proposes schools for inspection. It does not establish school condition, site safety, intervention benefit or an optimal investment plan.",
    // Precise wording for analyst views and exports; plain views use caveatPlain.
    caveatAnalyst:
      "This screen proposes schools for inspection. It does not establish school condition, site safety, intervention benefit or an optimal investment plan.",
    caveatPlain:
      "This tool suggests which schools to look at first. It does not show a school's real condition or safety, whether repairs would help, or how to spend money.",
    // The same truth in one line, for the foot of a card on a narrow screen where the full words crowd the list.
    caveatShort:
      "A suggested order to look in, not a verdict on any school's condition or safety, repairs or funding.",
    groupsMeaning: GROUPS_MEANING,
    queueIntro:
      "These schools are not in the list yet because their records need verifying. Not being in the list yet does not mean their need is low.",
    // The records to verify in the paper's two groups, with the counts of the list on screen.
    queueGroups: queueGroups(c),
    queueOrder: "Listed by province, district and school name. This is not an order of priority.",
    // The order when the records to verify are grouped by what to verify, the largest group first.
    queueOrderMissing:
      "Grouped by what to verify, the largest group first. Within a group, listed by province, district and school name. This is not an order of priority.",
    notRecorded: "Not recorded",
    noReading: "No figure",
    notPlaced: "Cannot be put in order yet",
    cannotWorkOut: "Cannot be worked out",
    noResult: "No result",
    scoreNote: "Each input runs from 0 to 1; higher means more reason to look.",
    persistentFlag: PERSISTENT_FLAG,
    defaultRuleNote:
      "The screen opens on the paper's main rule, the combined-factors rule without urgency (S0). The circulated paper's rule with urgency, the combined-factors rule with urgency (S), is one click away as a sensitivity check.",
    source: SOURCE_LINE,
    schoolNeedDefinition: SCHOOL_NEED_DEFINITION,
    airQualityDefinition: AIR_DEFINITION,
    urgencyDefinition: urgencyDefinition(c),
    separateMeasures: SEPARATE_MEASURES,
    comparisonSource: "These figures come from the research team's recorded comparison of the rules.",
    persistentNearLine: persistentNearLine(),
  });
}
export const STRINGS = buildStrings();
