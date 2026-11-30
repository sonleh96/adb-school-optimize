/**
 * Schools are keyed by their permanent ID (`PNG-SEC-` and four digits), the same in every input version. Before that, a school's
 * key was a 32-character hash of its version and name, and links and saved views made then still carry one. The API
 * names each school's old key in `/inputs` for one release cycle, so the page can open such a link on the school's ID.
 */
import type { InputsResponse, SchoolKey } from "./types";

/** A key from before permanent IDs. */
export const isLegacyKey = (value: string): boolean => /^[0-9a-f]{32}$/.test(value);

/** Each old key the inputs name, to its school's ID. Empty from an API that names none. */
export const legacyKeysOf = (inputs: InputsResponse): ReadonlyMap<string, SchoolKey> =>
  new Map(inputs.schools.flatMap((s) => (s.legacy_keys ?? []).map((old) => [old, s.school_key] as const)));

/** The school keys a URL state names (`school`, `hover`) with each old key replaced by its ID; null if none is old. */
export function withSchoolIds(q: string, legacyKeys: ReadonlyMap<string, SchoolKey>): string | null {
  const params = new URLSearchParams(q);
  let changed = false;
  for (const name of ["school", "hover"]) {
    const id = legacyKeys.get(params.get(name) ?? "");
    if (id) {
      params.set(name, id);
      changed = true;
    }
  }
  return changed ? params.toString() : null;
}
