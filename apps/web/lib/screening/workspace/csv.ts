/** The plain files the app writes itself, as a spreadsheet opens them. */
import type { PlainRow } from "./plain-list";

/**
 * A cell a spreadsheet could read as a formula, as the API's own file guards it (`looks_like_formula` in
 * services/api/app/screening_export.py): it starts with a tab or a carriage return, or its first character after any
 * whitespace is =, +, - or @. Python's whitespace also holds the separators U+001C to U+001F and U+0085.
 */
const FORMULA = /^(?:[\t\r]|[\s\x1c-\x1f\x85]*[=+\-@])/;

/**
 * One CSV cell (RFC 4180): quoted when it holds a comma, a quote or a line break. A cell a spreadsheet would read as a
 * formula is kept as text by a leading apostrophe, whatever cleaned the text before it.
 */
function cell(text: string): string {
  const safe = FORMULA.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * The lines that say what the file is (each one cell, so a spreadsheet shows each across its first column), then the
 * column heads and one line per row. It starts with a byte order mark, so a spreadsheet reads accented names as they
 * are.
 */
export function csvText(
  head: readonly string[],
  columns: readonly string[],
  rows: readonly (readonly string[])[]
): string {
  const lines = [...head.map(cell), ...[columns, ...rows].map((row) => row.map(cell).join(","))];
  return `﻿${lines.join("\r\n")}\r\n`;
}

/** The plain download of the list on screen: one line per school, in the list's order. */
export const plainCsv = (
  head: readonly string[],
  columns: readonly [string, string, string, string, string],
  rows: readonly PlainRow[]
): string =>
  csvText(
    head,
    columns,
    rows.map((r) => [r.rank, r.school, r.province, r.district, r.why])
  );

/** The day as a file name gives it, in the reader's own time zone: 2026-11-03. */
export function isoDay(now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
