/** The three ideas a first-time reader must learn, each with a title, a 25-word short form and a 60-word long form. */
import { capitalise, formatCount, joinList } from "./format";
import { countWord, known, lackedFigures, rangeFigures, type RangeFigures } from "./counts";
import type { CountBag } from "./model";
import { READINGS, type Reading, aReading, readingStem } from "./readings";

/* -------------------------------------------- the figures the ranges lack */

// Words a list of several figures adds so the phrase always takes nine words, and the 25 and 60 word lengths hold.
// "Nearby emissions" is two words, so a list with it takes a word less of the tail.
const tailFor = (keys: readonly Reading[]): string => {
  if (keys.length === 3) return " the rule reads";
  return keys.includes("emissions") ? ", which the rule reads" : ", two inputs the rule reads";
};

/**
 * The figures missing, as the nine words after "lack": "a land-cover figure, the water and flooded vegetation
 * nearby", or "air-quality or land-cover figures, two inputs the rule reads". Several figures are joined with "and"
 * when every school that shows a range lacks them all, and with "or" otherwise. Without counts it lists all three.
 */
function lacksPhrase(c: CountBag, f: RangeFigures, its: "its" | "their"): string {
  if (f && f.keys.length === 1) {
    const k = f.keys[0];
    if (k === "aqi") return `${aReading(k)}, an air-pollution index for ${its} location`;
    if (k === "emissions") return `${aReading(k)}, greenhouse gases from fixed sources`;
    return `${aReading(k)}, the water and flooded vegetation nearby`;
  }
  if (f) return `${lackedFigures(c)}${tailFor(f.keys)}`;
  // Without the figures, one school is said in the singular: it may lack only one of them.
  if (its === "its") return `an ${joinList(READINGS.map(readingStem), "or")} figure it needs`;
  return `${joinList(READINGS.map(readingStem), "or")} figures${tailFor(READINGS)}`;
}

/** "a land-cover figure is missing", "air-quality or land-cover figures are missing", or "a figure is missing". */
function missingTitle(c: CountBag, f: RangeFigures): string {
  if (!f) return "a figure is missing";
  return `${lackedFigures(c)} ${f.keys.length === 1 ? "is" : "are"} missing`;
}

/* ------------------------------------------------------------ the 3 ideas */

// The three ideas for a set of counts; IDEAS is the count-free version.
// Each count fills the slot of one word, so the 25 and 60 word lengths hold either way.
export function buildIdeas(c: CountBag = {}) {
  const rangeLead = known(c, "range") && c.range > 1 ? capitalise(countWord(c.range)) : "Some";
  const queueLead = known(c, "queue") && c.queue > 1 ? formatCount(c.queue) : "Some";
  const queueOfAll =
    known(c, "queue") && known(c, "all") && c.queue > 1
      ? `${formatCount(c.queue)} of the ${formatCount(c.all)}`
      : "Some of the recorded";
  const ordered = known(c, "ranked") && c.ranked > 1 ? `the ${formatCount(c.ranked)}` : "all the";
  // One school reads in the singular, so the sentence never says "Some schools" of a single school.
  const oneRange = known(c, "range") && c.range === 1;
  const oneQueued = known(c, "queue") && c.queue === 1;
  const ofAll = known(c, "all") ? `the ${formatCount(c.all)}` : "the recorded";
  // None is said as none: the idea stays, and says what would happen, not that some school is in it.
  const noRange = known(c, "range") && c.range === 0;
  const noQueue = known(c, "queue") && c.queue === 0;
  // The figures the range schools lack, named the way each school's own sentence names them (`missingReadingsClause`).
  const figures = rangeFigures(c);
  // One figure, or one school whose figures the counts do not give, is said in the singular.
  const one = figures ? figures.keys.length === 1 : oneRange;
  const them = one ? "it" : "them";
  const figure = one ? "figure" : "figures";
  return Object.freeze({
    notVerdict: {
      title: "A rank in the list is a suggestion, not a verdict",
      short:
        "A rank in the list suggests which schools to look at first under this method. It is not a verdict on condition, safety or funding.",
      long: "The list puts schools in the order a method suggests for a closer look. A high rank means what is known about the school points to visiting it sooner. It does not show that the school's buildings are in bad shape, and a low rank does not mean it is fine. Only an inspection visit can establish the real facts.",
    },
    ranges: noRange
      ? {
          title: "No school shows a range here, because every school has its figures",
          short:
            "No school lacks any of its air-quality, nearby emissions or land-cover figures. One that did would show the highest and lowest ranks it could take.",
          long: "No school lacks any of its air-quality, nearby emissions or land-cover figures, so no school shows a range here. A school that did would not have its missing figure guessed. The tool would work out the highest and lowest ranks it could take among all the schools that can be put in order, listing it where that figure added nothing.",
        }
      : oneRange
        ? {
            title: `One school shows a range because ${missingTitle(c, figures)}`,
            short: `One school lacks ${lacksPhrase(c, figures, "its")}. It shows the highest and lowest ranks it could take in the list.`,
            long: `One school lacks ${lacksPhrase(c, figures, "its")}, and the tool does not guess ${them}. It works out the highest and lowest ranks that school could take among ${ordered} schools that can be put in order. The list shows it where it would sit if the missing ${figure} added nothing at all to its score.`,
          }
        : {
            title: `${rangeLead} schools show a range because ${missingTitle(c, figures)}`,
            short: `${rangeLead} schools lack ${lacksPhrase(c, figures, "their")}. They show the highest and lowest ranks they could take in the list.`,
            long: `${rangeLead} schools lack ${lacksPhrase(c, figures, "their")}, and the tool does not guess ${them}. It works out the highest and lowest ranks each one could take among ${ordered} schools that can be put in order. The list shows them where they would sit if the missing ${figure} added nothing at all to their score.`,
          },
    // A record waits to be verified when a detail is missing or a value needs checking, such as 0 classrooms; the
    // paper does not call every one of them incomplete, so neither does the idea.
    queue: noQueue
      ? {
          title: "No school is left out of the list because its record needs verifying",
          short:
            "No school is left out of the list because its record needs verifying. One would show what to verify. That says nothing about its need.",
          long: "No school has a record to verify, like a blank power source or 0 classrooms. School need is built from five parts of each school's information, so such a school could not be put in order until someone checked it. Its entry would show what to verify. Not being in the list yet would not mean its need is low.",
        }
      : oneQueued
        ? {
            title: "One school is not in the list yet because its record needs verifying",
            short:
              "One school is not in the list yet because its record needs verifying first. Its entry shows what to verify. That says nothing about need.",
            long: `One of ${ofAll} schools has a record to verify, like a blank power source or 0 classrooms. School need is built from five parts of each school's information, so this school cannot be put in order until someone checks it. Its entry shows what to verify. Not being in the list yet does not mean its need is low.`,
          }
        : {
            title: "Some schools are not in the list yet because their records need verifying",
            short: `${queueLead} schools are not in the list yet because their records need verifying first. Each one shows what to verify. That says nothing about need.`,
            long: `${queueOfAll} schools have records to verify, like a blank power source or 0 classrooms. School need is built from five parts of each school's information, so these schools cannot be put in order until someone checks them. Each school's entry shows what to verify. Not being in the list yet does not mean their need is low.`,
          },
  });
}
export const IDEAS = buildIdeas();
