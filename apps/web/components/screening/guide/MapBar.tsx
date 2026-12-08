"use client";

import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";

import { useWorkspaceState } from "../WorkspaceProvider";
import { AFTER_BAR, BELOW_ACTIONS, HINT_TOP, type MapBarClasses } from "./GuidanceLayer";
import { useLayers } from "./GuidanceProvider";
import styles from "./guide.module.css";
import type { GuideData } from "./types";

/** The bar's distance from the window's edge, in px. */
const GAP = 16;

/**
 * The bar over the map, which holds only the method details' Map layers. It loads with them: without them there is no
 * bar, and `ClearOfActions` keeps the hint and the zoom buttons clear.
 */
export function MapBar({
  root,
  data,
  items,
}: {
  root: HTMLElement | null;
  data: GuideData;
  items: ((classes: MapBarClasses) => ReactNode) | null;
}) {
  const { state } = useLayers();

  const bar = useRef<HTMLDivElement>(null);

  // When the bar would touch the actions it steps down below them (two rows of them when the rail leaves the map
  // narrow); when it would then touch the card, its buttons keep only their icons. Their names stay in aria-label
  // and title. The hint under the actions steps below the bar when the bar would touch it. Where the bar and the hint
  // sit goes on the root (`--bar-top`, `--hint-top`), so the zoom buttons follow the bar.
  const full = useRef(0);
  const { school, fill } = useWorkspaceState();
  const more = items !== null;
  useLayoutEffect(() => {
    const element = bar.current;
    if (!element || !root) return;
    // What the bar holds may have changed, so its full width is measured again before the check.
    element.removeAttribute("data-bar-tight");
    element.removeAttribute("data-bar-icons");
    const check = () => {
      if (!element.hasAttribute("data-bar-tight")) full.current = element.offsetWidth;
      const box = root.getBoundingClientRect();
      const top = box.top;
      const left = element.getBoundingClientRect().left;
      const right = left + full.current + 8;
      // Even a row down, the bar with its names would pass the window's edge (a wide column beside the rail): every
      // button keeps only its icon, as in the compact layout.
      const icons = right > box.right - GAP;
      const actions = root.querySelector('[data-region="actions"]')?.getBoundingClientRect();
      const shown = !!actions && actions.width > 0;
      // A row down, the bar meets the card, or the hint that holds the card's place.
      const below = ['[data-region="inspector"]', '[data-region="slot-hint"]']
        .map((selector) => root.querySelector(selector)?.getBoundingClientRect())
        .filter((box): box is DOMRect => !!box && box.width > 0);
      const stack = shown && right > actions.left;
      const squeeze = stack && below.some((box) => right > box.left);
      for (const node of [element, root]) {
        node.toggleAttribute("data-bar-stack", stack);
        node.toggleAttribute("data-bar-tight", squeeze || icons || data.mode === "compact");
      }
      element.toggleAttribute("data-bar-icons", icons);
      // One row of actions ends 50 px down, so the stepped-down bar and the hint sit at 64 px, as specified; a second
      // row of actions moves both down with it.
      const underActions = shown ? Math.round(actions.bottom - top) + BELOW_ACTIONS : HINT_TOP;
      const barTop = stack ? underActions : GAP;
      const barBottom = barTop + element.offsetHeight;
      const hint = root.querySelector('[data-region="slot-hint"]')?.getBoundingClientRect();
      const hintMeetsBar =
        !!hint &&
        hint.width > 0 &&
        right > hint.left &&
        left < hint.right &&
        barTop < underActions + hint.height &&
        barBottom > underActions;
      root.style.setProperty("--bar-top", `${barTop}px`);
      root.style.setProperty("--actions-under", `${underActions}px`);
      root.style.setProperty("--hint-top", `${hintMeetsBar ? barBottom + AFTER_BAR : underActions}px`);
    };
    check();
    // The card and the slot hint come and go with the selection; check again once they have.
    let frame = requestAnimationFrame(check);
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(check);
    });
    observer.observe(root);
    // The bar widens on its own ("Explaining this screen" in help mode), the actions wrap to a second row, and the
    // hint rewraps, all without the root changing size.
    observer.observe(element);
    for (const selector of ['[data-region="actions"]', '[data-region="slot-hint"]']) {
      const part = root.querySelector(selector);
      if (part) observer.observe(part);
    }
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [root, data.mode, data.ready, state.rail.kind, state.gloss.open, school, fill, more]);
  // The bar marks the root while it shows; without it (no method details, or the narrow layout) its marks go.
  useEffect(() => {
    root?.setAttribute("data-mapbar", "");
    return () => {
      root?.removeAttribute("data-mapbar");
      root?.removeAttribute("data-bar-stack");
      root?.removeAttribute("data-bar-tight");
      root?.style.removeProperty("--bar-top");
      root?.style.removeProperty("--hint-top");
      root?.style.removeProperty("--actions-under");
    };
  }, [root]);

  return (
    <div
      ref={bar}
      className={styles.mapbar}
      role="toolbar"
      aria-label={SHEET.mapbarAria}
      data-region="mapbar"
    >
      {items?.({ button: `${styles.barButton} ${styles.squeezable}`, label: styles.barLabel })}
    </div>
  );
}
import { SHEET } from "@/lib/screening/copy/sheet-words";
