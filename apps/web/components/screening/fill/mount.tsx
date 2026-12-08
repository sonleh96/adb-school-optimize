"use client";

/**
 * Where the panel that completes or adds a school meets the workspace: the button on the map, the link in the head of
 * the schools not in the list yet, and the card's slot. This loads with the row of links, after the first screen; the
 * panel, its words, its styles and its sums load when someone opens it. The panel's state is the workspace's (`fill` and
 * `school`), so Back, a link and a click land on the same screen.
 */
import { ChevronLeft, PencilLine, X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import type { BoundCopy } from "@/lib/screening/copy";
import { FILL_LABELS } from "@/lib/screening/copy/fill-labels";

import { once, useChunk } from "../method/mounts";
import base from "../screening.module.css";
import { useWorkspaceStore } from "../WorkspaceProvider";
import css from "./mount.module.css";

const loadPanel = once(() => import("./FillPanel"));
const preload = () => void loadPanel().catch(() => undefined);

/** What opened the panel, so closing it can hand the keyboard back. */
let opener: Element | null = null;

/** On the map: opens the panel on its first view, from anywhere; pressed there, it closes the panel. */
export function FillButton({ ready, open }: { ready: boolean; open: boolean }) {
  const store = useWorkspaceStore();
  return (
    <button
      type="button"
      className={css.open}
      data-region="fill-open"
      disabled={!ready}
      aria-expanded={open}
      onPointerEnter={preload}
      onFocus={preload}
      onClick={(event) => {
        opener = event.currentTarget;
        const { fill, school } = store.snapshot();
        store.setState({ school: null, fill: fill === "open" && !school ? null : "open" });
      }}
    >
      <PencilLine size={15} aria-hidden />
      {FILL_LABELS.open}
    </button>
  );
}

export function FillLink() {
  const store = useWorkspaceStore();
  return (
    <button
      type="button"
      className={base.moreLink}
      data-region="fill-queue"
      onPointerEnter={preload}
      onClick={(event) => {
        opener = event.currentTarget;
        store.setState({ school: null, fill: "open" });
      }}
    >
      {FILL_LABELS.queue}
    </button>
  );
}

/** The card's frame, with the panel's content. `back` leads to the panel's first view, or to the list that stepped aside. */
export function FillFrame({
  copy,
  docked,
  back,
  foot,
  children,
}: {
  copy: BoundCopy;
  docked: boolean;
  back?: { label: string; onClick: () => void };
  foot?: string;
  children: ReactNode;
}) {
  const store = useWorkspaceStore();
  const close = () => store.setState({ fill: null });
  const to = back ?? (docked ? { label: copy.LAYOUT.orderedTab, onClick: close } : null);
  return (
    <aside
      className={`${base.panel} ${base.card}`}
      data-slot="fill-panel"
      data-region="inspector"
      aria-label={FILL_LABELS.open}
    >
      <div className={base.cardBar}>
        {to ? (
          <button type="button" className={base.dockBack} onClick={to.onClick} data-region="fill-back">
            <ChevronLeft size={13} aria-hidden />
            {to.label}
          </button>
        ) : (
          <span className={base.eyebrow} />
        )}
        <button
          type="button"
          className={base.iconButton}
          aria-label={copy.HELP.close}
          title={copy.HELP.close}
          data-testid="close-fill"
          onClick={close}
        >
          <X size={15} aria-hidden />
        </button>
      </div>
      <div className={base.cardScroll}>{children}</div>
      {foot ? <p className={css.foot}>{foot}</p> : null}
    </aside>
  );
}

/**
 * The panel in the card's slot, or its loading line, or a way to ask again when its chunk did not arrive. However it
 * closes (its own button, Escape, Back), a keyboard it leaves with nowhere to be goes to the card under it, on the button
 * that opens the panel again, or else to what opened it.
 */
export function FillSlot({
  copy,
  docked,
  onNotify,
}: {
  copy: BoundCopy;
  docked: boolean;
  onNotify: (message: string) => void;
}) {
  const { mod, failed, load } = useChunk(loadPanel, true);
  const slot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = slot.current?.parentElement;
    return () => {
      requestAnimationFrame(() => {
        const now = document.activeElement;
        const card = root?.querySelector('[data-slot="school-card"]');
        // A card that replaced the list takes the keyboard to its heading; the button there is nearer the way back.
        if (now && now !== document.body && !card?.contains(now)) return;
        const target =
          card?.querySelector('[data-region="fill-record"]') ??
          card?.querySelector("h2") ??
          (opener?.isConnected ? opener : root?.querySelector('[data-region="fill-open"]'));
        (target as HTMLElement | null | undefined)?.focus({ preventScroll: true });
      });
    };
  }, []);
  return (
    <div ref={slot} className={css.slot}>
      {mod ? (
        <mod.FillPanel copy={copy} docked={docked} onNotify={onNotify} />
      ) : (
        <FillFrame copy={copy} docked={docked}>
          {failed ? (
            <div className={base.fullState} role="alert">
              <p>{copy.LAYOUT.loadFailed}</p>
              <button type="button" className={base.retryButton} onClick={load}>
                {copy.LAYOUT.retry}
              </button>
            </div>
          ) : (
            <p className={base.state} role="status">
              {copy.LAYOUT.loading}
            </p>
          )}
        </FillFrame>
      )}
    </div>
  );
}
