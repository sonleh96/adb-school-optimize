/**
 * The school card's two actions, as data: the group a school's rank falls in, the address that opens the school again,
 * and the email "Is this record wrong?" fills in. Nothing here is stored or sent; the reader's own email sends it.
 */
import { CARD_ACTIONS, RECORD_CHECK_TO, RECORD_REASONS, type RecordReason } from "../copy/card-actions";
import { ordinal } from "../copy/format";
import type { GateKey } from "../copy/model";
import { type Band, bandOf } from "./bands";

/** The group a rank falls in, as the map's place bands cut the list: "Among the first 10", "From 11th to 20th". */
export function groupOf(rank: number, bands: readonly Band[]): string | null {
  if (bands.length === 0) return null;
  const band = bands[bandOf(rank, bands)];
  return band.lo === 1
    ? CARD_ACTIONS.groupFirst(band.hi)
    : CARD_ACTIONS.groupBetween(ordinal(band.lo), ordinal(band.hi));
}

/**
 * The address that opens the school on the latest data: the screen and the school, and nothing else, so it never
 * pins a data version or a rule (the webapp always shows the latest data).
 */
export function schoolAddress(origin: string, id: string): string {
  return `${origin}/screening?${new URLSearchParams({ school: id })}`;
}

/** Which reason each check that holds a record back points to: what the reader would correct. */
const REASON_OF_GATE: Record<GateKey, RecordReason> = {
  permanent_classroom_deficit: "count",
  teacher_housing_deficit: "count",
  facility_presence_deficit: "count",
  negative_stock_value: "count",
  service_deficit: "services",
  // The district and the people nearby are read from where the school is.
  unresolved_area_context: "map",
  unresolved_reach: "map",
  locality_disadvantage: "other",
  urgency_unknown: "other",
};

/** The reasons a record to verify already shows, in the sheet's order. A school in the list shows none. */
export function knownReasons(gates: readonly GateKey[]): RecordReason[] {
  const known = new Set(gates.map((gate) => REASON_OF_GATE[gate]));
  return RECORD_REASONS.filter((reason) => known.has(reason));
}

export interface RecordCheck {
  readonly name: string;
  readonly id: string;
  /** The data version as the line beside the caveat on screen names it. */
  readonly version: string;
  /** The day, as the copy writes it. */
  readonly day: string;
  /** What the record already shows is missing or needs checking, for a record to verify; empty otherwise. */
  readonly shows: readonly string[];
  readonly reasons: readonly RecordReason[];
}

/** The email's subject and body, one labelled line each, and the last line left for the reader. */
export function recordCheckMail(check: RecordCheck): { subject: string; body: string } {
  const M = CARD_ACTIONS.mail;
  const chosen = RECORD_REASONS.filter((reason) => check.reasons.includes(reason));
  const lines = [
    M.school(check.name),
    M.id(check.id),
    M.version(check.version),
    M.seen(check.day),
    ...(check.shows.length ? [M.shows(check.shows.join("; "))] : []),
    M.wrong(chosen.map((reason) => CARD_ACTIONS.reasons[reason]).join("; ")),
    M.know,
  ];
  return { subject: CARD_ACTIONS.subject(check.name, check.id), body: lines.join("\r\n") };
}

/** The mailto address that opens the reader's email with the check filled in (RFC 6068). */
export function recordCheckHref(check: RecordCheck): string {
  const { subject, body } = recordCheckMail(check);
  return `mailto:${RECORD_CHECK_TO}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
