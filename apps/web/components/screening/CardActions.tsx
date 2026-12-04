"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Flag, Printer, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { createPortal, flushSync } from "react-dom";

import type { BoundCopy, CopyRuleId, CopySchool, InputKey, ListedSchool } from "@/lib/screening/copy";
import {
  CARD_ACTIONS,
  RECORD_CHECK_TO,
  RECORD_REASONS,
  type RecordReason,
} from "@/lib/screening/copy/card-actions";
import type { Band } from "@/lib/screening/workspace/bands";
import {
  groupOf,
  knownReasons,
  recordCheckHref,
  schoolAddress,
} from "@/lib/screening/workspace/record-check";
import { whyBlocks } from "@/lib/screening/workspace/why";

import styles from "./screening.module.css";
import sheet from "./export/export.module.css";
import css from "./card-actions.module.css";

/** The data the list on screen comes from, as the line beside the caveat names it. */
export interface DataVersion {
  readonly version: string;
  /** The line beside the caveat on screen, word for word. */
  readonly line: string | null;
}

/** The place as the card's head shows it, so the printed page says what the card says. */
export interface CardPlace {
  readonly headline: string;
  readonly label: string;
  readonly context: string;
}

interface Props {
  copy: BoundCopy;
  rule: CopyRuleId;
  listed: ListedSchool;
  /** The school's full record; the actions wait for it. */
  record: CopySchool | null;
  /** The school's name as the card shows it. */
  name: string;
  place: CardPlace;
  bands: readonly Band[];
  data: DataVersion | null;
  /** The workspace's root, which the printed page joins while it prints, and the layer the sheet opens in. */
  root: HTMLElement | null;
  layer: HTMLElement | null;
}

/** The card's two actions: print the school on one page, and say its record is wrong in the reader's own email. */
export function CardActions(props: Props) {
  const { copy, record, data } = props;
  const [printing, setPrinting] = useState(false);
  const [reporting, setReporting] = useState(false);
  // The page joins the document before the browser lays out the printout, and print is called from the click itself,
  // so browsers that allow it only in a reader's gesture still print. A phone's print does not wait for the preview,
  // and may say the print is done before it has laid out the page, so the page leaves only at the reader's next tap or
  // key after that, and then the browser's own Print prints the list again.
  const print = () => {
    flushSync(() => setPrinting(true));
    window.print();
  };
  useEffect(() => {
    if (!printing) return;
    let done = false;
    const printed = () => {
      done = true;
    };
    const next = () => {
      if (done) flushSync(() => setPrinting(false));
    };
    window.addEventListener("afterprint", printed);
    window.addEventListener("pointerdown", next, true);
    window.addEventListener("keydown", next, true);
    return () => {
      window.removeEventListener("afterprint", printed);
      window.removeEventListener("pointerdown", next, true);
      window.removeEventListener("keydown", next, true);
    };
  }, [printing]);
  const ready = record !== null && data !== null;
  return (
    <div className={css.actions} data-region="card-actions">
      <button
        type="button"
        className={css.action}
        disabled={!ready}
        onClick={print}
        data-testid="print-school"
      >
        <Printer size={14} aria-hidden />
        {CARD_ACTIONS.print}
      </button>
      <button
        type="button"
        className={css.action}
        disabled={!ready}
        onClick={() => setReporting(true)}
        data-testid="record-wrong"
      >
        <Flag size={14} aria-hidden />
        {CARD_ACTIONS.report}
      </button>
      {printing && ready && props.root
        ? createPortal(<SchoolPage {...props} record={record} data={data} />, props.root)
        : null}
      {reporting && ready ? (
        <RecordSheet
          copy={copy}
          school={record}
          name={props.name}
          data={data}
          layer={props.layer}
          onClose={() => setReporting(false)}
        />
      ) : null}
    </div>
  );
}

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
function SchoolPage({
  copy,
  rule,
  listed,
  record,
  name,
  place,
  bands,
  data,
}: Props & { record: CopySchool; data: DataVersion }) {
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

/**
 * "Is this record wrong?": what looks wrong, as a few choices, and a link that opens the reader's own email with the
 * school, the data and the day filled in. On a record to verify, the choices its record already shows start ticked.
 */
function RecordSheet({
  copy,
  school,
  name,
  data,
  layer,
  onClose,
}: {
  copy: BoundCopy;
  school: CopySchool;
  name: string;
  data: DataVersion;
  layer: HTMLElement | null;
  onClose: () => void;
}) {
  const queued = school.cohort === "queue";
  const known = queued ? knownReasons(school.gate_failures) : [];
  const [reasons, setReasons] = useState<readonly RecordReason[]>(known);
  const [day] = useState(() => copy.formatDay(new Date()));
  const lede = useId();
  const href = recordCheckHref({
    name,
    id: school.id,
    version: data.version,
    day,
    shows: queued ? copy.missingLabels(school) : [],
    reasons,
  });
  const toggle = (reason: RecordReason, on: boolean) =>
    setReasons((current) => (on ? [...current, reason] : current.filter((r) => r !== reason)));
  return (
    <Dialog.Root open onOpenChange={(open) => (open ? null : onClose())}>
      <Dialog.Portal container={layer}>
        <Dialog.Overlay className={sheet.scrim} />
        <Dialog.Content
          className={`${sheet.sheet} ${css.sheet}`}
          data-region="record-sheet"
          aria-describedby={lede}
          // Escape closes the sheet only, not the school card behind it.
          onKeyDown={(event) => {
            if (event.key === "Escape") event.stopPropagation();
          }}
        >
          <div className={sheet.scroll}>
            <div className={sheet.top}>
              <span />
              <Dialog.Close asChild>
                <button
                  type="button"
                  className={sheet.closeButton}
                  aria-label={copy.HELP.close}
                  title={copy.HELP.close}
                >
                  <X size={16} aria-hidden />
                </button>
              </Dialog.Close>
            </div>
            <Dialog.Title className={sheet.title}>{CARD_ACTIONS.report}</Dialog.Title>
            <Dialog.Description id={lede} className={sheet.lede}>
              {CARD_ACTIONS.sheetLead(name)}
            </Dialog.Description>
            <fieldset className={css.choices}>
              <legend>{CARD_ACTIONS.choose}</legend>
              {known.length ? <p className={css.known}>{CARD_ACTIONS.sheetKnown}</p> : null}
              {RECORD_REASONS.map((reason) => (
                <label key={reason} className={css.choice}>
                  <input
                    type="checkbox"
                    name="reason"
                    value={reason}
                    checked={reasons.includes(reason)}
                    onChange={(event) => toggle(reason, event.target.checked)}
                  />
                  <span>{CARD_ACTIONS.reasons[reason]}</span>
                </label>
              ))}
            </fieldset>
            <p className={css.known}>{CARD_ACTIONS.whatToWrite}</p>
            <p className={css.known} data-region="record-to">
              {CARD_ACTIONS.sendsTo(RECORD_CHECK_TO)}
            </p>
            <p className={css.known}>{CARD_ACTIONS.nothingSent}</p>
          </div>
          <div className={`${sheet.foot} ${css.foot}`}>
            <span className={sheet.spacer} />
            <Dialog.Close asChild>
              <button type="button" className={`${sheet.quietButton} ${css.button}`}>
                {CARD_ACTIONS.cancel}
              </button>
            </Dialog.Close>
            <a className={`${sheet.primary} ${css.button} ${css.mail}`} href={href} data-region="record-mail">
              {CARD_ACTIONS.openEmail}
            </a>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
