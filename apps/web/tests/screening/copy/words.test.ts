/**
 * The interface words added in round 6: the empty and failed states, Copy link, the guide rail's status lines and
 * the landmarks. Failure modes, each with the test that catches it:
 *  1. A state blames the user or uses a banned word ("failed", "error"): the text guards run over each.
 *  2. A count is typed instead of taken from the data: the strings that state a count are checked with two sizes.
 */
import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { SHEET } from "@/lib/screening/copy/sheet-words";
import * as copy from "@/lib/screening/copy";
import { LAYOUT, TERMS } from "@/lib/screening/copy";
import { GUIDE } from "@/lib/screening/copy/later";

import { textProblems } from "./helpers";

describe("an empty, stale or failed load", () => {
  it("is one sentence each, and only a failure that asking again can fix says to try again", () => {
    for (const t of [LAYOUT.emptyData, LAYOUT.staleRun, LAYOUT.loadFailed, LAYOUT.availableAfterLoad])
      expect(textProblems(t), t).toEqual([]);
    for (const t of [LAYOUT.emptyData, LAYOUT.staleRun, LAYOUT.loadFailed]) {
      expect(t.match(/[.?!]/g)).toHaveLength(1);
      expect(t).not.toMatch(/\b(fail|failed|error|invalid|unable|file|json|404|409|server|network)\b/i);
    }
    // Asking again cannot fill an empty store or remake stale results, so neither says it will.
    for (const t of [LAYOUT.emptyData, LAYOUT.staleRun]) expect(t, t).not.toMatch(/try again|retry/i);
    expect(LAYOUT.loadFailed).toMatch(/try again/);
  });
});

describe("copy link", () => {
  it("says it worked, or what to do instead", () => {
    for (const t of [LAYOUT.linkNotCopied, SHEET.copyNotDone]) expect(textProblems(t), t).toEqual([]);
  });
});

/**
 * The heading over the one list of every school. Ways it could go wrong: the records to verify are counted as the
 * total less the wrong number; one school reads "1 schools"; a list with no record to verify says "then 0 to verify";
 * a list with none in order says "0 in order".
 */
describe("the heading over the list of every school", () => {
  it("says how many schools there are and how many are in order", () => {
    expect(LAYOUT.listCount(30, 21)).toBe("30 schools: 21 in order, then 9 to verify");
    expect(LAYOUT.listCount(2, 1)).toBe("2 schools: 1 in order, then 1 to verify");
  });
  it("leaves out the part that holds no school", () => {
    expect(LAYOUT.listCount(25, 25)).toBe("25 schools, all in order");
    expect(LAYOUT.listCount(1, 1)).toBe("1 school, all in order");
    expect(LAYOUT.listCount(3, 0)).toBe("3 schools, none in order yet");
  });
});

describe("the guide rail's status lines", () => {
  it("count steps and sections, in the singular for one", () => {
    expect(GUIDE.stepCount(4)).toBe("4-step guide");
    expect(GUIDE.stepCount(1)).toBe("1-step guide");
    expect(GUIDE.howCount(6)).toBe("6 short sections on how the list is made");
    expect(GUIDE.howCount(1)).toBe("1 short section on how the list is made");
    expect(GUIDE.stepOf(2, 4)).toBe("Step 2 of 4");
    expect(GUIDE.seenCount(2, 5)).toBe("2 of 5 seen");
  });

  it("names the saved views a meeting starts with, and where to look for each", () => {
    const v = GUIDE.seedViews;
    expect([v.top.name, v.urgency.name, v.range.name, v.queue.name]).toEqual([
      "Top of the list under the main method",
      "With and without the urgency rating",
      "A school with a range of ranks",
      "Not in the list yet",
    ]);
    expect(v.queue.onScreen(LAYOUT.incompleteTab)).toBe(
      'The "Not in the list yet" part of the list, grouped by what to verify'
    );
    // A name a user may save is at most 60 characters, and the seeds fit.
    for (const n of Object.values(v).map((x) => x.name)) expect(n.length).toBeLessThanOrEqual(60);
  });

  it("fills a step title's place slot with a range or a single rank", () => {
    expect(GUIDE.rangeWords(5, 6)).toBe("anywhere from 5th to 6th");
    expect(GUIDE.rangeWords(5, 5)).toBe("5th");
  });
});

describe("the words that join values", () => {
  it("say a place, a range of values, a rank and a saved view in one way", () => {
    expect(LAYOUT.placeRange("3rd", "12th")).toBe("3rd to 12th");
    expect(LAYOUT.valueRange("0.487", "0.537")).toBe("0.487 to 0.537");
    expect(LAYOUT.underRule("Rank in the list", "the combined-factors rule with urgency (S)")).toBe(
      "Rank in the list under the combined-factors rule with urgency (S)"
    );
    expect(SHEET.savedToast(3)).toBe("Saved as view 3");
    expect(SHEET.removeView("J")).toBe("Remove the saved view J");
    expect(SHEET.tooltipMissing("power source blank")).toBe("Missing: power source blank");
  });
});

describe("the strings that state a count", () => {
  it("leave out the note that said a rule was only run on some schools, which the engine does not do", () => {
    expect(copy.buildStrings({ complete: 16 })).not.toHaveProperty("notComputedNote");
    expect(copy.STRINGS).not.toHaveProperty("notComputedNote");
  });

  it("number the first dots on the map only as far as there are schools", () => {
    expect(copy.buildTerms({ complete: 16 }).mark_dot.help).toBe(
      "Numbered dots are the first 10 under the chosen rule."
    );
    expect(copy.buildTerms({ complete: 6 }).mark_dot.help).toBe(
      "Numbered dots are the first 6 under the chosen rule."
    );
    expect(copy.buildTerms({ complete: 1 }).mark_dot.help).toBe(
      "The numbered dot is the first school under the chosen rule."
    );
    expect(copy.buildTerms({ complete: 0 }).mark_dot.help).toBe(
      "No dot is numbered, because no school has every input recorded."
    );
    expect(copy.TERMS.mark_dot.help).toBe("Numbered dots are the first 10 under the chosen rule.");
  });
});

describe("the order of the incomplete records", () => {
  it("is said for the grouping the list is in, and neither sentence claims the other's order", () => {
    for (const t of [copy.STRINGS.queueOrder, copy.STRINGS.queueOrderMissing])
      expect(textProblems(t), t).toEqual([]);
    expect(copy.STRINGS.queueOrder).not.toMatch(/largest|what to verify/);
    expect(copy.STRINGS.queueOrderMissing).toMatch(/what to verify/);
  });
});

describe("the workspace's words for the map, a stale list and an ended session", () => {
  it("come from the copy system, in sentences that pass the writing guards, and need no interim file", () => {
    for (const t of [SHEET.mapKeyboard, SHEET.basemapUnavailable, LAYOUT.refreshFailed, LAYOUT.sessionEnded])
      expect(textProblems(t), t).toEqual([]);
    expect(textProblems(LAYOUT.signIn, { sentence: false })).toEqual([]);
    expect(textProblems(LAYOUT.signOut, { sentence: false })).toEqual([]);
    expect(existsSync(path.resolve(__dirname, "../../../components/screening/copy.ts"))).toBe(false);
  });
});

describe("a saved view that names what the data no longer has", () => {
  const KEYS = ["rule", "compare", "school", "hover", "prov", "loc"];
  // Every non-empty set of the keys a view's stored state can name, in the screen's own order.
  const SETS = Array.from({ length: 2 ** KEYS.length - 1 }, (_, i) =>
    KEYS.filter((_k, j) => (i + 1) & (1 << j))
  );

  it("says one clean sentence for any set, in plain words with no key, id or rule letter", () => {
    for (const keys of SETS) {
      const text = SHEET.viewPartMissing(keys);
      expect(textProblems(text), keys.join()).toEqual([]);
      expect(text, keys.join()).toMatch(
        /^Part of this view could not be reopened: .+, so the screen shows .+ instead\.$/
      );
      expect(text, keys.join()).not.toMatch(/\b(prov|loc|hover|compare)\b|_|\b[A-Z]\d?\b/);
    }
  });

  it("names the school once whether it was selected or only pointed at, and agrees is with are", () => {
    expect(SHEET.viewPartMissing(["school", "hover"])).toBe(
      "Part of this view could not be reopened: the school is no longer in the data, so the screen shows no school selected instead."
    );
    expect(SHEET.viewPartMissing(["rule", "school"])).toContain(
      "the rule and the school are no longer in the data"
    );
  });

  it("refuses a key it has no words for rather than showing it", () => {
    expect(() => SHEET.viewPartMissing(["place"])).toThrow("No words for a saved view's place");
  });

  it("tells a person with a full list what to do", () => {
    expect(SHEET.viewsFull(50)).toBe(
      "The list holds 50 saved views, the most you can keep. Remove a view first to save another."
    );
    expect(textProblems(SHEET.viewsFull(50))).toEqual([]);
  });
});

describe("a saved view's stored range placement", () => {
  it("is said to still apply when it is not the default, in the same one sentence", () => {
    const text = SHEET.viewPartMissing(["rule", "school"], "upper");
    expect(text).toBe(
      "Part of this view could not be reopened: the rule and the school are no longer in the data, so the screen shows the paper's main rule and no school selected instead, and the order it saved for the schools that show a range still applies."
    );
    expect(textProblems(text)).toEqual([]);
    expect(text.match(/\./g)).toHaveLength(1);
  });

  it("says nothing of it for the default placement or none", () => {
    for (const placement of [undefined, null, "lower"])
      expect(SHEET.viewPartMissing(["school"], placement)).toBe(SHEET.viewPartMissing(["school"]));
    expect(SHEET.viewPartMissing(["school"])).not.toMatch(/still applies/);
  });
});

describe("the rows of a school card's numbers", () => {
  it("name a part by what it adds, so a part's own value and its contribution never share a label", () => {
    expect(LAYOUT.partAdds("Classrooms not of permanent materials")).toBe(
      "Of that, classrooms not of permanent materials"
    );
    expect(LAYOUT.partAdds("Remoteness")).not.toBe(TERMS.need_locality.label);
    expect(textProblems(LAYOUT.partAdds("Remoteness"), { sentence: false })).toEqual([]);
  });
});
