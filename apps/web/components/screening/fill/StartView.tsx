"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { YOUR_SCHOOLS } from "@/lib/screening/copy/your-schools";
import { NEW_DRAFT, type Unfinished } from "@/lib/your-schools/drafts";
import type { OwnSchool, QueueSchool, Study, standingsOf } from "@/lib/your-schools/ranks";

import { useActed } from "../guide/GuidanceProvider";
import css from "./fill.module.css";

const { start: START, kept: KEPT, result: RESULT } = YOUR_SCHOOLS;

/**
 * Whether a heading that has just appeared in the panel takes the keyboard: the reader did something in the last
 * moment, and not in a guide, whose step opened the panel and keeps its own place.
 */
export function useTakesFocus(): () => boolean {
  const acted = useActed();
  return () => acted() && !document.activeElement?.closest("[data-guidance]");
}

/**
 * The panel's first view: which school? A mark on the map or a row of the list answers it, and so do the two selects,
 * which a keyboard, a screen reader and a phone's own picker all work. The button opens the form: choosing in a select
 * alone does not, because a keyboard passes through every school on the way. Under it, what the reader has not finished
 * and the schools they have, each with its rank.
 */
export function StartView({
  study,
  own,
  standings,
  unfinished,
  where,
  undoing,
  onOpenStudy,
  onOpenAdded,
  onOpenCard,
  onDiscard,
  onRemove,
  onRemoveAll,
  onDownload,
}: {
  study: Study;
  own: readonly OwnSchool[];
  standings: ReturnType<typeof standingsOf>;
  unfinished: readonly Unfinished[];
  /** What can be seen beside the panel to choose a school in: the list and the map, the map alone, or neither. */
  where: "list" | "map" | "here";
  /** A removal has just offered its way back, which keeps the keyboard. */
  undoing: boolean;
  onOpenStudy: (id: string) => void;
  onOpenAdded: (id: string | null) => void;
  onOpenCard: (id: string) => void;
  onDiscard: (id: string) => void;
  onRemove: (school: OwnSchool) => void;
  onRemoveAll: () => void;
  onDownload: () => void;
}) {
  const id = useId();
  const [province, setProvince] = useState("");
  const [chosen, setChosen] = useState("");
  const [asked, setAsked] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const takesFocus = useTakesFocus();
  useEffect(() => {
    if (takesFocus() && !undoing) heading.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as the view appears, and when a removal is undone.
  }, [undoing]);
  const groups = useMemo(() => {
    const by = new Map<string, QueueSchool[]>();
    for (const school of study.queue.values()) {
      const name = school.province ?? START.noProvince;
      by.set(name, [...(by.get(name) ?? []), school]);
    }
    return [...by]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, schools]) => ({ name, schools: schools.sort((a, b) => a.name.localeCompare(b.name)) }));
  }, [study]);
  const saved = new Set(own.map((school) => school.id));
  const openDraft = (item: Unfinished) =>
    study.queue.has(item.id) ? onOpenStudy(item.id) : onOpenAdded(item.id === NEW_DRAFT ? null : item.id);
  // A draft of a study school the data no longer holds back has no form to go on with. One of a school from outside the
  // study always has, even after another tab removed the school.
  const drafts = unfinished.filter((d) => study.queue.has(d.id) || !study.names.has(d.id));

  return (
    <div data-region="fill-start">
      <h2 ref={heading} tabIndex={-1} className={css.heading}>
        {YOUR_SCHOOLS.title}
      </h2>
      <p className={css.lead}>{study.queue.size ? START.queue(study.queue.size, where) : START.none}</p>
      {study.queue.size ? (
        <form
          noValidate
          className={css.pick}
          onSubmit={(event) => {
            event.preventDefault();
            if (chosen) return onOpenStudy(chosen);
            setAsked(true);
            document.getElementById(`${id}-school`)?.focus();
          }}
        >
          <div>
            <label className={css.label} htmlFor={`${id}-province`}>
              {START.province}
            </label>
            <select
              id={`${id}-province`}
              className={css.select}
              value={province}
              onChange={(event) => {
                setProvince(event.target.value);
                setChosen("");
              }}
            >
              <option value="">{START.allProvinces}</option>
              {groups.map((group) => (
                <option key={group.name}>{group.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={css.label} htmlFor={`${id}-school`}>
              {START.school}
            </label>
            <select
              id={`${id}-school`}
              className={css.select}
              value={chosen}
              aria-invalid={asked && !chosen ? true : undefined}
              aria-describedby={asked && !chosen ? `${id}-error` : undefined}
              onChange={(event) => setChosen(event.target.value)}
            >
              <option value="">{START.choose}</option>
              {groups
                .filter((group) => !province || group.name === province)
                .map((group) => (
                  <optgroup key={group.name} label={group.name}>
                    {group.schools.map((school) => (
                      <option key={school.id} value={school.id}>
                        {saved.has(school.id) ? START.filled(school.name) : school.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
            </select>
            {asked && !chosen ? (
              <p id={`${id}-error`} className={css.error}>
                {START.chooseFirst}
              </p>
            ) : null}
          </div>
          <button type="submit" className={css.primary}>
            {START.open}
          </button>
        </form>
      ) : null}
      <div className={css.group}>
        <p>{START.newLead}</p>
        <button type="button" className={css.secondary} onClick={() => onOpenAdded(null)}>
          {START.add}
        </button>
      </div>

      {drafts.length ? (
        <section className={css.group} aria-labelledby={`${id}-drafts`} data-region="unfinished">
          <h3 id={`${id}-drafts`} className={css.groupTitle}>
            {KEPT.title}
          </h3>
          <ul className={css.rows}>
            {drafts.map((item) => {
              const name = item.name.trim() || KEPT.unnamed;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={css.row}
                    aria-label={RESULT.forSchool(KEPT.go, name)}
                    onClick={() => openDraft(item)}
                  >
                    <span>{name}</span>
                    <ChevronRight size={15} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className={css.quiet}
                    aria-label={RESULT.forSchool(KEPT.discard, name)}
                    onClick={() => {
                      onDiscard(item.id);
                      heading.current?.focus();
                    }}
                  >
                    {KEPT.discard}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {own.length ? (
        <section className={css.group} aria-labelledby={`${id}-own`} data-region="own-schools">
          <h3 id={`${id}-own`} className={css.groupTitle}>
            {RESULT.title}
          </h3>
          <ul className={css.rows}>
            {/* The newest first, so the one just worked out is at the top. */}
            {[...own].reverse().map((school) => {
              const standing = standings.get(school.id)!;
              // The study's data no longer holds this school back, so it has no view of its own here.
              if (school.kind === "study" && typeof standing === "string")
                return (
                  <li key={school.id} data-moved={standing}>
                    <p className={css.row}>
                      <span>
                        {school.name}
                        <small>{RESULT.moved[standing]}</small>
                      </span>
                    </p>
                    {standing === "listed" ? (
                      <button type="button" className={css.quiet} onClick={() => onOpenCard(school.id)}>
                        {RESULT.seeCard}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={css.quiet}
                      aria-label={RESULT.forSchool(RESULT.remove, school.name)}
                      onClick={() => onRemove(school)}
                    >
                      {RESULT.remove}
                    </button>
                  </li>
                );
              return (
                <li key={school.id}>
                  <button
                    type="button"
                    className={css.row}
                    onClick={() =>
                      school.kind === "study" ? onOpenStudy(school.id) : onOpenAdded(school.id)
                    }
                  >
                    <span>
                      {school.name}
                      <small>
                        {typeof standing === "string"
                          ? RESULT.moved[standing]
                          : `${RESULT.rank(standing.rank)} ${RESULT.of(standing.rank.of)}`}
                      </small>
                    </span>
                    <ChevronRight size={15} aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
          <p className={css.why}>{RESULT.own}</p>
          <div className={css.actions}>
            <button type="button" className={css.secondary} onClick={onDownload}>
              {RESULT.download}
            </button>
            {own.length > 1 ? (
              <button type="button" className={css.quiet} onClick={onRemoveAll}>
                {RESULT.removeAll}
              </button>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
