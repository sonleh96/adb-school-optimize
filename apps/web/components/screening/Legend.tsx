"use client";

import { ChevronUp } from "lucide-react";
import { useId, useState } from "react";

import { type BoundCopy, type CopyRuleId, formatCount } from "@/lib/screening/copy";
import { KEY_MARKS } from "@/lib/screening/copy/key";
import { type MarkCounts, RAMP_HEX } from "@/lib/screening/marks";
import type { Band } from "@/lib/screening/workspace/bands";

import styles from "./screening.module.css";
import { useOverflows } from "./useOverflows";

/** The three marks, drawn as the map draws them. */
function Mark({ kind }: { kind: "dot" | "range" | "ring" }) {
  return <span className={styles.keyMark} data-mark={kind} aria-hidden />;
}

/** The number on each of the map's first ten dots, as the map draws it: a "1" on the darkest blue. */
function NumberMark() {
  return (
    <span className={styles.keyNumber} style={{ background: RAMP_HEX[0] }} aria-hidden>
      1
    </span>
  );
}

/** What the find control holds, for the key's total: nothing, a province or district, or a name. */
export type KeyScope = { kind: "all" } | { kind: "place"; where: string } | { kind: "search" };

/** How many schools carry a mark, and the same number with its noun for a screen reader. */
function Count({ n }: { n: number }) {
  return (
    <span className={styles.keyCount} data-count={n}>
      {formatCount(n)}
      <span className={styles.keyCountWord}> {KEY_MARKS.countWord(n)}</span>
    </span>
  );
}

/**
 * The map's key. It starts as one line: the colour strip from the first place to the last, and the three marks with a
 * few words each. "What the map shows" opens the full key above it: which rule the places belong to, the place bands
 * from the data, and what each mark means with how many schools carry it. A mark no school in the list carries is left
 * out, as the short key leaves out the range then. While the find control holds a choice, the map still draws the
 * other schools faint, so the key keeps naming every mark the list carries and counts only the chosen schools, 0
 * included. The counts add up to the total under them: the list header's total with nothing chosen, "5 of 25" with a
 * choice. The words are the copy's.
 */
export function Legend({
  copy,
  rule,
  bands,
  ranged,
  counts,
  carried,
  all,
  scope,
  stacked,
  stale,
  open,
  onToggle,
}: {
  copy: BoundCopy;
  rule: CopyRuleId | null;
  bands: readonly Band[];
  /** How many schools in the list show a range: the strip leaves them out, and the full key says so. */
  ranged: number;
  /** The marks the schools the find control leaves carry, every school's when it holds nothing. */
  counts: MarkCounts;
  /** The marks every school in the list carries: a mark with none here is left out of the key. */
  carried: MarkCounts;
  /** Every school under the rule: the list header's total. */
  all: number;
  scope: KeyScope;
  stacked: boolean;
  stale: boolean;
  /** The full key is open. The workspace holds it, so the key keeps it when the narrow Map view moves it in the page. */
  open: boolean;
  onToggle: () => void;
}) {
  const body = useId();
  const heading = useId();
  const marksHeading = useId();
  const [bodyElement, setBodyElement] = useState<HTMLDivElement | null>(null);
  const scrolls = useOverflows(bodyElement);
  const { LAYOUT, TERMS } = copy;
  const title = rule ? LAYOUT.underRule(TERMS.rank.label, copy.rulePlainName(rule)) : TERMS.rank.label;
  const label = (band: Band) =>
    band.lo === band.hi
      ? copy.ordinal(band.lo)
      : LAYOUT.placeRange(copy.ordinal(band.lo), copy.ordinal(band.hi));
  const shown = counts.numbered + counts.dot + counts.range + counts.incomplete;
  const marksTitle =
    scope.kind === "all"
      ? KEY_MARKS.heading
      : scope.kind === "place"
        ? KEY_MARKS.headingIn(scope.where)
        : KEY_MARKS.headingMatching;
  const marks = [
    {
      region: "legend-number",
      mark: <NumberMark />,
      name: LAYOUT.keyNumbers,
      term: undefined,
      line: KEY_MARKS.numbered,
      kind: "numbered",
    },
    {
      region: "legend-point",
      mark: <Mark kind="dot" />,
      name: LAYOUT.keyDot,
      term: "mark_dot",
      line: KEY_MARKS.dot,
      kind: "dot",
    },
    {
      region: "legend-range",
      mark: <Mark kind="range" />,
      name: LAYOUT.keyRange,
      term: "mark_range",
      line: KEY_MARKS.range,
      kind: "range",
    },
    {
      region: "legend-queue",
      mark: <Mark kind="ring" />,
      name: LAYOUT.keyRing,
      term: "mark_ring",
      line: KEY_MARKS.ring,
      kind: "incomplete",
    },
  ] as const;
  const totalLabel =
    scope.kind === "all"
      ? KEY_MARKS.all
      : scope.kind === "place"
        ? KEY_MARKS.inPlace(scope.where)
        : KEY_MARKS.matching;
  const first = bands[0];
  const last = bands[bands.length - 1];

  return (
    <section
      className={`${styles.panel} ${styles.legend}`}
      data-slot="legend"
      data-region="legend"
      data-open={open || undefined}
      data-stacked={stacked || undefined}
      aria-label={LAYOUT.legendAria}
      aria-busy={stale}
      data-stale={stale || undefined}
    >
      {open ? (
        // On a phone the open key can be taller than the band leaves it and scrolls, so it is then a named stop for
        // the keyboard, which can scroll it to what is out of view. Beside the map on a wide screen it fits, and is
        // no stop at all.
        <div
          ref={setBodyElement}
          id={body}
          className={styles.legendBody}
          role="region"
          aria-labelledby={heading}
          tabIndex={scrolls ? 0 : undefined}
        >
          <p id={heading} className={styles.legendTitle} data-testid="legend-rule" data-term="rank">
            {title}
          </p>
          {bands.length > 0 ? (
            <ol
              className={styles.ramp}
              style={{ gridTemplateColumns: `repeat(${bands.length}, minmax(0, 88px))` }}
            >
              {bands.map((band, index) => (
                <li key={band.lo}>
                  <i style={{ background: RAMP_HEX[index] }} />
                  <span>{label(band)}</span>
                </li>
              ))}
            </ol>
          ) : null}
          {last ? (
            <p className={styles.rampNote} data-region="legend-ramp-note">
              {LAYOUT.keyRampNote(last.hi, ranged)}
            </p>
          ) : null}
          <p id={marksHeading} className={styles.keysHeading} data-region="legend-marks-heading">
            {marksTitle}
          </p>
          <ul className={styles.keys} aria-labelledby={marksHeading}>
            {marks
              .filter(({ kind }) => carried[kind] > 0)
              .map(({ region, mark, name, term, line, kind }) => (
                <li key={region} data-region={region}>
                  {mark}
                  <span>
                    <b data-term={term}>{name}</b>
                    <small>{line}</small>
                  </span>
                  <Count n={counts[kind]} />
                </li>
              ))}
          </ul>
          <p className={styles.keyTotal} data-region="legend-total">
            <span>{totalLabel}</span>
            <span className={styles.keyCount} data-count={shown}>
              {scope.kind === "all" ? formatCount(all) : KEY_MARKS.ofAll(shown, all)}
            </span>
          </p>
          {counts.unmapped > 0 ? (
            <p className={styles.rampNote} data-region="legend-unmapped">
              {KEY_MARKS.unmapped(counts.unmapped)}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className={styles.keyLine}>
        {first && last && !open ? (
          <span
            className={styles.miniRamp}
            data-term="rank"
            role="img"
            aria-label={LAYOUT.keyRamp(copy.ordinal(first.lo), copy.ordinal(last.hi), last.hi)}
          >
            <span className={styles.miniSwatches} aria-hidden>
              {bands.map((band, index) => (
                <i key={band.lo} style={{ background: RAMP_HEX[index] }} />
              ))}
            </span>
            {/* In words, not ranks: the strip ends at the last school with one rank, before the list's count. */}
            <span>{LAYOUT.keyStrip}</span>
          </span>
        ) : null}
        {open ? null : (
          <ul className={styles.keysShort}>
            <li data-region="legend-number">
              <NumberMark />
              <span>{LAYOUT.keyNumbers}</span>
            </li>
            <li data-region="legend-point">
              <Mark kind="dot" />
              <span data-term="mark_dot">{LAYOUT.keyDot}</span>
            </li>
            {ranged > 0 ? (
              <li data-region="legend-range">
                <Mark kind="range" />
                <span data-term="mark_range">{LAYOUT.keyRange}</span>
              </li>
            ) : null}
            <li data-region="legend-queue">
              <Mark kind="ring" />
              <span data-term="mark_ring">{LAYOUT.keyRing}</span>
            </li>
          </ul>
        )}
        <button
          type="button"
          className={styles.keyToggle}
          data-region="key-toggle"
          // A disclosure: one name, its state in aria-expanded and in the chevron.
          aria-expanded={open}
          aria-controls={open ? body : undefined}
          onClick={onToggle}
        >
          {LAYOUT.keyMore}
          <ChevronUp size={12} aria-hidden data-open={open || undefined} />
        </button>
      </div>
    </section>
  );
}
