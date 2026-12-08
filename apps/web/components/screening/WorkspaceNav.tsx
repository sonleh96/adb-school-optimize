"use client";

import { ChartColumn, House, ListChecks } from "lucide-react";

import type { BoundCopy } from "@/lib/screening/copy";
import { WORKSPACE_NAV } from "@/lib/screening/copy/workspace-nav";

/**
 * The row at the head of the list, on every screen: the homepage, the charts page, and the guides turned on or off.
 * Help keeps its own Guides and charts link too, for readers who look there first.
 */
export function WorkspaceNav({
  copy,
  ready,
  guidesShown,
  onToggleGuides,
  className,
}: {
  copy: BoundCopy;
  ready: boolean;
  /** Whether the guides are on screen, so the button offers the other. */
  guidesShown: boolean;
  onToggleGuides: () => void;
  className: string;
}) {
  return (
    <nav className={className} aria-label={WORKSPACE_NAV.label} data-region="workspace-nav">
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- <Link> would add its client script to this page's
          first load, which has no room for it, and the homepage is a page of its own. */}
      <a href="/" data-region="home-link">
        <House size={14} aria-hidden />
        {WORKSPACE_NAV.home}
      </a>
      <a href="/explore">
        <ChartColumn size={14} aria-hidden />
        {copy.LAYOUT.explore}
      </a>
      <button type="button" data-region="guides-toggle" disabled={!ready} onClick={onToggleGuides}>
        <ListChecks size={14} aria-hidden />
        {guidesShown ? WORKSPACE_NAV.hideGuides : WORKSPACE_NAV.showGuides}
      </button>
    </nav>
  );
}

// The ways in to the panel that completes or adds a school share this chunk: both load right after the first screen.
export { FillButton, FillLink, FillSlot } from "./fill/mount";
