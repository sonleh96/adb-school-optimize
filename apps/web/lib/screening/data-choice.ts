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

/** A data version as the rules list it, as far as the choice reads it. */
export interface ListedVersion {
  readonly input_version: string;
  readonly is_default?: boolean;
  readonly sources?: readonly InputSource[];
}

/** Whether the API lists the version. */
export const isListed = (versions: readonly ListedVersion[], version: string): boolean =>
  versions.some((v) => v.input_version === version);
