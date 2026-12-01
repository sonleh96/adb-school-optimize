"use client";

import { type ReactNode, useEffect, useState } from "react";

import { dataInSearch, screeningHref } from "@/lib/screening/data-address";

/**
 * The way back to the workspace, on the data this page shows: a reader who chose the paper's data there and came here
 * goes back to the paper's list. The server renders the plain address; the browser adds the data once it has read it.
 * A version the API does not list is dropped by the workspace, as from any link.
 */
export function ScreeningLink({ className, children }: { className: string; children: ReactNode }) {
  const [href, setHref] = useState("/screening");
  useEffect(() => setHref(screeningHref(dataInSearch(window.location.search))), []);
  return (
    <a className={className} href={href} data-region="screening-link">
      {children}
    </a>
  );
}
