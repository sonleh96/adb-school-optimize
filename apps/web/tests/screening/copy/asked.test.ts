/**
 * "Questions people ask" in Help keeps to its limits and to the writing rules.
 *
 * Failure modes, each with the test that catches it:
 *  1. The section grows past four questions, or an answer past three sentences, until Help is a manual nobody reads.
 *  2. An answer uses a word the plain copy bans ("priority", "verdict" as a claim, "code"), so it says more than the
 *     method does.
 *  3. The section's component writes words of its own, outside the copy system and its guards.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { ASKED } from "@/lib/screening/copy/asked";

import { literalsIn, textProblems } from "./helpers";

describe("Questions people ask", () => {
  it("holds four questions at most, each answered in three sentences or fewer", () => {
    expect(ASKED.questions.length).toBeGreaterThan(0);
    expect(ASKED.questions.length).toBeLessThanOrEqual(4);
    for (const { id, answer } of ASKED.questions) {
      expect(answer.length, id).toBeGreaterThan(0);
      expect(answer.length, id).toBeLessThanOrEqual(3);
      // One entry is one sentence: none hides a second sentence inside it.
      for (const sentence of answer) expect(sentence.split(/(?<=[.?])\s+(?=[A-Z])/), id).toHaveLength(1);
    }
  });

  it("words every question, answer and way on by the plain writing rules", () => {
    expect(textProblems(ASKED.heading, { sentence: false })).toEqual([]);
    for (const { id, question, answer, go } of ASKED.questions) {
      expect(textProblems(question), id).toEqual([]);
      expect(question, id).toMatch(/\?$/);
      for (const sentence of answer) expect(textProblems(sentence), id).toEqual([]);
      if (go) expect(textProblems(go.label, { sentence: false }), id).toEqual([]);
    }
  });

  it("the section writes no word of its own", () => {
    const file = path.resolve(__dirname, "../../../components/screening/help/Questions.tsx");
    expect(literalsIn(readFileSync(file, "utf8"))).toEqual([]);
  });
});
