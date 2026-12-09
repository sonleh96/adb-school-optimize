/**
 * The words of the public "What changed" page, and its entries. Each entry is a change to the data, the method or the
 * screens that a reader would notice, with its date and whether it can change a school's rank. Adding the next one is
 * one more object at the top of `ENTRIES`; tests/home/changes.test.ts fails when the entries are not newest first or
 * a date is not a real day written as YYYY-MM-DD.
 *
 * The page is public, so it holds no school's data: no name, no ID, no figure of any one school. The coverage counts
 * are totals over every school. Where each entry and count comes from:
 *  - 17 November 2026, the revised method: the production release of that day (release record of 17 November, the
 *    API at ab3c4240 serving `additive_no_u`, the revised paper's main rule, as its default).
 *  - 1 December 2026, sign-in: the release record of 1 December, "Sign-in switch-over"; PR #72.
 *  - 1 December 2026, six inputs from 2025 sources: the same record, "M6 step 2", the default moved at 10:09Z.
 *  - 1 December 2026, research files: the same record, "API deploy for #78", live at 11:10Z.
 *  - 1 December 2026, one list: PR #80, merged into main (which Vercel serves) at 12:46Z.
 *  - 8 December 2026, open to everyone: the owner's decision of that day; `AUTH_REQUIRED` off on the API and the web
 *    (docs/release-runbook.md, "Turn sign-in off").
 *  - 8 December 2026, add or complete a school: the panel on the map screen, which works in the browser and changes no
 *    stored result (components/screening/fill, lib/your-schools). What a reader sends goes to a table of its own
 *    (infra/sql/012_school_submissions.sql).
 *  - 9 December 2026, each part left out in turn: the research team's EXP-23 v0.3.0, which the method page's chart
 *    reads through lib/home/omissions.generated.ts (scripts/write_method_omissions.py).
 *  - 9 December 2026, sign-in again and no borders: ADB's request of that day; `AUTH_REQUIRED` on for the API and the
 *    web (docs/release-runbook.md, "Turn sign-in on"), and no border on any map (components/screening/MapCanvas.tsx's
 *    `calmBasemap`; the explore page's province map and the homepage's drawing of the provinces removed).
 *  - 4 December 2026, the reload: the release record of 4 December. The 2025 data was loaded again as
 *    `paper-2026-12-04` at 01:34Z, from the same body (same input SHA-256 3cbab4db…), with the top-20 test results of
 *    EXP-21 and EXP-22 v0.2.0, and made the default; its 1,484 results equal the 1 December version's row for row.
 *  - 4 December 2026, research files: PR #89 (commit 7f6003550), which took the release back out of the method record,
 *    live on the API at 04:03Z.
 *  - The coverage counts: the API's own loader (`parse_dataset`) run over the dataset body production loaded on
 *    1 December and again on 4 December (SHA-256 be054cd9…c16f), counting the schools whose value is not missing.
 *    A figure of 0 where the source found nothing nearby counts as a figure, as the engine scores it. Each count is
 *    the sum of the "measured" and "none found" counts in the `statuses` that the API's `/input-versions` reports for
 *    `paper-2026-12-04`. The 124 and 88 are the split of the main
 *    method on the 1 December version, from that record's signed-in check, and hold for `paper-2026-12-04`, whose
 *    results are the same row for row.
 */
// Relative imports, as the homepage's copy uses, so the browser tests can read the same words.
import { TERMS } from "../screening/copy/terms";
import { LAYOUT } from "../screening/copy/words";

/** How many schools have one input in a data release. */
export interface Coverage {
  readonly input: string;
  readonly count: number;
}

export interface ChangeEntry {
  /** The day the change reached readers, as YYYY-MM-DD. */
  readonly date: string;
  /** True when the change can move a school's rank, so a list printed before it may differ from the screen. */
  readonly moves: boolean;
  readonly title: string;
  readonly text: string;
  /** For a data release: how many of the schools have each input, and the sentence that says what that gives. */
  readonly coverage?: {
    readonly title: string;
    readonly total: number;
    readonly rows: readonly Coverage[];
    readonly note: string;
  };
}

const SCHOOLS_2026_12 = 212;

/** Newest first. A new entry goes at the top. */
export const ENTRIES: readonly ChangeEntry[] = Object.freeze([
  {
    date: "2026-12-09",
    moves: false,
    title: "Each part left out in turn",
    text: "The method page now shows how many of the top 20 schools stay in the top 20 when each part of the score is left out in turn, including the four parts of school need not tested before. No score or rank changed.",
  },
  {
    date: "2026-12-09",
    moves: false,
    title: "Sign in to see any page",
    text: "Every page of the site, the homepage, the method, this page and the technical guide included, now opens only for people who sign in with a work email that has access. The site is an internal tool of the Asian Development Bank. No score or rank changed.",
  },
  {
    date: "2026-12-09",
    moves: false,
    title: "Sign in to see the list again",
    text: "The list, the charts of every school and the data behind them are again open only to people who sign in with a work email that has access. From 8 to 9 December anyone could open them. The homepage and the public pages stay open to anyone. No score or rank changed.",
  },
  {
    date: "2026-12-09",
    moves: false,
    title: "No borders on the maps",
    text: "The maps no longer draw national or provincial borders. The charts page no longer has its map of the provinces; the chart of schools by province above it still gives each province's count in the top 20. No score or rank changed.",
  },
  {
    date: "2026-12-08",
    moves: false,
    title: "Add or complete a school",
    text: "On the map screen you can now fill in the details a school's record is missing, or add a school from outside the study, and see the rank it would have. What you enter stays in your browser unless you send it to the research team, who store it to check it. The study's list does not change.",
  },
  {
    date: "2026-12-08",
    moves: false,
    title: "Open to everyone, until 9 December",
    text: "From this day to 9 December, anyone could open the list, the charts and the data behind them, with no sign-in. From 1 to 8 December they needed a work email that had access. No score or rank changed.",
  },
  {
    date: "2026-12-04",
    moves: false,
    title: "Research files name the data version only",
    text: "The research file names its data by the data version, the same one the screen shows. From 1 to 4 December it also named the release of the 2025 sources. The figures in the file are the same.",
  },
  {
    date: "2026-12-04",
    moves: false,
    title: "Same data, and the top 20 flag shows again",
    text: `The flag "${TERMS.persistent_flag.label}" shows again on the schools it fits. The 1 December data had no results from that test, so the flag did not show from 1 to 4 December. It comes from a test in the research paper, now run on the 2025 data. Every score and rank is the same as on 1 December.`,
    coverage: {
      title: `How many of the ${SCHOOLS_2026_12} schools have each of the six 2025 inputs`,
      total: SCHOOLS_2026_12,
      rows: [
        { input: TERMS.reach.label, count: 212 },
        { input: TERMS.air_quality.label, count: 212 },
        { input: TERMS.emissions.label, count: 212 },
        { input: TERMS.land_cover.label, count: 211 },
        { input: TERMS.area_activity.label, count: 212 },
        { input: TERMS.area_conflict.label, count: 212 },
      ],
      note: "Under the main method, 124 of the 212 schools are in order. The other 88 are records to verify, because a detail used to work out school need is missing or a recorded value needs checking.",
    },
  },
  {
    date: "2026-12-01",
    moves: false,
    title: "Every school in one list",
    text: "The schools in order and the records to verify now share one list, with the records to verify below. Before, they sat on two separate tabs. No score or rank changed.",
  },
  {
    date: "2026-12-01",
    moves: false,
    title: "Research files name the data release",
    text: "The research file now records which release of the 2025 sources its figures came from, so a reader can match a file to its data.",
  },
  {
    date: "2026-12-01",
    moves: true,
    title: "New data for six inputs",
    text: `Six inputs now come from 2025 sources: ${TERMS.reach.label.toLowerCase()}, ${TERMS.air_quality.label.toLowerCase()}, ${TERMS.emissions.label.toLowerCase()}, land cover, ${TERMS.area_activity.label.toLowerCase()} and ${TERMS.area_conflict.label.toLowerCase()}. The other inputs still come from the study's own files. Ranks can differ from a list made before this date. The method page names each source.`,
  },
  {
    date: "2026-12-01",
    moves: false,
    title: "Sign-in for the list, until 8 December",
    text: "From this day to 8 December, the list, the charts of every school and the data behind them opened only to people who signed in with a work email that had access. The homepage and the public pages stayed open to anyone.",
  },
  {
    date: "2026-11-17",
    moves: true,
    title: "The revised method",
    text: "The list now follows the main method of the revised research paper. Lists made before this date came from an earlier model and cannot be compared rank by rank.",
  },
]);

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** True for a real calendar day written as YYYY-MM-DD, such as 2026-12-01; false for 2026-02-30 or 2026-12-1. */
export function isDay(date: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** A day as the page writes it: 2026-12-01 reads "1 December 2026". */
export function longDate(date: string): string {
  if (!isDay(date)) throw new Error(`not a day: ${date}`);
  const [year, month, day] = date.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

export const CHANGES = Object.freeze({
  meta: {
    title: "What changed",
    description: `Changes to the data, the method and the screens of ${LAYOUT.productName}, newest first.`,
  },
  eyebrow: LAYOUT.productName,
  title: "What changed",
  lead: "Changes to the data, the method and the screens that a reader would notice, newest first.",
  note: 'Each entry says whether it moves the list. An entry marked "Moves the list" can change a school\'s rank, so a list printed before that date may differ from the one on screen.',
  listLabel: "Changes, newest first",
  moves: "Moves the list",
  same: "Same list",
  inputHeader: "Input",
  countHeader: "Schools with a figure",
  countOf: (count: number, total: number) => `${count} of ${total}`,
  entries: ENTRIES,
});
