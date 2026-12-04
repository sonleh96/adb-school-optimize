/**
 * The words of the school card's two actions: "Print this school", which prints one A4 page for the school, and
 * "Is this record wrong?", which opens the reader's own email with the school's details filled in.
 *
 * Nothing in the entry `./index` imports this file; the card imports it directly.
 */
import { CARD_ACTION_LABELS } from "./card-action-labels";
import { formatCount } from "./format";

/** What a reader can say looks wrong in a school's record, in the order the sheet lists them. */
export type RecordReason = "count" | "map" | "services" | "closed" | "other";
export const RECORD_REASONS: readonly RecordReason[] = ["count", "map", "services", "closed", "other"];

/**
 * Where "Is this record wrong?" writes to: the first contact on the homepage (`lib/home/copy.ts`, `contact.people`).
 * A test keeps the two the same.
 */
export const RECORD_CHECK_TO = "shle.consultant@adb.org";

export const CARD_ACTIONS = Object.freeze({
  ...CARD_ACTION_LABELS,

  // The printed page.
  schoolId: (id: string) => `School ID ${id}`,
  group: "Group in the list",
  /** The place band the school's rank falls in (`workspace/bands.ts`), as the map key cuts the list. */
  groupFirst: (hi: number) => `Among the first ${formatCount(hi)}`,
  groupBetween: (lo: string, hi: string) => `From ${lo} to ${hi} in the list`,
  /** The data version, when the screen's line beside the caveat cannot name the day it was loaded. */
  dataVersion: (version: string) => `Data version ${version}.`,
  printedOn: (day: string, name: string, label: string) => `Printed on ${day}, under ${name} (${label}).`,
  recordOpen: "What the record leaves open",
  steady: "How steady its rank is",
  notJudgement: "A low rank is not a judgement on the school.",
  linkLead: "Open this school with the latest data:",
  linkReport: (to: string) => `If its record looks wrong, write to the research team at ${to}.`,

  // The sheet.
  sheetLead: (name: string) =>
    `Tell the research team what you know about ${name}. Your email opens with the details filled in.`,
  sheetKnown: "The choices its record already shows are ticked.",
  choose: "What looks wrong",
  reasons: Object.freeze({
    count: "A count, such as classrooms, teachers or houses",
    map: "Where it is on the map",
    services: "Power or water",
    closed: "The school has closed or moved",
    other: "Something else",
  } satisfies Record<RecordReason, string>),
  whatToWrite: "In the email, write what you know, such as the right number of teachers.",
  sendsTo: (to: string) => `It goes to ${to}. If your email does not open, write to that address yourself.`,
  nothingSent: "The app sends nothing and keeps nothing. You read the email and send it yourself.",
  cancel: "Cancel",
  openEmail: "Open my email",

  // The email. Its lines are labelled so the research team can read many of them the same way.
  subject: (name: string, id: string) => `Record check: ${name} (${id})`,
  mail: Object.freeze({
    school: (name: string) => `School: ${name}`,
    id: (id: string) => `School ID: ${id}`,
    version: (version: string) => `Data version: ${version}`,
    seen: (day: string) => `Seen on: ${day}`,
    shows: (labels: string) => `What the record shows: ${labels}`,
    wrong: (reasons: string) => `What looks wrong: ${reasons}`,
    know: "What I know: ",
  }),
});
