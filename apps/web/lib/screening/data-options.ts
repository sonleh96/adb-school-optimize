/** The method details' choice of data: the versions a reader can choose between, as its tiles name them. */
import { dataSources } from "./copy/sources";
import type { ListedVersion } from "./data-choice";

/** One option of the method details' choice of data. */
export interface DataOption {
  readonly version: string;
  /** The location data's release the version takes inputs from; null for a version built only from the study's files. */
  readonly release: string | null;
  readonly isDefault: boolean;
}

/** The location data's release a version was built from, or null for the study's own files. */
const releaseOf = (version: ListedVersion): string | null =>
  dataSources(version.input_version, version.sources)?.release ?? null;

/**
 * The versions a reader can choose between, the updated data first, or null when the API holds one version or none, so there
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
