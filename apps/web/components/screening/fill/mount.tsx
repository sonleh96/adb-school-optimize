"use client";

/**
 * The ways in to the panel that completes or adds a school: the button on the map, and the link in the head of the
 * schools not in the list yet. They load with the row of links, after the first screen. The panel's state is the
 * workspace's (`fill` and `school`), so Back, a link and a click land on the same screen, and its place (`slot.tsx`) needs
 * neither of these.
 */
import { PencilLine } from "lucide-react";

import { FILL_LABELS } from "@/lib/screening/copy/fill-labels";

import base from "../screening.module.css";
import { useWorkspaceStore } from "../WorkspaceProvider";
import css from "./mount.module.css";
import { loadPanel, opened } from "./slot";

const preload = () => void loadPanel().catch(() => undefined);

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
        opened.from = event.currentTarget;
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
        opened.from = event.currentTarget;
        store.setState({ school: null, fill: "open" });
      }}
    >
      {FILL_LABELS.queue}
    </button>
  );
}
