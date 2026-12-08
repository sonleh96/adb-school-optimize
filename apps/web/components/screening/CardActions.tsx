"use client";

import { Flag, PencilLine, Printer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";

import type { BoundCopy, CopyRuleId, CopySchool, ListedSchool } from "@/lib/screening/copy";
import { CARD_ACTION_LABELS } from "@/lib/screening/copy/card-action-labels";
import { FILL_LABELS } from "@/lib/screening/copy/fill-labels";
import { isNeedGate } from "@/lib/screening/copy/gates";
import type { Band } from "@/lib/screening/workspace/bands";

import { useWorkspaceStore } from "./WorkspaceProvider";
import css from "./card-actions.module.css";

/** Loads a chunk once; a failed load is tried again on the next call. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () =>
    (pending ??= load().catch((error: unknown) => {
      pending = null;
      throw error;
    }));
}
// The printed page and the sheet, with its dialog library, load apart from the list, as the export sheet does
// (method/mounts.tsx), so the first load of the list stays inside its budget. The page starts loading when a card
// opens, so it is there before the reader presses Print; the sheet loads at the pointer or the press.
const loadPage = once(() => import("./SchoolPage"));
const loadSheet = once(() => import("./RecordSheet"));
type PageComponent = Awaited<ReturnType<typeof loadPage>>["SchoolPage"];
type SheetComponent = Awaited<ReturnType<typeof loadSheet>>["RecordSheet"];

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

export interface CardActionsProps {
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

/**
 * The card's actions: print the school on one page, and say its record is wrong in the reader's own email. A record to
 * verify that is held back by a detail of school need has one before them: fill the details in, and see the rank.
 */
export function CardActions(props: CardActionsProps) {
  const { copy, record, data } = props;
  const store = useWorkspaceStore();
  const fillable =
    record?.cohort === "queue" &&
    record.gate_failures.some((gate) => isNeedGate(gate) || gate === "negative_stock_value");
  const [printing, setPrinting] = useState(false);
  const [page, setPage] = useState<PageComponent | null>(null);
  const [sheet, setSheet] = useState<SheetComponent | null>(null);
  const [reporting, setReporting] = useState(false);
  const reportButton = useRef<HTMLButtonElement>(null);
  // The page joins the document before the browser lays out the printout, and print is called from the click itself,
  // so browsers that allow it only in a reader's gesture still print. A phone's print does not wait for the preview,
  // and may say the print is done before it has laid out the page, so the page leaves only at the reader's next tap or
  // key after that, and then the browser's own Print prints the list again.
  // If the page has not arrived yet, print waits for it, then prints, but only while the card is still open on the
  // school the reader pressed Print for; more presses while it waits add nothing.
  const mounted = useRef(true);
  const shown = useRef<string | null>(null);
  const waiting = useRef(false);
  useEffect(() => {
    shown.current = record?.id ?? null;
  }, [record]);
  const print = () => {
    if (page) {
      flushSync(() => setPrinting(true));
      window.print();
      return;
    }
    if (waiting.current) return;
    waiting.current = true;
    const pressed = record?.id ?? null;
    void loadPage().then(
      (mod) => {
        waiting.current = false;
        if (!mounted.current) return;
        if (shown.current !== pressed) {
          setPage(() => mod.SchoolPage);
          return;
        }
        flushSync(() => {
          setPage(() => mod.SchoolPage);
          setPrinting(true);
        });
        window.print();
      },
      (error: unknown) => {
        waiting.current = false;
        console.error(error);
      }
    );
  };
  useEffect(() => {
    mounted.current = true;
    loadPage().then(
      (mod) => mounted.current && setPage(() => mod.SchoolPage),
      () => undefined
    );
    return () => {
      mounted.current = false;
    };
  }, []);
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
  // A load that did not arrive is tried again at the next press.
  const report = () => {
    void loadSheet().then(
      (mod) => {
        setSheet(() => mod.RecordSheet);
        setReporting(true);
      },
      (error: unknown) => console.error(error)
    );
  };
  // The sheet leaves the page as it closes, so focus goes back to the button that opened it, as the export sheet's does.
  const closeSheet = () => {
    setReporting(false);
    requestAnimationFrame(() => reportButton.current?.focus({ preventScroll: true }));
  };
  const Page = page;
  const Sheet = sheet;
  return (
    <div className={css.actions} data-region="card-actions">
      {fillable ? (
        <button
          type="button"
          className={`${css.action} ${css.fill}`}
          onClick={() => store.setState({ fill: "open" })}
          data-region="fill-record"
        >
          <PencilLine size={15} aria-hidden />
          {FILL_LABELS.record}
        </button>
      ) : null}
      <button
        type="button"
        className={css.action}
        disabled={!ready}
        onClick={print}
        data-testid="print-school"
      >
        <Printer size={14} aria-hidden />
        {CARD_ACTION_LABELS.print}
      </button>
      <button
        type="button"
        className={css.action}
        disabled={!ready}
        ref={reportButton}
        onPointerEnter={() => void loadSheet().catch(() => undefined)}
        onClick={report}
        data-testid="record-wrong"
      >
        <Flag size={14} aria-hidden />
        {CARD_ACTION_LABELS.report}
      </button>
      {printing && ready && Page && props.root
        ? createPortal(<Page {...props} record={record} data={data} />, props.root)
        : null}
      {reporting && ready && Sheet ? (
        <Sheet
          copy={copy}
          school={record}
          name={props.name}
          data={data}
          layer={props.layer}
          onClose={closeSheet}
        />
      ) : null}
    </div>
  );
}
