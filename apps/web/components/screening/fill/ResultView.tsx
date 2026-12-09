"use client";

import type { RefObject } from "react";

import { formatDay } from "@/lib/screening/copy/format";
import { YOUR_SCHOOLS, whereText } from "@/lib/screening/copy/your-schools";
import { FACILITY_FIELDS, NEED_PARTS } from "@/lib/your-schools/needs";
import {
  type Moved,
  type Neighbour,
  type OwnSchool,
  type Standing,
  type Study,
} from "@/lib/your-schools/ranks";
import { whereOf } from "@/lib/your-schools/send";

import css from "./fill.module.css";

const { result: RESULT } = YOUR_SCHOOLS;
const f3 = (value: number) => value.toFixed(3);

/**
 * One of the reader's schools: its two ranks first, then its neighbours and what each detail adds, then the actions. A
 * neighbour opens on the map screen: the study's as its card, the reader's own here.
 */
export function ResultView({
  heading,
  school,
  study,
  own,
  standing,
  maybeSent,
  sendButton,
  onSend,
  onEdit,
  onRemove,
  onOpenCard,
  onOpenOwn,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
  school: OwnSchool;
  study: Study;
  own: readonly OwnSchool[];
  standing: Standing | Moved;
  /** A Send of it got no answer. */
  maybeSent: boolean;
  sendButton: RefObject<HTMLButtonElement | null>;
  onSend: () => void;
  onEdit: () => void;
  onRemove: () => void;
  onOpenCard: (id: string) => void;
  onOpenOwn: (school: OwnSchool) => void;
}) {
  return (
    <article aria-labelledby="own-school-title" data-school={school.id} data-region="own-result">
      <p className={css.kind}>{school.kind === "study" ? RESULT.completed : RESULT.added}</p>
      <h2 id="own-school-title" ref={heading} className={css.heading} tabIndex={-1}>
        {school.name}
      </h2>
      <p className={css.where}>{whereText(whereOf(school, study))}</p>
      {school.sent ? (
        <p className={css.warning} data-region="sent">
          {(school.sent.changed ? RESULT.changed : RESULT.sentOn)(formatDay(new Date(school.sent.at)))}
        </p>
      ) : null}
      {maybeSent ? (
        <p className={css.warning} data-region="maybe-sent">
          {RESULT.maybeSent}
        </p>
      ) : null}
      {typeof standing === "string" ? (
        <p className={css.warning} data-region="moved">
          {RESULT.moved[standing]}
        </p>
      ) : (
        <Figures
          school={school}
          study={study}
          standing={standing}
          onNext={(id) => {
            const mine = own.find((other) => other.id === id);
            if (mine) onOpenOwn(mine);
            else onOpenCard(id);
          }}
          own={own}
        />
      )}
      <div className={css.actions}>
        <button type="button" className={css.secondary} onClick={onEdit}>
          {RESULT.edit}
        </button>
        {typeof standing === "string" || (school.sent && !school.sent.changed) ? null : (
          <button
            ref={sendButton}
            type="button"
            className={css.secondary}
            data-region="fill-send"
            onClick={onSend}
          >
            {school.sent ? RESULT.sendChanges : RESULT.send}
          </button>
        )}
        <button type="button" className={css.quiet} onClick={onRemove}>
          {RESULT.remove}
        </button>
      </div>
    </article>
  );
}

function Figures({
  school,
  study,
  own,
  standing,
  onNext,
}: {
  school: OwnSchool;
  study: Study;
  own: readonly OwnSchool[];
  standing: Standing;
  onNext: (id: string) => void;
}) {
  const { rank, byNeed, unknown } = standing;
  const facilities = FACILITY_FIELDS.filter((field) => school.details[field] > 0).length;
  return (
    <>
      <dl className={css.ranks}>
        <div data-region="main-rank">
          <dt>{RESULT.main}</dt>
          <dd>
            <b>{RESULT.rank(rank)}</b> {RESULT.of(rank.of)}
          </dd>
          {rank.kind === "one" && rank.ranges ? (
            <dd className={css.why}>{RESULT.ranges(rank.ranges)}</dd>
          ) : null}
          {unknown.length ? <dd className={css.why}>{RESULT.unknown(unknown)}</dd> : null}
          {school.kind === "new" && !unknown.includes("A") ? (
            <dd className={css.why}>{RESULT.district(school.district)}</dd>
          ) : null}
        </div>
        <div data-region="need-rank">
          <dt>{RESULT.need}</dt>
          <dd>
            <b>{RESULT.needRank(standing)}</b> {RESULT.of(byNeed.of)}
          </dd>
          <dd className={css.why}>
            {byNeed.sharedWith ? `${RESULT.needShared(byNeed.sharedWith)} ` : null}
            {RESULT.needNote}
          </dd>
        </div>
      </dl>
      <p className={css.own}>{RESULT.own}</p>
      {rank.kind === "one" ? (
        <div className={css.between} data-region="neighbours">
          <h3>{RESULT.between}</h3>
          <dl>
            <div>
              <dt>{RESULT.above}</dt>
              <dd>
                {rank.above ? <Next at={rank.above} study={study} own={own} onNext={onNext} /> : RESULT.first}
              </dd>
            </div>
            <div>
              <dt>{RESULT.below}</dt>
              <dd>
                {rank.below ? <Next at={rank.below} study={study} own={own} onNext={onNext} /> : RESULT.last}
              </dd>
            </div>
          </dl>
          <p className={css.why}>{RESULT.betweenNote}</p>
        </div>
      ) : null}
      <details className={css.parts}>
        <summary>{RESULT.parts}</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">{RESULT.partHead}</th>
              <th scope="col">{RESULT.enteredHead}</th>
              <th scope="col">{RESULT.addsHead}</th>
            </tr>
          </thead>
          <tbody>
            {NEED_PARTS.map((part) => (
              <tr key={part}>
                <th scope="row">{RESULT.part(part)}</th>
                <td>{RESULT.entered(part, school.details, facilities)}</td>
                <td>{f3(standing.adds[part])}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={2}>
                {RESULT.total}
              </th>
              <td>{f3(standing.need * standing.needWeight)}</td>
            </tr>
          </tfoot>
        </table>
        <p className={css.why}>{RESULT.most(f3(standing.needWeight))}</p>
      </details>
    </>
  );
}

/** A neighbour by its rank here, which counts the reader's schools; its card gives the list's own. */
function Next({
  at,
  study,
  own,
  onNext,
}: {
  at: Neighbour;
  study: Study;
  own: readonly OwnSchool[];
  onNext: (id: string) => void;
}) {
  const mine = own.find((school) => school.id === at.id);
  return (
    <button type="button" className={css.link} onClick={() => onNext(at.id)}>
      {RESULT.neighbour(at.rank, mine?.name ?? study.names.get(at.id)!)}
      {mine ? ` (${RESULT.yours})` : null}
    </button>
  );
}
