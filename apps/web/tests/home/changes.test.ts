/**
 * The "What changed" page's entries. A log that rots is worse than none, so the guards sit on the data.
 *
 * Failure modes, each with the test that catches it:
 *  1. A new entry goes at the bottom, or two dates are swapped, so the page is not newest first
 *                                                                          -> "the entries are newest first"
 *  2. A date is mistyped (2026-12-1, 2026-13-01, 2026-02-30), so the page shows a day that never was or the order
 *     check compares nonsense                                              -> "every date is a real day..."
 *  3. The date reader accepts a malformed date or writes a real one wrongly -> "a day is read and written..."
 *  4. A string breaks the workspace's writing rules: a banned word, a dash, a curly quote, a missing full stop
 *                                                                          -> "every string passes..."
 *  5. An entry names a school, or the location-data service the webapp no longer names, or a coverage count says
 *     more schools have an input than there are                            -> "no entry names a school..."
 */
import { describe, expect, it } from "vitest";

import { CHANGES, ENTRIES, isDay, longDate } from "@/lib/home/changes";
import { SOURCE_KIND } from "@/lib/screening/types";

import { Corpus } from "../screening/copy/helpers";

describe("the what changed page", () => {
  it("the entries are newest first", () => {
    expect(ENTRIES.length).toBeGreaterThan(1);
    for (let i = 1; i < ENTRIES.length; i += 1)
      expect(
        ENTRIES[i].date <= ENTRIES[i - 1].date,
        `${ENTRIES[i].title} after ${ENTRIES[i - 1].title}`
      ).toBe(true);
  });

  it("every date is a real day written as YYYY-MM-DD, none before the first release", () => {
    for (const entry of ENTRIES) expect(isDay(entry.date), `${entry.title}: ${entry.date}`).toBe(true);
    // The first entry the log holds is the release of the revised method; nothing older belongs on it.
    expect(ENTRIES.at(-1)!.date >= "2026-11-17").toBe(true);
  });

  it("a day is read and written as the page shows it", () => {
    for (const bad of [
      "2026-12-1",
      "2026-13-01",
      "2026-02-30",
      "2026-00-10",
      "1 December 2026",
      "2026-12-01T00:00",
    ])
      expect(isDay(bad), bad).toBe(false);
    expect(isDay("2028-02-29")).toBe(true);
    expect(longDate("2026-12-01")).toBe("1 December 2026");
    expect(longDate("2026-11-17")).toBe("17 November 2026");
    expect(() => longDate("2026-02-30")).toThrow();
  });

  it("every string passes the workspace's writing rules", () => {
    const corpus = new Corpus();
    const { entries, countOf, ...page } = CHANGES;
    corpus.add("meta.title", page.meta.title, { sentence: false });
    corpus.add("meta.description", page.meta.description);
    for (const key of ["lead", "note"] as const) corpus.add(key, page[key]);
    for (const key of [
      "title",
      "eyebrow",
      "listLabel",
      "moves",
      "same",
      "inputHeader",
      "countHeader",
    ] as const)
      corpus.add(key, page[key], { sentence: false });
    corpus.add("countOf", countOf(211, 212), { sentence: false });
    for (const entry of entries) {
      corpus.add(`${entry.date} title`, entry.title, { sentence: false });
      corpus.add(`${entry.date} text`, entry.text);
      if (!entry.coverage) continue;
      corpus.add(`${entry.date} coverage title`, entry.coverage.title, { sentence: false });
      corpus.add(`${entry.date} coverage note`, entry.coverage.note);
      for (const row of entry.coverage.rows)
        corpus.add(`${entry.date} input`, row.input, { sentence: false });
    }
    expect(corpus.problems).toEqual([]);
    expect(corpus.checked).toBeGreaterThan(20);
  });

  it("no entry names a school or the location-data service, and no count is above its total", () => {
    const all = JSON.stringify(CHANGES.entries);
    expect(all).not.toMatch(/PNG-SEC/i);
    // The service's name, spelled only in the API's contract string, and a release ID such as the PNG one of 2025.
    expect(all).not.toMatch(new RegExp(SOURCE_KIND.locationData.split("_")[0], "i"));
    expect(all).not.toMatch(/PNG-\d{4}\.\d/i);
    // A decimal pair would be a point on a map.
    expect(all).not.toMatch(/-?\d{1,3}\.\d{3,}/);
    for (const { coverage, date } of ENTRIES) {
      if (!coverage) continue;
      expect(coverage.rows.length, date).toBeGreaterThan(0);
      for (const row of coverage.rows) {
        expect(Number.isInteger(row.count), row.input).toBe(true);
        expect(row.count, row.input).toBeGreaterThanOrEqual(0);
        expect(row.count, row.input).toBeLessThanOrEqual(coverage.total);
      }
    }
  });
});
