"use client";

/**
 * The card's slot while the panel that completes or adds a school has it. It is in the workspace's first load, unlike
 * everything in it: a reader who asked for the panel sees its frame at once, with a loading line, a way to ask again and
 * a way out, however slow the connection is and whatever else did not arrive.
 */
import { ChevronLeft, X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import type { BoundCopy } from "@/lib/screening/copy";

import { once, useChunk } from "../method/mounts";
import base from "../screening.module.css";
import { useWorkspaceStore } from "../WorkspaceProvider";

export const loadPanel = once(() => import("./FillPanel"));

/** What opened the panel, so closing it can hand the keyboard back. */
export const opened: { from: Element | null } = { from: null };

/** The card's frame, with the panel's content. `back` leads to the panel's first view, or to the list that stepped aside. */
export function FillFrame({
  copy,
  docked,
  back,
  label,
  foot,
  children,
}: {
  copy: BoundCopy;
  docked: boolean;
  back?: { label: string; onClick: () => void };
  label: string;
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
      aria-label={label}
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
      {foot ? <p className={base.fillFoot}>{foot}</p> : null}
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
  narrow,
  onNotify,
}: {
  copy: BoundCopy;
  docked: boolean;
  /** The narrow layout, where the map shows only when the reader chose it. */
  narrow: boolean;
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
          (opened.from?.isConnected ? opened.from : root?.querySelector('[data-region="fill-open"]'));
        (target as HTMLElement | null | undefined)?.focus({ preventScroll: true });
      });
    };
  }, []);
  return (
    <div ref={slot} style={{ display: "contents" }}>
      {mod ? (
        <mod.FillPanel copy={copy} docked={docked} narrow={narrow} onNotify={onNotify} />
      ) : (
        <FillFrame copy={copy} docked={docked} label={copy.LAYOUT.loading}>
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
