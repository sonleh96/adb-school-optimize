/**
 * What a reader has typed and not yet saved, one draft per school, so that a reload, Back, a closed panel or another
 * school chosen on the map loses nothing. It sits in session storage: it belongs to this tab and goes when the tab
 * closes. Storage that refuses it leaves the drafts in memory, where they last as long as the page.
 */
import { type Draft, FORM_FIELDS } from "./form";

export const DRAFTS_KEY = "rise-your-schools-drafts-v1";
/** The draft of a school not added yet. One that is being changed has its own id. */
export const NEW_DRAFT = "new";
/** Longer than any box takes, so a longer text is not a draft this screen wrote. */
const TEXT_MAX = 400;

export interface Unfinished {
  readonly id: string;
  /** The school's name when the draft was last typed in; empty for a new school with no name yet. */
  readonly name: string;
  readonly draft: Draft;
}
export interface Drafts {
  readonly unfinished: readonly Unfinished[];
  /** Which added school the panel's "outside the study" view is on; null for one not added yet. */
  readonly added: string | null;
}

const NONE: Drafts = Object.freeze({ unfinished: [], added: null });
const isText = (value: unknown): value is string => typeof value === "string" && value.length <= TEXT_MAX;
const isUnfinished = (value: unknown): value is Unfinished => {
  const item = value as Partial<Unfinished> | null;
  const draft = item?.draft as Record<string, unknown> | undefined;
  return (
    isText(item?.id) && isText(item?.name) && !!draft && FORM_FIELDS.every((field) => isText(draft[field]))
  );
};

function parse(text: string | null): Drafts {
  try {
    const held = JSON.parse(text ?? "null") as Partial<Drafts> | null;
    if (!held || !Array.isArray(held.unfinished)) return NONE;
    return {
      unfinished: held.unfinished.filter(isUnfinished),
      added: isText(held.added) ? held.added : null,
    };
  } catch {
    return NONE;
  }
}

export interface DraftsStore {
  snapshot(): Drafts;
  subscribe(listener: () => void): () => void;
  put(item: Unfinished): void;
  drop(id: string): void;
  showAdded(id: string | null): void;
}

export function createDraftsStore(storage: Pick<Storage, "getItem" | "setItem"> | null): DraftsStore {
  let state = NONE;
  try {
    state = parse(storage?.getItem(DRAFTS_KEY) ?? null);
  } catch {
    // Blocked: the drafts start empty and stay in memory.
  }
  const listeners = new Set<() => void>();
  const commit = (next: Drafts) => {
    state = next;
    try {
      storage?.setItem(DRAFTS_KEY, JSON.stringify(next));
    } catch {
      // Blocked or full: this page still holds them.
    }
    listeners.forEach((listener) => listener());
  };
  const others = (id: string) => state.unfinished.filter((item) => item.id !== id);
  return {
    snapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    put: (item) => commit({ ...state, unfinished: [...others(item.id), item] }),
    drop(id) {
      if (state.unfinished.some((item) => item.id === id)) commit({ ...state, unfinished: others(id) });
    },
    showAdded(added) {
      if (state.added !== added) commit({ ...state, added });
    },
  };
}

let shared: DraftsStore | null = null;

/** The tab's one store, made on first use. Reading `sessionStorage` itself can throw when it is blocked. */
export function draftsStore(): DraftsStore {
  if (shared) return shared;
  let storage: Storage | null = null;
  try {
    storage = window.sessionStorage;
  } catch {
    storage = null;
  }
  return (shared = createDraftsStore(storage));
}
