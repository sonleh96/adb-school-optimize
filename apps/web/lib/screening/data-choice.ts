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

/** A data version as the rules list it, as far as the choice reads it. */
export interface ListedVersion {
  readonly input_version: string;
  readonly is_default?: boolean;
  readonly sources?: readonly { readonly kind: string; readonly release?: string | null }[];
}

/** One option of the method details' choice of data. */
export interface DataOption {
  readonly version: string;
  /** The Mosaic release the version takes its inputs from; null for a version built only from the study's files. */
  readonly release: string | null;
  readonly isDefault: boolean;
}

/** The Mosaic release a version was built from, or null for the study's own files. */
const releaseOf = (version: ListedVersion): string | null =>
  version.sources?.find((source) => source.kind === "mosaic_dataset")?.release ?? null;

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
