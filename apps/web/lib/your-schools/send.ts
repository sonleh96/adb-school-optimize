/** The reader's schools as a file, and as an email of their own for when sending does not work (`submit.ts`). */
import { RECORD_CHECK_TO } from "@/lib/screening/copy/card-actions";
import { YOUR_SCHOOLS } from "@/lib/screening/copy/your-schools";
import { csvText } from "@/lib/screening/workspace/csv";

import { DETAIL_FIELDS, recordedDetail } from "./needs";
import type { Moved, OwnSchool, Standing, Study } from "./ranks";
import { SENDER_FIELDS, type Sender } from "./sender";

const { file: FILE, form: FORM, mail: MAIL, result: RESULT } = YOUR_SCHOOLS;

/** Where a school is: the reader's words for a new one, the record's for one of the study's. */
export function whereOf(
  school: OwnSchool,
  study: Study
): { province: string | null; district: string | null } {
  if (school.kind === "new") return school;
  return study.queue.get(school.id) ?? { province: null, district: null };
}

/** Every one of the reader's schools, with each detail and the two ranks, and who they are if they have said. */
export function ownSchoolsCsv(
  own: readonly OwnSchool[],
  study: Study,
  standings: ReadonlyMap<string, Standing | Moved>,
  day: string,
  sender: Sender | null
): string {
  const C = FILE.columns;
  return csvText(
    [FILE.made(day, study.version), FILE.own],
    [
      C.school,
      C.id,
      C.province,
      C.district,
      C.how,
      ...DETAIL_FIELDS.map((field) => FORM.labels[field]),
      C.rank,
      C.of,
      C.need,
      C.needOf,
      ...(sender ? SENDER_FIELDS.map((field) => MAIL.sender[field]) : []),
    ],
    own.map((school) => {
      const where = whereOf(school, study);
      const got = standings.get(school.id);
      const standing = typeof got === "object" ? got : null;
      return [
        school.name,
        school.kind === "study" ? school.id : "",
        where.province ?? "",
        where.district ?? "",
        school.kind === "study" ? FILE.completed : FILE.added,
        ...DETAIL_FIELDS.map((field) => FILE.detail(field, school.details[field])),
        standing ? RESULT.rank(standing.rank) : "",
        standing ? String(standing.rank.of) : "",
        standing ? RESULT.needRank(standing) : "",
        standing ? String(standing.byNeed.of) : "",
        ...(sender ? SENDER_FIELDS.map((field) => sender[field]) : []),
      ];
    })
  );
}

/** The email about one school, with every detail, for a reader whose Send did not work. */
export function ownSchoolMail(
  school: OwnSchool,
  study: Study,
  standing: Standing | Moved | undefined,
  day: string,
  sender: Sender
): { subject: string; body: string } {
  const where = whereOf(school, study);
  const record = school.kind === "study" ? study.queue.get(school.id) : undefined;
  const lines = [
    MAIL.line(FORM.labels.name, school.name),
    school.kind === "study" ? MAIL.line(MAIL.id, school.id) : MAIL.outside,
    ...(where.province ? [MAIL.line(FORM.labels.province, where.province)] : []),
    ...(where.district ? [MAIL.line(FORM.labels.district, where.district)] : []),
    MAIL.line(MAIL.version, study.version),
    MAIL.line(MAIL.day, day),
    "",
    ...DETAIL_FIELDS.map((field) => {
      const value = FILE.detail(field, school.details[field]);
      const was = record && recordedDetail(record.inputs, field);
      const same = !was || (was.state === "known" && was.value === String(school.details[field]));
      const said = was && was.state !== "missing" ? String(record!.inputs[field]).trim() : null;
      return MAIL.line(FORM.labels[field], same ? value : MAIL.was(value, said));
    }),
    "",
    ...SENDER_FIELDS.map((field) => MAIL.line(MAIL.sender[field], sender[field])),
    "",
    ...(typeof standing === "object" ? [MAIL.rank(standing.rank)] : []),
    MAIL.know,
  ];
  return { subject: MAIL.subject(school), body: lines.join("\r\n") };
}

/** Some email programs cut a mail link past about this many characters, and say nothing. */
export const MAIL_MAX = 2000;

const href = (subject: string, body: string) =>
  `mailto:${RECORD_CHECK_TO}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

/**
 * The link that opens the reader's own email. A link that holds every detail has nothing to copy. When that link would
 * be long enough to be cut, as with long names or letters that take many characters in a link, it opens an email that
 * asks for the details to be pasted, and `copy` is the whole text to paste.
 */
export function ownSchoolLink(...args: Parameters<typeof ownSchoolMail>): {
  href: string;
  copy: string | null;
} {
  const { subject, body } = ownSchoolMail(...args);
  const whole = href(subject, body);
  if (whole.length <= MAIL_MAX) return { href: whole, copy: null };
  const short = href(subject, MAIL.paste);
  return { href: short.length <= MAIL_MAX ? short : href(MAIL.plainSubject, MAIL.paste), copy: body };
}

/** Opens the reader's own email. They read it and send it. */
export function openMail(address: string): void {
  const link = document.createElement("a");
  link.href = address;
  document.body.append(link);
  link.click();
  link.remove();
}
