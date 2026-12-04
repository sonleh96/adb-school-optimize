/**
 * The full map key's words (lib/screening/copy/key.ts). Failure modes, each with the test that catches it:
 *  1. A line breaks the writing rules: a banned word, a dash, a double space, "place" for a rank
 *                                     -> "every line keeps the writing rules"
 *  2. A count disagrees with its noun ("1 schools") -> "agrees each count with its noun"
 *  3. The key writes a word of its own, outside the copy and its guards -> "the key writes no word of its own"
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { KEY_MARKS } from "@/lib/screening/copy/key";

import { literalsIn, textProblems } from "./helpers";

describe("the map key's marks", () => {
  it("every line keeps the writing rules", () => {
    for (const line of [KEY_MARKS.numbered, KEY_MARKS.dot, KEY_MARKS.range, KEY_MARKS.ring])
      expect(textProblems(line), line).toEqual([]);
    for (const label of [
      KEY_MARKS.heading,
      KEY_MARKS.all,
      KEY_MARKS.matching,
      KEY_MARKS.inPlace("East Province"),
      KEY_MARKS.ofAll(5, 25),
    ])
      expect(textProblems(label, { sentence: false }), label).toEqual([]);
  });

  it("agrees each count with its noun", () => {
    expect(KEY_MARKS.countWord(0)).toBe("schools");
    expect(KEY_MARKS.countWord(1)).toBe("school");
    expect(KEY_MARKS.countWord(2)).toBe("schools");
    expect(KEY_MARKS.ofAll(1284, 1300)).toBe("1,284 of 1,300");
  });

  it("the key writes no word of its own", () => {
    const file = path.resolve(__dirname, "../../../components/screening/Legend.tsx");
    expect(literalsIn(readFileSync(file, "utf8"))).toEqual([]);
  });
});
