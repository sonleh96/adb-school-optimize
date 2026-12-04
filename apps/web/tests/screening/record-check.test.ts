/**
 * The school card's two actions, as data (lib/screening/workspace/record-check.ts) and words
 * (lib/screening/copy/card-actions.ts). Failure modes, each with the test that catches it:
 *  1. The email leaves out the school, its ID, the data version, the day or the chosen reasons,
 *     or leaves no line for what the reader knows                       -> "fills in every line the research team reads"
 *  2. A school name with "&", "#", "?" or a line break cuts the subject or the body short in the mailto address
 *                                                                      -> "keeps a name with & and # whole"
 *  3. A record to verify starts with the wrong reasons ticked, or with one reason twice -> "ticks the reasons..."
 *  4. The address back to the school pins a data version or a rule, so it stops showing the latest data
 *                                                                      -> "opens the school and nothing else"
 *  5. The group says "first 10" of a school past the 10th, or names a band the map does not draw -> "names the group..."
 *  6. The email goes to an address other than the homepage's contact  -> "writes to the homepage's contact"
 *  7. A word breaks the writing rules (a banned word such as "code", a dash) -> "every string keeps the writing rules"
 */
import { describe, expect, it } from "vitest";

import { HOME } from "@/lib/home/copy";
import { CARD_ACTIONS, RECORD_CHECK_TO, RECORD_REASONS } from "@/lib/screening/copy/card-actions";
import { placeBands } from "@/lib/screening/workspace/bands";
import {
  type RecordCheck,
  groupOf,
  knownReasons,
  recordCheckHref,
  recordCheckMail,
  schoolAddress,
} from "@/lib/screening/workspace/record-check";

import { textProblems } from "./copy/helpers";

const CHECK: RecordCheck = {
  name: "Sample School 08",
  id: "PNG-SEC-0008",
  version: "synthetic-fixture-v1",
  day: "4 December 2026",
  shows: [],
  reasons: ["count"],
};

/** The subject and body a mail program reads from the address. */
function read(href: string) {
  const url = new URL(href);
  return { to: url.pathname, subject: url.searchParams.get("subject"), body: url.searchParams.get("body") };
}

describe("the record check email", () => {
  it("fills in every line the research team reads (1)", () => {
    const { subject, body } = recordCheckMail({
      ...CHECK,
      shows: ["Teacher count blank"],
      reasons: ["other", "count"],
    });
    expect(subject).toBe("Record check: Sample School 08 (PNG-SEC-0008)");
    expect(body.split("\r\n")).toEqual([
      "School: Sample School 08",
      "School ID: PNG-SEC-0008",
      "Data version: synthetic-fixture-v1",
      "Seen on: 4 December 2026",
      "What the record shows: Teacher count blank",
      // In the sheet's order, whatever order they were ticked in.
      "What looks wrong: A count, such as classrooms, teachers or houses; Something else",
      "What I know: ",
    ]);
    // A school in the list shows nothing missing.
    expect(recordCheckMail(CHECK).body).not.toMatch(/What the record shows/);
  });

  it("keeps a name with & and # whole (2)", () => {
    const name = "St Mary & Joseph #2? Upper\nCampus";
    const { to, subject, body } = read(recordCheckHref({ ...CHECK, name }));
    expect(to).toBe(RECORD_CHECK_TO);
    expect(subject).toBe(`Record check: ${name} (PNG-SEC-0008)`);
    expect(body).toBe(recordCheckMail({ ...CHECK, name }).body);
  });

  it("ticks the reasons a record to verify already shows, once each, in the sheet's order (3)", () => {
    expect(knownReasons(["teacher_housing_deficit"])).toEqual(["count"]);
    expect(
      knownReasons(["service_deficit", "permanent_classroom_deficit", "facility_presence_deficit"])
    ).toEqual(["count", "services"]);
    expect(knownReasons(["unresolved_reach", "urgency_unknown"])).toEqual(["map", "other"]);
    expect(knownReasons([])).toEqual([]);
  });

  it("writes to the homepage's contact (6)", () => {
    expect(RECORD_CHECK_TO).toBe(HOME.contact.people[0].email);
  });
});

describe("the printed page", () => {
  it("opens the school and nothing else (4)", () => {
    const address = new URL(schoolAddress("https://rise.example", "PNG-SEC-0008"));
    expect(address.pathname).toBe("/screening");
    expect([...address.searchParams.keys()]).toEqual(["school"]);
    expect(address.searchParams.get("school")).toBe("PNG-SEC-0008");
  });

  it("names the group as the map's bands cut the list (5)", () => {
    const bands = placeBands(90);
    expect(groupOf(1, bands)).toBe("Among the first 10");
    expect(groupOf(10, bands)).toBe("Among the first 10");
    expect(groupOf(11, bands)).toBe("From 11th to 20th in the list");
    expect(groupOf(61, bands)).toBe("From 61st to 90th in the list");
    // A short list's first band ends before 10.
    expect(groupOf(3, placeBands(7))).toBe("Among the first 7");
    expect(groupOf(1, [])).toBeNull();
  });
});

describe("the card actions' words", () => {
  it("every string keeps the writing rules (7)", () => {
    const W = CARD_ACTIONS;
    const labels = [W.print, W.report, W.group, W.recordOpen, W.steady, W.choose, W.cancel, W.openEmail];
    const sentences = [
      W.printedOn("4 December 2026", "the main method", "Combined factors, without urgency"),
      W.linkReport(RECORD_CHECK_TO),
      W.whatToWrite,
      W.sendsTo(RECORD_CHECK_TO),
      W.dataVersion("synthetic-fixture-v1"),
      W.sheetLead("Sample School 08"),
      W.sheetKnown,
      W.nothingSent,
    ];
    const lines = [
      W.schoolId("PNG-SEC-0008"),
      W.groupFirst(10),
      W.groupBetween("11th", "20th"),
      W.linkLead,
      W.subject("Sample School 08", "PNG-SEC-0008"),
      ...RECORD_REASONS.map((reason) => W.reasons[reason]),
      ...recordCheckMail({ ...CHECK, shows: ["Teacher count blank"], reasons: [...RECORD_REASONS] })
        .body.split("\r\n")
        .map((line) => line.trim()),
    ];
    const problems = [
      ...labels.flatMap((text) => textProblems(text, { sentence: false }).map((p) => `${text}: ${p}`)),
      ...sentences.flatMap((text) => textProblems(text).map((p) => `${text}: ${p}`)),
      ...lines.flatMap((text) =>
        textProblems(text, { sentence: false, schoolNames: ["Sample School 08"] }).map((p) => `${text}: ${p}`)
      ),
    ];
    expect(problems).toEqual([]);
    // The plan words this line as the mockup does, "place" and all, so the one rule it breaks is the bare "place".
    expect(textProblems(W.notJudgement)).toEqual(["position or place for a rank"]);
  });
});
