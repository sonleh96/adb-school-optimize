/**
 * The explore page's side of the reader's choice of data: reading `data` from its address and linking back. Kept
 * apart from `data-choice.ts`, which the workspace loads up front.
 */
import type { ListedVersion } from "./data-choice";

/** The workspace's address, with the chosen data. */
export const screeningHref = (data: string | null): string =>
  data ? `/screening?${new URLSearchParams({ data })}` : "/screening";

/** The data an address names, or null for the default. */
export const dataInSearch = (search: string): string | null =>
  new URLSearchParams(search).get("data") || null;

/** Sets or, with null, removes one key of the page's address, keeping its history entry. */
export function replaceAddressParam(key: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  window.history.replaceState(window.history.state, "", url);
}

/**
 * The data a link names, as a read should name it: a version the API lists, or null for its default, which a link
 * spelled out or the API does not hold. The workspace's state follows the same rule (`state.ts`).
 */
export const chosenData = (versions: readonly ListedVersion[], named: string | null): string | null =>
  named !== null && versions.some((v) => v.input_version === named && !v.is_default) ? named : null;
