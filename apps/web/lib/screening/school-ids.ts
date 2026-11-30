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
  new Map(inputs.schools.flatMap((s) => (s.legacy_key ? [[s.legacy_key, s.school_key] as const] : [])));
