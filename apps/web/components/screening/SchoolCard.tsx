"use client";

import { ChartColumn, ChevronLeft, ChevronRight, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";

import { STRIPS_SHOWN_IN, partStrip } from "@/lib/explore/strip";
import {
  type BoundCopy,
  type CopyRuleId,
  type CopySchool,
  type InputKey,
  type ListedSchool,
  type MissingValueKind,
  PRIMARY_RULE,
  inList,
  schoolFromDetail,
} from "@/lib/screening/copy";
import { classifyFailure } from "@/lib/screening/errors";
import { readListsAfresh, useScreeningSchool } from "@/lib/screening/hooks";
import type { SchoolDetailResponse, SchoolKey } from "@/lib/screening/types";
import { scoreRangeOf } from "@/lib/screening/workspace/score";
import { whyBlocks } from "@/lib/screening/workspace/why";

import type { Band } from "@/lib/screening/workspace/bands";

import type { DataVersion } from "./CardActions";
import actionStyles from "./card-actions.module.css";
import { PartStripFigure } from "./PartStrip";
import { PlaceText } from "./PlaceText";
import { Sentence } from "./Sentence";
import styles from "./screening.module.css";
import strips from "./strip.module.css";
import { useOverflows } from "./useOverflows";

// The card's two actions load when a card first opens, not with the list, so the list's first load stays inside its
// budget. Once loaded they stay, so the next card shows them at once. A load that did not arrive is tried again at the
// next card.
type ActionsComponent = (typeof import("./CardActions"))["CardActions"];
let actionsLoaded: ActionsComponent | null = null;
let actionsLoad: Promise<ActionsComponent> | null = null;
function loadActions(): Promise<ActionsComponent> {
  return (actionsLoad ??= import("./CardActions").then(
    (mod) => (actionsLoaded = mod.CardActions),
    (error: unknown) => {
      actionsLoad = null;
      throw error;
    }
  ));
}

type NeedKey = "classrooms" | "housing" | "facilities" | "services" | "locality";
const NEED_KEYS: readonly NeedKey[] = ["classrooms", "housing", "facilities", "services", "locality"];
const OTHER_KEYS: readonly InputKey[] = ["area", "urgency", "reach", "air", "emissions", "land"];
const NEED_FIELD = {
  classrooms: "permanent_classroom_deficit",
  housing: "teacher_housing_deficit",
  facilities: "facility_presence_deficit",
  services: "service_deficit",
  locality: "locality_disadvantage",
} as const;
/** The glossary term that names each input. */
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

const f3 = (value: number) => value.toFixed(3);
const isNeedFirst = (rule: CopyRuleId) => rule === "need_first_u" || rule === "need_first_no_u";

function kindLabel(copy: BoundCopy, kind: MissingValueKind): string | null {
  switch (kind) {
    case "recorded":
      return null;
    case "blank":
      return copy.TERMS.unknown_value.label;
    case "unusable":
      return copy.TERMS.unusable_value.label;
    case "not_calculable":
      return copy.STRINGS.cannotWorkOut;
    case "unresolved":
      return copy.STRINGS.noReading;
  }
}

/** A small bar for a value from 0 to `max`; a missing value is a hatched, outlined bar, never an empty one. */
function Bar({ value, max = 1, width = 48 }: { value: number | null; max?: number; width?: number }) {
  if (value === null) return <span className={styles.barMissing} style={{ width }} aria-hidden />;
  const filled = max > 0 ? Math.max(value > 0 ? 1.5 : 0, (value / max) * width) : 0;
  return (
    <span className={styles.bar} style={{ width }} aria-hidden>
      <i style={{ width: filled }} />
    </span>
  );
}

interface CardProps {
  copy: BoundCopy;
  rule: CopyRuleId;
  /** The data version of the list on screen; a record of another version is read again by name. */
  version: string;
  /** Reads the list again. A record the API no longer holds under the list's version needs the list read afresh. */
  onRetryList?: () => void;
  /** The school as the list holds it; the card opens with this while the full record loads. */
  listed: ListedSchool;
  /** Every school of the list as a whole record: for ties, twins, and how each part of school need compares. */
  schools: readonly CopySchool[];
  /** Where the school sits in the list on screen, 0-based, and how many schools that list holds. */
  position: { index: number; total: number };
  /** The list has stepped aside for the card: the bar offers the way back instead of an eyebrow. */
  docked: boolean;
  stale: boolean;
  onStep: (delta: 1 | -1) => void;
  onClose: () => void;
  /** The method details' layer of the card, which replaces the place and everything under it once the record loads. */
  methodLayer?: ((input: { record: CopySchool; detail: SchoolDetailResponse }) => ReactNode) | null;
  /** The map's place bands, which give the printed page its group. */
  bands: readonly Band[];
  /** The data the list on screen comes from, for the printed page and the email. */
  data: DataVersion | null;
  /** The workspace's root, which the printed page joins, and the layer the record sheet opens in. */
  root: HTMLElement | null;
  layer: HTMLElement | null;
}

/**
 * The school card: who the school is, its one position, why it sits there, and its numbers. It opens at once with what
 * the list knows (name, place) and fills in from the school's full record. Under the paper's main rule it carries
 * the paper's persistence flag when the school has it.
 */
export function SchoolCard(props: CardProps) {
  const { copy, rule, version, listed, schools, position, docked, stale, onStep, onClose, methodLayer } =
    props;
  const detail = useScreeningSchool(listed.id as SchoolKey, {}, version);
  // A release can delete the version the list on screen was read from. Its records are gone then, so Retry reads the
  // list again, past the browser's copy, and the card follows the list onto the latest data.
  const retryRecord = () => {
    if (props.onRetryList && detail.isError && classifyFailure(detail.error) === "not_found") {
      readListsAfresh();
      props.onRetryList();
      return;
    }
    void detail.refetch();
  };
  const record = useMemo((): CopySchool | null => {
    if (!detail.data) return null;
    try {
      return schoolFromDetail(detail.data, rule);
    } catch (error) {
      console.error(error);
      return null;
    }
  }, [detail.data, rule]);
  const school: CopySchool | ListedSchool = record ?? listed;
  const [scroll, setScroll] = useState<HTMLDivElement | null>(null);
  const [Actions, setActions] = useState<ActionsComponent | null>(() => actionsLoaded);
  useEffect(() => {
    if (Actions) return;
    let live = true;
    const load = () =>
      void loadActions().then(
        (component) => live && setActions(() => component),
        (error: unknown) => console.error(error)
      );
    load();
    // Tried again, with this card open, when a connection that dropped them comes back.
    addEventListener("online", load);
    return () => {
      live = false;
      removeEventListener("online", load);
    };
  }, [Actions]);
  const scrolls = useOverflows(scroll);
  const card = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  // A new school starts at the top of the card.
  useEffect(() => {
    scroll?.scrollTo({ top: 0 });
  }, [scroll, listed.id]);
  // When the list steps aside for the card, the row that had focus goes with it, so the card takes focus: on its
  // heading, so the school's name is read first. Focus already in the card (its previous or next) stays where it is,
  // and so does focus in a guidance layer: a guide step that opened the card keeps its own title focused.
  useEffect(() => {
    if (!docked || card.current?.contains(document.activeElement)) return;
    if (document.activeElement?.closest("[data-guidance]")) return;
    heading.current?.focus({ preventScroll: true });
  }, [docked, listed.id]);

  const { LAYOUT, STRINGS, TERMS, HELP } = copy;
  const queued = listed.cohort === "queue";
  const name = copy.distinctName(listed, schools);
  const headline = copy.placeHeadline(school, rule);
  const tie = copy.segments.tieNote(school, rule, schools, "card");
  // The figure's setting: a status in words, a range of positions, or one position (a range whose ends meet included).
  const result = listed.results?.[rule] ?? null;
  const heroForm =
    queued || !/\d/.test(headline)
      ? "word"
      : listed.cohort === "interval" && result !== null && result.rank_best !== result.rank_worst
        ? "range"
        : "point";
  const heroLabel = queued
    ? TERMS.queue.label
    : LAYOUT.underRule(
        listed.cohort === "interval" ? TERMS.rank_range.label : TERMS.rank.label,
        copy.rulePlainName(rule)
      );

  const actions = Actions ? (
    <Actions
      copy={copy}
      rule={rule}
      listed={listed}
      record={record}
      name={name}
      place={{ headline, label: heroLabel, context: copy.placeContext(school, rule, { shortlist: 20 }) }}
      bands={props.bands}
      data={props.data}
      root={props.root}
      layer={props.layer}
    />
  ) : (
    // Holds the buttons' room while they load, so the card does not shift when they arrive.
    <div className={`${actionStyles.actions} ${actionStyles.pending}`} data-queue={queued} aria-hidden />
  );

  return (
    <aside
      ref={card}
      className={`${styles.panel} ${styles.card}`}
      data-slot="school-card"
      data-region="inspector"
      aria-label={name}
      aria-busy={stale || detail.isPending}
      data-stale={stale || undefined}
    >
      <div className={styles.cardBar}>
        {docked ? (
          <button type="button" className={styles.dockBack} onClick={onClose}>
            <ChevronLeft size={13} aria-hidden />
            {LAYOUT.orderedTab}
          </button>
        ) : (
          <span className={styles.eyebrow}>{queued ? STRINGS.notPlaced : LAYOUT.selectedSchool}</span>
        )}
        <button
          type="button"
          className={styles.iconButton}
          aria-label={LAYOUT.prevSchool}
          title={LAYOUT.prevSchool}
          disabled={position.index <= 0}
          onClick={() => onStep(-1)}
        >
          <ChevronLeft size={15} aria-hidden />
        </button>
        {/* No count of the list's rows: beside a rank, "14 of 22" reads as a second place that disagrees with it. */}
        {position.index < 0 ? <span className={styles.cardPos}>{LAYOUT.notInList}</span> : null}
        <button
          type="button"
          className={styles.iconButton}
          aria-label={LAYOUT.nextSchool}
          title={LAYOUT.nextSchool}
          disabled={position.index < 0 || position.index >= position.total - 1}
          onClick={() => onStep(1)}
        >
          <ChevronRight size={15} aria-hidden />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={HELP.close}
          title={HELP.close}
          data-testid="close-card"
          onClick={onClose}
        >
          <X size={15} aria-hidden />
        </button>
      </div>
      {/* Taller than the window leaves it, the card scrolls: then its body is a stop for the keyboard, named by the
          school, so the keyboard can scroll it to what is out of view. */}
      <div
        ref={setScroll}
        className={styles.cardScroll}
        data-region="card-body"
        role="region"
        aria-labelledby={headingId}
        tabIndex={scrolls ? 0 : undefined}
      >
        <header className={styles.cardHead}>
          <h2 id={headingId} ref={heading} className={styles.cardName} tabIndex={-1}>
            {name}
          </h2>
          <p className={styles.cardMeta}>{copy.locationLine(listed)}</p>
        </header>
        {methodLayer ? actions : null}
        {methodLayer ? (
          // The method layer states the place in its own form, so it waits for the record instead of showing the
          // plain place first and replacing it.
          record && detail.data ? (
            <>
              {methodLayer({ record, detail: detail.data })}
              {inList(record, rule) && (STRIPS_SHOWN_IN === "method details" || chartsCount(rule)) ? (
                <div className={strips.methodFoot} data-region="method-see-all">
                  {STRIPS_SHOWN_IN === "method details" ? (
                    <PartsCompared copy={copy} rule={rule} school={record} schools={schools} />
                  ) : null}
                  {chartsCount(rule) ? <SeeAmongAll copy={copy} id={record.id} /> : null}
                </div>
              ) : null}
            </>
          ) : (
            <CardPending
              failed={detail.isError || (detail.isSuccess && record === null)}
              copy={copy}
              retry={retryRecord}
            />
          )
        ) : (
          <>
            <div className={styles.hero} data-region="inspector-place" data-form={heroForm}>
              <div className={styles.heroFigure} data-testid="card-place">
                <PlaceText text={headline} />
              </div>
              <div className={styles.heroLabel}>
                <b>{heroLabel}</b>
                <span data-testid="card-context">
                  {copy.placeContext(school, rule, { shortlist: 20 })}
                  {tie ? (
                    <>
                      {" "}
                      <Sentence segments={tie} />
                    </>
                  ) : null}
                </span>
              </div>
            </div>
            {actions}
            {record === null ? (
              <CardPending
                failed={detail.isError || (detail.isSuccess && record === null)}
                copy={copy}
                retry={retryRecord}
              />
            ) : queued ? (
              <IncompleteRecord copy={copy} rule={rule} school={record} />
            ) : (
              <>
                <WhyItSitsHere copy={copy} rule={rule} school={record} schools={schools} />
                <InNumbers copy={copy} rule={rule} school={record} />
              </>
            )}
          </>
        )}
      </div>
      {/* On a narrow screen the card takes the list region, and with it the list's caveat: the card keeps it at its
          foot, outside the part that scrolls. Wider layouts show the caveat at the map's foot instead. */}
      <p className={styles.cardCaveat} data-region="card-caveat">
        {methodLayer ? copy.STRINGS.caveat : copy.STRINGS.caveatShort}
      </p>
    </aside>
  );
}

function CardPending({ failed, copy, retry }: { failed: boolean; copy: BoundCopy; retry: () => void }) {
  if (!failed) return <div className={styles.cardLoading} aria-hidden />;
  return (
    <div className={styles.cardFailed} role="alert">
      <p>{copy.LAYOUT.loadFailed}</p>
      <button type="button" className={styles.linkButton} onClick={() => retry()}>
        {copy.LAYOUT.retry}
      </button>
    </div>
  );
}

/**
 * Whether the charts of all schools count the list this rule orders. They draw the main rule's list only, so under
 * another rule a link would open charts that count other schools than the card's lines and strips do.
 */
const chartsCount = (rule: CopyRuleId) => rule === PRIMARY_RULE;

/**
 * The way from a card to the charts of all schools, with this school marked in every chart. A plain link in the same
 * tab: the card stays in this page's address and history, so Back returns to it. Shown only under the main rule
 * (`chartsCount`).
 */
function SeeAmongAll({ copy, id }: { copy: BoundCopy; id: string }) {
  return (
    <a
      className={`${styles.linkButton} ${strips.seeAll}`}
      href={`/explore?${new URLSearchParams({ school: id })}`}
      data-region="see-among-all"
    >
      <ChartColumn size={13} aria-hidden />
      {copy.LAYOUT.seeAmongAll}
    </a>
  );
}

/**
 * The method details' place for the strips, used only when `STRIPS_SHOWN_IN` moves them off the card: each part's
 * comparison line, as the card words it, with its strip beside it.
 */
function PartsCompared({
  copy,
  rule,
  school,
  schools,
}: {
  copy: BoundCopy;
  rule: CopyRuleId;
  school: CopySchool;
  schools: readonly CopySchool[];
}) {
  const { TERMS } = copy;
  const rows = NEED_KEYS.flatMap((key) => {
    const line = copy.partStanding(school, rule, key, schools);
    return line === null ? [] : [{ key, line, strip: partStrip(key, school, schools, rule) }];
  });
  if (rows.length === 0) return null;
  return (
    <div data-region="parts-compared">
      <span className={styles.eyebrow}>{TERMS.part_standing.label}</span>
      <dl className={strips.compared}>
        {rows.map(({ key, line, strip }) => (
          <div key={key}>
            <dt>{TERMS[TERM_OF[key]].label}</dt>
            <dd data-region="compared-line">
              {strip ? <PartStripFigure strip={strip} /> : null}
              {line}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function WhyItSitsHere({
  copy,
  rule,
  school,
  schools,
}: {
  copy: BoundCopy;
  rule: CopyRuleId;
  school: CopySchool;
  schools: readonly CopySchool[];
}) {
  const { LAYOUT, STRINGS, TERMS } = copy;
  const drivers = copy.topDrivers(school, rule);
  const why = whyBlocks<InputKey, (typeof drivers)[number]>(
    copy.reasonSentence(school, rule),
    drivers,
    NEED_KEYS
  );
  const equal = why.blocks.length ? copy.equalReasons(why.order) : null;
  const needValue = school.components.N;
  const persistence = copy.persistenceNote(school, rule);
  // The way to the charts of all schools is the school need box's last line, under the comparisons it widens; a card
  // without the box has it at the section's foot.
  const linkAfter = why.blocks.findIndex((block) => block.kind === "need");
  const seeAll = chartsCount(rule) ? <SeeAmongAll copy={copy} id={school.id} /> : null;
  return (
    <section className={styles.why} data-region="inspector-why" aria-label={LAYOUT.why}>
      <span className={`${styles.eyebrow} ${styles.eyebrowNavy}`}>{LAYOUT.why}</span>
      {why.lead ? <p className={styles.whyLead}>{why.lead}</p> : null}
      {why.blocks.map((block, index): ReactNode => {
        switch (block.kind) {
          case "text":
            return (
              <p key={index} className={styles.whyText}>
                {block.text}
              </p>
            );
          case "need":
            return (
              <div key={index} className={styles.needBox} data-region="need-box">
                <div className={styles.needHead}>
                  <span data-term="school_need">{TERMS.school_need.label}</span>
                  <b>{needValue === null ? STRINGS.cannotWorkOut : f3(needValue)}</b>
                </div>
                {/* Each part keeps its bar; in place of its value, a line says how its record compares with the
                    rest of the list, with the part's strip at its right. A part that is not one of the reasons says
                    its own record first, so the comparison has a figure to start from. The value itself is in the
                    method details. */}
                <ul className={styles.needParts}>
                  {block.parts.map((part) => {
                    const key = part.key as NeedKey;
                    const value = school.need_parts?.[NEED_FIELD[key]] ?? null;
                    const standing = value === null ? null : copy.partStanding(school, rule, key, schools);
                    // Only beside a line: with no line there is nothing for the strip to show.
                    const strip =
                      standing !== null && STRIPS_SHOWN_IN === "card"
                        ? partStrip(key, school, schools, rule)
                        : null;
                    return (
                      <li key={key} data-on={part.n !== null || undefined}>
                        <span className={styles.reasonN}>{part.n ?? ""}</span>
                        <span className={styles.needLabel} data-term={TERM_OF[key]}>
                          {TERMS[TERM_OF[key]].label}
                        </span>
                        <Bar value={value} />
                        {part.sentence ? <span className={styles.needSentence}>{part.sentence}</span> : null}
                        {value === null ? (
                          <span className={styles.needStanding}>{STRINGS.notRecorded}</span>
                        ) : standing ? (
                          <span className={styles.needStanding} data-region="need-standing">
                            {strip ? <PartStripFigure strip={strip} /> : null}
                            {part.sentence ? null : (
                              <span className={styles.needOwn} data-region="need-own">
                                {copy.partOwnSentence(school, key)}{" "}
                              </span>
                            )}
                            {standing}
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                {index === linkAfter ? (
                  <div className={strips.needFoot} data-region="need-foot">
                    {seeAll}
                  </div>
                ) : null}
              </div>
            );
          case "reason":
            return (
              <div key={index} className={styles.reason}>
                <span className={styles.reasonN}>{block.n}</span>
                <div>
                  <span className={styles.reasonLabel} data-term={TERM_OF[block.key]}>
                    {TERMS[TERM_OF[block.key]].label}
                  </span>
                  {block.sentence}
                </div>
              </div>
            );
        }
      })}
      {/* The numbers follow the reading order; this says which reasons add exactly the same. */}
      {equal ? (
        <p className={styles.whyText} data-region="equal-reasons">
          {equal}
        </p>
      ) : null}
      {/* The paper's flag, under each rule the test ran for in that rule's words; near the line only by its own band. */}
      {persistence.length ? (
        <p className={styles.flag} data-region="persistent-flag">
          {persistence.join(" ")}
        </p>
      ) : null}
      {school.cohort === "interval" ? null : (
        <p className={styles.record} data-region="inspector-record">
          {copy.missingSentence(school, rule)}
        </p>
      )}
      {linkAfter < 0 ? seeAll : null}
    </section>
  );
}

/** The inputs whose location-data status the card can word: the ones it shows a row for. */
const isSourced = (key: InputKey): key is "reach" | "air" | "emissions" | "land" =>
  key === "reach" || key === "air" || key === "emissions" || key === "land";

function InNumbers({ copy, rule, school }: { copy: BoundCopy; rule: CopyRuleId; school: CopySchool }) {
  const { LAYOUT, STRINGS, TERMS } = copy;
  const contrib = copy.contributions(school, rule);
  if (!contrib) return null;
  const needFirst = isNeedFirst(rule);
  const known = Object.values(contrib).filter((v): v is number => typeof v === "number");
  const needSum = NEED_KEYS.reduce((total, key) => total + (contrib[key] ?? 0), 0);
  const scale = Math.max(...known, needFirst ? 1 : 0.06);
  const own = school.results?.[rule];
  const range = scoreRangeOf(own);

  const row = (key: InputKey, part: boolean) => {
    // Under "Parts of school need" the number is the part's own value, so the part keeps its own name. Every other
    // row says it is what the input adds to the score, so it is not taken for the input's own value.
    const plainName = TERMS[TERM_OF[key]].label;
    const label = NEED_KEYS.includes(key as NeedKey)
      ? needFirst
        ? plainName
        : LAYOUT.partAdds(plainName)
      : LAYOUT.addedBy(plainName);
    if (key === "urgency" && !copy.ruleUsesUrgency(rule)) {
      return (
        <div key={key} className={`${styles.numRow} ${styles.numNote}`}>
          <span className={styles.numLabel}>{label}</span>
          <span className={styles.numFull}>{copy.urgencyNote(rule)}</span>
        </div>
      );
    }
    if (!(key in contrib)) return null;
    const value = contrib[key] ?? null;
    const kind = value === null ? copy.missingValueKind(school, key) : "recorded";
    return (
      <div
        key={key}
        className={`${styles.numRow} ${part ? styles.numPart : ""}`}
        data-missing={value === null || undefined}
      >
        <span className={styles.numLabel}>{label}</span>
        <Bar value={value} max={scale} width={64} />
        {value === null ? (
          <>
            <span className={styles.numMissing}>{kindLabel(copy, kind) ?? STRINGS.notRecorded}</span>
            <span className={styles.numFull}>{copy.missingValueNote(school, key)}</span>
          </>
        ) : (
          <>
            <span className={styles.numValue}>{f3(value)}</span>
            {/* The location data looked and found none, such as no emission source within 10 km: a finding,
                said once here so the 0 is not read as a blank. */}
            {isSourced(key) && school.statuses?.[key] === "none_found" ? (
              <span className={styles.numFull} data-region="none-found">
                {copy.inputSentence(school, key)}
              </span>
            ) : null}
          </>
        )}
      </div>
    );
  };

  const total = needFirst ? school.components.N : (own?.score_point ?? null);
  const totalText =
    total !== null
      ? f3(total)
      : range
        ? range[0] === range[1]
          ? f3(range[0])
          : LAYOUT.valueRange(f3(range[0]), f3(range[1]))
        : null;

  return (
    <section className={styles.numbers} data-region="inspector-breakdown" aria-label={LAYOUT.numbers}>
      <span className={styles.eyebrow}>{LAYOUT.numbers}</span>
      <div className={styles.numTotal}>
        <span data-term={needFirst ? "school_need" : "score"}>
          {needFirst ? TERMS.school_need.label : TERMS.score.label}
        </span>
        {totalText ? <b>{totalText}</b> : null}
      </div>
      <p className={styles.numNoteText}>{needFirst ? STRINGS.schoolNeedDefinition : TERMS.score.line}</p>
      <div className={styles.numSub}>{needFirst ? LAYOUT.needParts : LAYOUT.adds}</div>
      <div className={styles.numTable}>
        {needFirst ? null : (
          <div className={`${styles.numRow} ${styles.numHead}`}>
            <span className={styles.numLabel}>{LAYOUT.addedBy(TERMS.school_need.label)}</span>
            <Bar value={needSum} max={Math.max(scale, needSum)} width={64} />
            <span className={styles.numValue}>{f3(needSum)}</span>
          </div>
        )}
        {NEED_KEYS.map((key) => row(key, !needFirst))}
        {needFirst ? null : OTHER_KEYS.map((key) => row(key, false))}
      </div>
      <p className={styles.numNoteText} data-region="score-note">
        {STRINGS.scoreNote}
      </p>
      {needFirst ? null : <p className={styles.numNoteText}>{STRINGS.separateMeasures}</p>}
    </section>
  );
}

/** The card of a school with an incomplete record: what is missing first, then what the record says, part by part. */
function IncompleteRecord({ copy, rule, school }: { copy: BoundCopy; rule: CopyRuleId; school: CopySchool }) {
  const { LAYOUT, TERMS } = copy;
  const sentences = copy.missingSentences(school, rule);
  const tag = (kind: MissingValueKind) => {
    const label = kindLabel(copy, kind);
    return label ? <span className={styles.kindTag}>{label}</span> : null;
  };
  return (
    <>
      <section
        className={`${styles.why} ${styles.whyGrey}`}
        data-region="inspector-why"
        aria-label={LAYOUT.whatMissing}
      >
        <span className={styles.eyebrow}>{LAYOUT.whatMissing}</span>
        <span className={styles.chipsBig} data-region="queue-missing">
          {copy.missingLabels(school).map((label) => (
            <span key={label} className={styles.chip}>
              {label}
            </span>
          ))}
        </span>
        {/* The last two sentences say what the place context above already says. */}
        <p className={styles.whyLead}>{sentences.slice(0, -2).join(" ")}</p>
      </section>
      <section className={styles.numbers} data-region="inspector-record" aria-label={LAYOUT.recordSays}>
        <span className={styles.eyebrow}>{LAYOUT.recordSays}</span>
        <ul className={styles.facts}>
          <li>
            <span className={styles.factLabel}>
              {TERMS.school_need.label}
              {tag(copy.missingValueKind(school, "need"))}
            </span>
            {copy.missingValueNote(school, "need")}
          </li>
          {NEED_KEYS.map((key) => {
            const kind = copy.missingValueKind(school, key);
            return (
              <li key={key}>
                <span className={styles.factLabel}>
                  {TERMS[TERM_OF[key]].label}
                  {tag(kind)}
                </span>
                {kind === "recorded" ? copy.inputSentence(school, key) : copy.missingValueNote(school, key)}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
