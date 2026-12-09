"use client";

import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";

import { YOUR_SCHOOLS, whereText } from "@/lib/screening/copy/your-schools";
import {
  type Draft,
  FORM_FIELDS,
  type FormField,
  type FormSchool,
  type Problems,
  checkDraft,
  openDetails,
} from "@/lib/your-schools/form";
import { LIMITS } from "@/lib/your-schools/limits";
import {
  CHOICES,
  type ChoiceField,
  type CountField,
  DETAIL_FIELDS,
  type DetailField,
  FACILITY_FIELDS,
} from "@/lib/your-schools/needs";
import { type OwnSchool, type Study, districtOf } from "@/lib/your-schools/ranks";

import css from "./fill.module.css";

const { form: FORM } = YOUR_SCHOOLS;
/** A select's last option: the reader types the name instead. No province or district has this name. */
const OTHER = "\u0000other";
const boxId = (field: FormField) => `own-${field}`;
const NONE: Problems = new Map();

/**
 * One form for both kinds of school. It opens with what the record holds, marks what the record leaves open, and is
 * checked as a whole when the reader asks for the rank: the problems are listed above the boxes and beside each one,
 * and the keyboard goes to the first. A problem leaves as soon as its box changes.
 */
export function SchoolForm({
  heading,
  school,
  start,
  study,
  own,
  newId,
  onDraft,
  onSave,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
  school: FormSchool;
  /** What the boxes open with: the record's, what was saved, or what was typed before. */
  start: Draft;
  study: Study;
  own: readonly OwnSchool[];
  newId: () => string;
  /** Called with every change, so that nothing typed is lost. */
  onDraft: (draft: Draft) => void;
  onSave: (school: OwnSchool) => void;
}) {
  const [draft, setDraft] = useState(start);
  const [problems, setProblems] = useState<Problems>(NONE);
  const [typed, setTyped] = useState(() => {
    const districts = study.provinces.get(draft.province);
    return {
      province: draft.province !== "" && !districts,
      district: draft.district !== "" && !districts?.some((d) => d.name === draft.district),
    };
  });
  // Moves focus to the first problem once it is on the page, at every press and not only the first.
  const [press, setPress] = useState(0);
  const first = FORM_FIELDS.find((field) => problems.has(field));
  const toFocus = useRef<FormField | undefined>(undefined);
  useEffect(() => {
    if (toFocus.current) document.getElementById(boxId(toFocus.current))?.focus();
    toFocus.current = undefined;
  }, [press]);

  const open = useMemo(() => openDetails(school), [school]);
  const missing = [...open.values()].filter((r) => r.state === "missing").length;

  const set = (change: Partial<Record<FormField, string>>) => {
    const next = { ...draft, ...change };
    setDraft(next);
    onDraft(next);
    const changed = Object.keys(change) as FormField[];
    // The two classroom counts are checked against each other, so a change to one answers for both.
    if (
      changed.includes("total_classrooms") &&
      problems.get("permanent_classrooms") === "permanent-over-total"
    )
      changed.push("permanent_classrooms");
    if (changed.some((field) => problems.has(field)))
      setProblems(new Map([...problems].filter(([field]) => !changed.includes(field))));
  };
  const submit = () => {
    const checked = checkDraft(draft, school, study, own, newId);
    if (checked.ok) return onSave(checked.school);
    setProblems(checked.problems);
    toFocus.current = FORM_FIELDS.find((field) => checked.problems.has(field));
    setPress((n) => n + 1);
  };

  const problemOf = (field: FormField): string | null => {
    const problem = problems.get(field);
    return problem
      ? FORM.problem(field, problem, { total: draft.total_classrooms, permanent: draft.permanent_classrooms })
      : null;
  };
  /** What the record says of a detail it leaves open. */
  const markOf = (field: DetailField): string | null => {
    const recorded = open.get(field);
    if (!recorded) return null;
    return recorded.state === "missing" ? FORM.missing : FORM.check(recorded.said);
  };
  /** The lines under a box's label, and the ids a screen reader reads them by. */
  const linesOf = (field: FormField, hint?: string) => {
    const lines = [
      ["mark", (DETAIL_FIELDS as readonly string[]).includes(field) ? markOf(field as DetailField) : null],
      ["hint", hint ?? null],
      ["error", problemOf(field)],
    ].filter((line): line is [string, string] => line[1] !== null);
    return {
      describedBy: lines.map(([kind]) => `${boxId(field)}-${kind}`).join(" ") || undefined,
      invalid: problems.has(field) || undefined,
      node: lines.map(([kind, text]) => (
        <span key={kind} id={`${boxId(field)}-${kind}`} className={css[kind]}>
          {text}
        </span>
      )),
    };
  };

  const count = (field: CountField, hint?: string) => {
    const lines = linesOf(field, hint);
    return (
      <div key={field} className={css.count} data-invalid={lines.invalid}>
        <div className={css.words}>
          <label htmlFor={boxId(field)}>{FORM.labels[field]}</label>
          {lines.node}
        </div>
        <input
          id={boxId(field)}
          className={css.number}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={draft[field]}
          aria-required
          aria-invalid={lines.invalid}
          aria-describedby={lines.describedBy}
          onChange={(event) => set({ [field]: event.target.value })}
        />
      </div>
    );
  };
  const choice = (field: ChoiceField) => {
    const lines = linesOf(field);
    return (
      <fieldset
        key={field}
        className={css.choices}
        role="radiogroup"
        aria-required
        aria-invalid={lines.invalid}
        aria-describedby={lines.describedBy}
        data-invalid={lines.invalid}
      >
        {/* Remoteness is a group of its own, whose heading already shows its name. */}
        <legend className={field === "locality" ? css.srOnly : undefined}>{FORM.labels[field]}</legend>
        {lines.node}
        {CHOICES[field].map((key, i) => (
          <label key={key} className={css.choice}>
            <input
              id={i === 0 ? boxId(field) : undefined}
              type="radio"
              name={field}
              value={key}
              checked={draft[field] === key}
              aria-describedby={lines.describedBy}
              onChange={() => set({ [field]: key })}
            />
            <span>{FORM.choice(field, key)}</span>
          </label>
        ))}
      </fieldset>
    );
  };
  const place = (field: "province" | "district", names: readonly string[]) => {
    const lines = linesOf(field);
    const other = typed[field];
    const isProvince = field === "province";
    return (
      <div className={css.field} data-invalid={lines.invalid}>
        <label htmlFor={other ? `${boxId(field)}-list` : boxId(field)}>{FORM.labels[field]}</label>
        <select
          id={other ? `${boxId(field)}-list` : boxId(field)}
          className={css.select}
          value={other ? OTHER : draft[field]}
          aria-required
          aria-invalid={other ? undefined : lines.invalid}
          aria-describedby={other ? undefined : lines.describedBy}
          onChange={(event) => {
            const picked = event.target.value;
            const now = { ...typed, [field]: picked === OTHER };
            // A district belongs to its province, and a province the study does not have has none to list.
            if (isProvince) now.district = picked === OTHER;
            setTyped(now);
            set({ [field]: picked === OTHER ? "" : picked, ...(isProvince ? { district: "" } : {}) });
          }}
        >
          <option value="">{isProvince ? FORM.chooseProvince : FORM.chooseDistrict}</option>
          {names.map((name) => (
            <option key={name}>{name}</option>
          ))}
          <option value={OTHER}>{isProvince ? FORM.otherProvince : FORM.otherDistrict}</option>
        </select>
        {other ? (
          <>
            <label htmlFor={boxId(field)}>{isProvince ? FORM.typeProvince : FORM.typeDistrict}</label>
            <input
              id={boxId(field)}
              className={css.text}
              type="text"
              maxLength={2 * LIMITS.school}
              autoComplete="off"
              value={draft[field]}
              aria-required
              aria-invalid={lines.invalid}
              aria-describedby={lines.describedBy}
              onChange={(event) => {
                // A district picked from a list was one of the province typed until now. It goes with that list: left
                // in place it would count, with no box to show it.
                const stays = !isProvince || typed.district;
                if (!stays) setTyped({ ...typed, district: true });
                set({ [field]: event.target.value, ...(stays ? {} : { district: "" }) });
              }}
            />
          </>
        ) : null}
        {lines.node}
      </div>
    );
  };
  const group = (title: string, children: ReactNode, hint?: string) => (
    <section className={css.group}>
      <h3 className={css.groupTitle}>{title}</h3>
      {hint ? <p className={css.hint}>{hint}</p> : null}
      {children}
    </section>
  );

  const name = linesOf("name");
  const unlisted = typed.district && !districtOf(study, draft.province, draft.district);
  return (
    <form
      noValidate
      className={css.form}
      aria-labelledby="own-form-title"
      data-region="school-form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h2 id="own-form-title" ref={heading} className={css.heading} tabIndex={-1}>
        {school.kind === "study" ? school.record.name : FORM.titleNew}
      </h2>
      {school.kind === "study" ? <p className={css.where}>{whereText(school.record)}</p> : null}
      <p className={css.lead}>
        {school.saved
          ? FORM.leadEdit
          : school.kind === "study"
            ? FORM.lead(missing, open.size - missing, DETAIL_FIELDS.length)
            : FORM.leadNew(DETAIL_FIELDS.length)}
      </p>
      {first ? (
        <div className={css.summary} role="group" aria-labelledby="own-errors" data-region="errors">
          <p id="own-errors">{FORM.errors(problems.size)}</p>
          <ul>
            {FORM_FIELDS.filter((field) => problems.has(field)).map((field) => (
              <li key={field}>
                <a
                  href={`#${boxId(field)}`}
                  onClick={(event) => {
                    event.preventDefault();
                    document.getElementById(boxId(field))?.focus();
                  }}
                >
                  {problemOf(field)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {school.kind === "new"
        ? group(
            FORM.groups.school,
            <>
              <div className={css.field} data-invalid={name.invalid}>
                <label htmlFor={boxId("name")}>{FORM.labels.name}</label>
                <input
                  id={boxId("name")}
                  className={css.text}
                  type="text"
                  maxLength={2 * LIMITS.school}
                  autoComplete="off"
                  value={draft.name}
                  aria-required
                  aria-invalid={name.invalid}
                  aria-describedby={name.describedBy}
                  onChange={(event) => set({ name: event.target.value })}
                />
                {name.node}
              </div>
              {place("province", [...study.provinces.keys()])}
              {draft.province || typed.province
                ? place(
                    "district",
                    (study.provinces.get(draft.province) ?? []).map((d) => d.name)
                  )
                : null}
              {unlisted ? <p className={css.hint}>{FORM.unlisted}</p> : null}
            </>
          )
        : null}
      {group(
        FORM.groups.classrooms,
        <>
          {count("total_classrooms", FORM.hints.total_classrooms)}
          {count("permanent_classrooms", FORM.hints.permanent_classrooms)}
        </>
      )}
      {group(
        FORM.groups.teachers,
        <>
          {count("teachers")}
          {count("teacher_houses")}
        </>
      )}
      {group(
        FORM.groups.facilities,
        FACILITY_FIELDS.map((field) => count(field)),
        FORM.hints.facilities
      )}
      {group(
        FORM.groups.services,
        <>
          {choice("power_source")}
          {choice("water_source")}
          <p className={css.hint}>{FORM.hints.noService}</p>
        </>,
        FORM.hints.services
      )}
      {group(FORM.groups.locality, choice("locality"), FORM.hints.locality)}
      <div className={css.submit}>
        <button type="submit" className={css.primary} data-region="fill-submit">
          {FORM.submit}
        </button>
      </div>
    </form>
  );
}
