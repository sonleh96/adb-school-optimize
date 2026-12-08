/**
 * The form that completes or adds a school, as data: what each box holds when it opens, and what is wrong with it when the reader
 * asks for a rank. Every box is text until then, so nothing a reader types is changed under them.
 */
import { cleanName } from "@/lib/screening/copy/format";

import { LIMITS, charactersIn, holdsRefused, showsNothing } from "./limits";
import {
  ABOVE_ZERO,
  CHOICES,
  CHOICE_FIELDS,
  COUNT_FIELDS,
  type CountField,
  DETAIL_FIELDS,
  type DetailField,
  type Details,
  type Recorded,
  recordedDetail,
} from "./needs";
import { type OwnSchool, type QueueSchool, type Study, sameText, studySchoolNamed } from "./ranks";

/** The boxes that say which school a new one is. A study school's are fixed by its record. */
export const IDENTITY_FIELDS = ["name", "province", "district"] as const;
export type IdentityField = (typeof IDENTITY_FIELDS)[number];
export type FormField = IdentityField | DetailField;
/** Every box, in the form's order. */
export const FORM_FIELDS: readonly FormField[] = [...IDENTITY_FIELDS, ...DETAIL_FIELDS];
export type Draft = Readonly<Record<FormField, string>>;

/** The school the form is open on: one of the study's, or a new one, with what the reader saved before, if anything. */
export type FormSchool =
  | { readonly kind: "study"; readonly record: QueueSchool; readonly saved: OwnSchool | null }
  | { readonly kind: "new"; readonly saved: (OwnSchool & { kind: "new" }) | null };

export type Problem =
  | "name-missing"
  | "long"
  | "characters"
  | "name-in-study"
  | "name-in-queue"
  | "name-yours"
  | "province-missing"
  | "district-missing"
  | "count"
  | "count-high"
  | "above-zero"
  | "permanent-over-total"
  | "choice";
export type Problems = ReadonlyMap<FormField, Problem>;

export function draftFor(school: FormSchool): Draft {
  const { saved } = school;
  const details = DETAIL_FIELDS.map((field): [DetailField, string] => {
    if (saved) return [field, String(saved.details[field])];
    const recorded = school.kind === "study" ? recordedDetail(school.record.inputs, field) : null;
    return [field, recorded?.state === "known" ? recorded.value : ""];
  });
  const identity =
    school.kind === "new" && school.saved ? school.saved : { name: "", province: "", district: "" };
  return {
    name: identity.name,
    province: identity.province,
    district: identity.district,
    ...(Object.fromEntries(details) as Record<DetailField, string>),
  };
}

/** What the record leaves open: each detail that is missing or needs checking. Nothing for a new school. */
export function openDetails(
  school: FormSchool
): ReadonlyMap<DetailField, Exclude<Recorded, { state: "known" }>> {
  const open = new Map<DetailField, Exclude<Recorded, { state: "known" }>>();
  if (school.kind === "study")
    for (const field of DETAIL_FIELDS) {
      const recorded = recordedDetail(school.record.inputs, field);
      if (recorded.state !== "known") open.set(field, recorded);
    }
  return open;
}

/** A name as kept: one line, and no half of an emoji, which a full box can leave and which breaks the email. */
const whole = (text: string) => cleanName(text.replace(/\p{Surrogate}/gu, "").replace(/\p{Cc}/gu, " "));
/** What the API and the table would refuse in a name as kept, beyond a blank one. */
const textProblem = (text: string): Problem | null =>
  holdsRefused(whole(text)) ? "characters" : charactersIn(whole(text)) > LIMITS.school ? "long" : null;

/** A count as typed: spaces around it are dropped, and anything but digits is not a count. */
const countOf = (text: string): number | null => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : null);

function countProblem(field: CountField, text: string): Problem | null {
  const count = countOf(text);
  if (count === null) return "count";
  if (count > LIMITS.count) return "count-high";
  return count === 0 && ABOVE_ZERO.has(field) ? "above-zero" : null;
}

function nameProblem(
  name: string,
  school: FormSchool,
  study: Study,
  own: readonly OwnSchool[]
): Problem | null {
  if (showsNothing(whole(name))) return "name-missing";
  const problem = textProblem(name);
  if (problem) return problem;
  // The engine keys a school by its name and breaks ties by it, so two schools of one run never share one.
  const taken = studySchoolNamed(study, whole(name));
  if (taken) return study.queue.has(taken) ? "name-in-queue" : "name-in-study";
  return own.some(
    (other) => other.kind === "new" && other.id !== school.saved?.id && sameText(other.name, whole(name))
  )
    ? "name-yours"
    : null;
}

export type Checked =
  { readonly ok: true; readonly school: OwnSchool } | { readonly ok: false; readonly problems: Problems };

/** The school the boxes give, or everything wrong with them, in the form's order. `newId` names a school added now. */
export function checkDraft(
  draft: Draft,
  school: FormSchool,
  study: Study,
  own: readonly OwnSchool[],
  newId: () => string
): Checked {
  const problems = new Map<FormField, Problem>();
  const add = (field: FormField, problem: Problem | null) => {
    if (problem) problems.set(field, problem);
  };
  if (school.kind === "new") {
    add("name", nameProblem(draft.name, school, study, own));
    const province = showsNothing(whole(draft.province)) ? "province-missing" : textProblem(draft.province);
    add("province", province);
    // The districts to choose from come with the province, so a missing province is the one thing to fix first.
    if (!showsNothing(whole(draft.district))) add("district", textProblem(draft.district));
    else if (!province) add("district", "district-missing");
  }
  for (const field of COUNT_FIELDS) add(field, countProblem(field, draft[field]));
  // The engine would read a share above the whole as the whole. No school has more permanent classrooms than
  // classrooms, so one of the two is wrong; more houses than teachers can be true, and is let through.
  if (
    !problems.has("total_classrooms") &&
    !problems.has("permanent_classrooms") &&
    Number(draft.permanent_classrooms) > Number(draft.total_classrooms)
  )
    problems.set("permanent_classrooms", "permanent-over-total");
  for (const field of CHOICE_FIELDS)
    add(field, (CHOICES[field] as readonly string[]).includes(draft[field]) ? null : "choice");
  if (problems.size) return { ok: false, problems };

  const details = {
    ...Object.fromEntries(COUNT_FIELDS.map((field) => [field, countOf(draft[field])])),
    ...Object.fromEntries(CHOICE_FIELDS.map((field) => [field, draft[field]])),
  } as Details;
  return {
    ok: true,
    school:
      school.kind === "study"
        ? { kind: "study", id: school.record.id, name: school.record.name, details }
        : {
            kind: "new",
            id: school.saved?.id ?? newId(),
            name: whole(draft.name),
            province: whole(draft.province),
            district: whole(draft.district),
            details,
          },
  };
}
