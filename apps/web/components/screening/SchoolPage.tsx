"use client";

import type { CopySchool, InputKey } from "@/lib/screening/copy";
import { CARD_ACTIONS, RECORD_CHECK_TO } from "@/lib/screening/copy/card-actions";
import { groupOf, schoolAddress } from "@/lib/screening/workspace/record-check";
import { whyBlocks } from "@/lib/screening/workspace/why";

import type { CardActionsProps, DataVersion } from "./CardActions";
import styles from "./screening.module.css";
import css from "./card-actions.module.css";

type NeedKey = "classrooms" | "housing" | "facilities" | "services" | "locality";
const NEED_KEYS: readonly NeedKey[] = ["classrooms", "housing", "facilities", "services", "locality"];
const TERM_OF = {
  classrooms: "need_classrooms",
  housing: "need_housing",
  facilities: "need_facilities",
  services: "need_services",
  locality: "need_locality",
  area: "area_context",
  urgency: "urgency",
  reach: "reach",
  air: "air_quality",
  emissions: "emissions",
  land: "land_cover",
} as const satisfies Record<InputKey, string>;

/**
 * One school on one A4 page: who it is, its group and rank, why it sits there, what its record leaves open, how
 * steady its rank is, the caveat, the day and the data, and the address that opens it again. It joins the workspace's
 * root as the whole-list printout does (`PrintView`), and while it is there the print stylesheet shows it alone.
 */
export function SchoolPage({
  copy,
  rule,
  listed,
  record,
  name,
  place,
  bands,
  data,
}: CardActionsProps & { record: CopySchool; data: DataVersion }) {
  const { LAYOUT, STRINGS, TERMS } = copy;
  const queued = record.cohort === "queue";
  const rank = record.results?.[rule]?.rank_complete120;
  const group = record.cohort === "complete" && typeof rank === "number" ? groupOf(rank, bands) : null;
  const drivers = queued ? [] : copy.topDrivers(record, rule);
  const why = whyBlocks<InputKey, (typeof drivers)[number]>(
    queued ? "" : copy.reasonSentence(record, rule),
    drivers,
    NEED_KEYS
  );
  const open = queued
    ? null
    : record.cohort === "interval"
      ? (copy.rangeRowWhy(record) ?? copy.missingSentence(record, rule))
      : copy.missingSentence(record, rule);
  const steady = copy.persistenceNote(record, rule);
  const address = schoolAddress(window.location.origin, record.id);
  return (
    <section
      className={`${styles.print} ${css.page}`}
      data-region="print"
      data-kind="school"
      aria-label={name}
    >
      <h2 className={styles.printTitle}>{`${LAYOUT.productName}: ${LAYOUT.productSub}`}</h2>
      <p className={styles.printLine}>
        {CARD_ACTIONS.printedOn(copy.formatDay(new Date()), copy.rulePlainName(rule), copy.ruleLabel(rule))}
      </p>
      <p className={styles.printLine}>{data.line ?? CARD_ACTIONS.dataVersion(data.version)}</p>
      <h3 className={css.name}>{name}</h3>
      <p className={css.meta}>
        {copy.locationLine(listed)}
        <br />
        {CARD_ACTIONS.schoolId(record.id)}
      </p>
      <dl className={css.facts}>
        {group ? (
          <div>
            <dt>{CARD_ACTIONS.group}</dt>
            <dd data-region="print-group">{group}</dd>
          </div>
        ) : null}
        <div>
          <dt>{place.label}</dt>
          <dd data-region="print-place">{place.headline}</dd>
        </div>
      </dl>
      <p className={css.text}>{place.context}</p>
      <p className={css.caveat} data-region="print-caveat">
        {STRINGS.caveatShort} {CARD_ACTIONS.notJudgement}
      </p>
      {queued ? (
        <>
          <h4 className={css.head}>{LAYOUT.whatMissing}</h4>
          <p className={css.text} data-region="print-missing">
            {copy.missingLabels(record).join("; ")}
          </p>
          <p className={css.text}>{copy.missingSentences(record, rule).slice(0, -2).join(" ")}</p>
        </>
      ) : (
        <>
          <h4 className={css.head}>{LAYOUT.why}</h4>
          {why.lead ? <p className={css.text}>{why.lead}</p> : null}
          {why.order.length ? (
            <ol className={css.reasons} data-region="print-why">
              {why.order.map((driver) => (
                <li key={driver.key}>
                  <b>{TERMS[TERM_OF[driver.key]].label}. </b>
                  {driver.sentence}
                </li>
              ))}
            </ol>
          ) : null}
          {open ? (
            <>
              <h4 className={css.head}>{CARD_ACTIONS.recordOpen}</h4>
              <p className={css.text} data-region="print-open">
                {open}
              </p>
            </>
          ) : null}
        </>
      )}
      {steady.length ? (
        <>
          <h4 className={css.head}>{CARD_ACTIONS.steady}</h4>
          <p className={css.text} data-region="print-steady">
            {steady.join(" ")}
          </p>
        </>
      ) : null}
      <p className={css.text} data-region="print-link">
        {CARD_ACTIONS.linkLead} <span className={css.address}>{address}</span>
      </p>
      <p className={css.text}>{CARD_ACTIONS.linkReport(RECORD_CHECK_TO)}</p>
    </section>
  );
}
