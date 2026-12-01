import { dataSources } from "./copy/sources";
import type { InputSource } from "./types";

/**
 * The data a reader chose in the method details, carried between the workspace and the explore page in the `data`
 * key of each address. No `data` means the version the API serves by default, so a link to the default list names
 * none and follows the default when it changes.
 */

/** The explore page's address, with the chosen data and a school to mark. */
export function exploreHref(data: string | null, school: string | null = null): string {
  const params = new URLSearchParams();
  if (school) params.set("school", school);
  if (data) params.set("data", data);
  const query = params.toString();
  return `/explore${query ? `?${query}` : ""}`;
}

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

/** A data version as the rules list it, as far as the choice reads it. */
export interface ListedVersion {
  readonly input_version: string;
  readonly is_default?: boolean;
  readonly sources?: readonly InputSource[];
}

/** Whether the API lists the version. */
export const isListed = (versions: readonly ListedVersion[], version: string): boolean =>
  versions.some((v) => v.input_version === version);

/**
 * The data a link names, as a read should name it: a version the API lists, or null for its default, which a link
 * spelled out or the API does not hold. The workspace's state follows the same rule (`state.ts`).
 */
export const chosenData = (versions: readonly ListedVersion[], named: string | null): string | null =>
  named !== null && versions.some((v) => v.input_version === named && !v.is_default) ? named : null;

/** One option of the method details' choice of data. */
export interface DataOption {
  readonly version: string;
  /** The Mosaic release the version takes its inputs from; null for a version built only from the study's files. */
  readonly release: string | null;
  readonly isDefault: boolean;
}

/** The Mosaic release a version was built from, or null for the study's own files. */
const releaseOf = (version: ListedVersion): string | null =>
  dataSources(version.input_version, version.sources)?.release ?? null;

/**
 * The versions a reader can choose between, Mosaic's first, or null when the API holds one version or none, so there
 * is nothing to choose.
 */
export function dataOptions(versions: readonly ListedVersion[] | null | undefined): DataOption[] | null {
  if (!versions || versions.length < 2) return null;
  const options = versions.map((v) => ({
    version: v.input_version,
    release: releaseOf(v),
    isDefault: v.is_default === true,
  }));
  return [...options.filter((o) => o.release !== null), ...options.filter((o) => o.release === null)];
}
