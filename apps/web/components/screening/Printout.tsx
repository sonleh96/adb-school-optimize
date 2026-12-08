"use client";

import { useMemo } from "react";

import type { CopySchool } from "@/lib/screening/copy";
import type { QueuedRow } from "@/lib/screening/types";
import { type PlainList, listHead, queueHead } from "@/lib/screening/workspace/plain-list";

import { PrintView } from "./PrintView";
import type { ShownList } from "./useScreeningData";

/**
 * The printout: the list on screen, whole and filtered, under the lines that say what it is: the schools in order, then
 * the records to verify, as the screen shows them. It is in the first load, so that the
 * browser's own Print, which waits for nothing, always has the whole list.
 */
export function Printout({
  shown,
  list,
  queue,
  schools,
}: {
  shown: ShownList;
  list: PlainList;
  /** The records to verify on screen and what the find control leaves of them; null to print the schools in order alone. */
  queue: { rows: readonly QueuedRow[]; status: string | null } | null;
  schools: ReadonlyMap<string, CopySchool>;
}) {
  const rows = queue?.rows;
  const status = queue?.status ?? null;
  const parts = useMemo(() => {
    const P = shown.copy;
    const now = new Date();
    const ordered = {
      kind: "list" as const,
      title: `${P.LAYOUT.productName}: ${P.LAYOUT.productSub}`,
      lines: listHead(P, shown.rule, list, now),
      columns: [
        P.LAYOUT.rankHead,
        P.LAYOUT.schoolHead,
        P.LAYOUT.byProvince,
        P.LAYOUT.district,
        P.LAYOUT.whyKey,
      ],
      rows: list.rows.map((r) => ({
        key: r.key,
        cells: [r.rank, r.school, r.province, r.district, r.why],
      })),
    };
    if (!rows) return [ordered];
    const place = (value: string | null) => (value?.trim() ? P.cleanName(value) : "");
    return [
      ordered,
      {
        kind: "queue" as const,
        title: `${P.LAYOUT.productName}: ${P.LAYOUT.incompleteTab}`,
        lines: queueHead(P, shown.rule, { version: list.version, release: list.release, status }, now),
        columns: [P.LAYOUT.schoolHead, P.LAYOUT.byProvince, P.LAYOUT.district, P.LAYOUT.whatMissing],
        rows: rows.flatMap((row) => {
          const school = schools.get(row.school.school_key);
          if (!school) return [];
          return [
            {
              key: row.school.school_key,
              cells: [
                P.distinctName(school),
                place(school.province),
                place(school.district),
                P.missingLabels(school).join("; "),
              ],
            },
          ];
        }),
      },
    ];
  }, [shown, list, rows, status, schools]);
  return parts.map((part) => <PrintView key={part.kind} {...part} />);
}
