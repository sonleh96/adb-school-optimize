/**
 * The reader's own schools, kept in this browser's local storage and nowhere else. As with the saved views
 * (`lib/screening/views/store.ts`), storage that is blocked or full never breaks the screen: the schools then last until
 * it closes, and the panel says so. Each change is made to what storage holds at that moment, so two tabs do not
 * overwrite each other, and another tab's change arrives through the browser's `storage` event.
 *
 * Every change is written, even after a write that was refused: storage may have room again. A removal is always
 * carried out. When the shorter list cannot be written, all of it goes, so a school the panel said it removed never
 * comes back on a reload; what is left stays in this tab, and the panel says it is not kept.
 */
import { isBlank } from "@/lib/screening/copy/format";

import { ABOVE_ZERO, CHOICES, CHOICE_FIELDS, COUNT_FIELDS, DETAIL_FIELDS, type Details } from "./needs";
import type { OwnSchool } from "./ranks";

export const OWN_SCHOOLS_KEY = "rise-your-schools-v1";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
type StorageEvents = {
  addEventListener(type: "storage", listener: (event: { key: string | null }) => void): void;
};

export interface OwnSchools {
  readonly schools: readonly OwnSchool[];
  /** False when the browser refused the last change, so what is on screen lasts only until the page closes. */
  readonly kept: boolean;
}

export interface OwnSchoolsStore {
  /** Stable between changes, as `useSyncExternalStore` needs. */
  snapshot(): OwnSchools;
  subscribe(listener: () => void): () => void;
  /** Adds a school, or replaces the one with its id where it stands. One sent before and changed says so. */
  save(school: OwnSchool): void;
  /** Marks the school sent, if the reader still has it; changed, if it is no longer what was sent. */
  markSent(school: OwnSchool, at: string): void;
  remove(ids: readonly string[]): void;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
/** Text with something in it and no half character, which no email address can carry. */
const isText = (value: unknown): value is string =>
  typeof value === "string" && !isBlank(value) && !/\p{Surrogate}/u.test(value);

function isDetails(value: unknown): value is Details {
  if (!isRecord(value)) return false;
  return (
    COUNT_FIELDS.every((field) => {
      const count = value[field];
      return Number.isSafeInteger(count) && (count as number) >= (ABOVE_ZERO.has(field) ? 1 : 0);
    }) && CHOICE_FIELDS.every((field) => (CHOICES[field] as readonly unknown[]).includes(value[field]))
  );
}

const isSent = (value: unknown) =>
  value === undefined ||
  (isRecord(value) &&
    typeof value.at === "string" &&
    !Number.isNaN(Date.parse(value.at)) &&
    typeof value.changed === "boolean");

/** Whether two entries say the same of a school, whatever was sent. */
export const sameEntry = (a: OwnSchool, b: OwnSchool) =>
  DETAIL_FIELDS.every((field) => a.details[field] === b.details[field]) &&
  (a.kind === "new" && b.kind === "new"
    ? a.name === b.name && a.province === b.province && a.district === b.district
    : a.kind === b.kind);

const isOwnSchool = (value: unknown): value is OwnSchool =>
  isRecord(value) &&
  isText(value.id) &&
  isText(value.name) &&
  isDetails(value.details) &&
  isSent(value.sent) &&
  (value.kind === "study" || (value.kind === "new" && isText(value.province) && isText(value.district)));

/**
 * What storage holds. An entry this screen could not have written is left out, a second one with the same id too;
 * anything else reads as nothing kept.
 */
export function parseOwnSchools(text: string | null): readonly OwnSchool[] {
  if (!text) return [];
  try {
    const held: unknown = JSON.parse(text);
    if (!Array.isArray(held)) return [];
    const schools = held.filter(isOwnSchool);
    return schools.filter((school, i) => schools.findIndex((other) => other.id === school.id) === i);
  } catch {
    return [];
  }
}

export function createOwnSchoolsStore(
  storage: Storage | null,
  events: StorageEvents | null = null
): OwnSchoolsStore {
  let state: OwnSchools = { schools: [], kept: storage !== null };
  const listeners = new Set<() => void>();
  const read = (): readonly OwnSchool[] => {
    if (!state.kept) return state.schools;
    try {
      return parseOwnSchools(storage!.getItem(OWN_SCHOOLS_KEY));
    } catch {
      state = { ...state, kept: false };
      return state.schools;
    }
  };
  const first = read();
  state = { ...state, schools: first };

  /** Whether storage now holds `schools`. */
  function write(schools: readonly OwnSchool[]): boolean {
    try {
      if (schools.length) storage!.setItem(OWN_SCHOOLS_KEY, JSON.stringify(schools));
      else storage!.removeItem(OWN_SCHOOLS_KEY);
      return true;
    } catch {
      return false;
    }
  }
  function commit(schools: readonly OwnSchool[], removing = false) {
    const kept = write(schools);
    if (!kept && removing) write([]);
    state = { schools, kept };
    listeners.forEach((listener) => listener());
  }

  events?.addEventListener("storage", (event) => {
    if (!state.kept || (event.key !== null && event.key !== OWN_SCHOOLS_KEY)) return;
    const schools = read();
    state = { ...state, schools };
    listeners.forEach((listener) => listener());
  });

  return {
    snapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    save(school) {
      const current = read();
      const before = current.find((other) => other.id === school.id);
      if (!before) return commit([...current, school]);
      const sent = before.sent && {
        ...before.sent,
        changed: before.sent.changed || !sameEntry(before, school),
      };
      const next = { ...school, ...(sent ? { sent } : {}) };
      commit(current.map((other) => (other === before ? next : other)));
    },
    markSent(school, at) {
      commit(
        read().map((other) =>
          other.id === school.id ? { ...other, sent: { at, changed: !sameEntry(other, school) } } : other
        )
      );
    },
    remove: (ids) =>
      commit(
        read().filter((school) => !ids.includes(school.id)),
        true
      ),
  };
}

let shared: OwnSchoolsStore | null = null;

/** The page's one store, made on first use in the browser. Reading `localStorage` itself can throw when it is blocked. */
export function ownSchoolsStore(): OwnSchoolsStore {
  if (shared) return shared;
  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  shared = createOwnSchoolsStore(storage, window);
  return shared;
}
