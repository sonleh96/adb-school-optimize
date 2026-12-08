/**
 * Who sends a school to the research team: the name, email and organisation the team needs to check the details with
 * them. Only a reader who sends something is asked. Nothing here checks that the sender is who they say.
 *
 * The three stay in this tab, in session storage, so a second school does not ask again, and never in local storage:
 * office computers are shared. They are no part of a school's entry, a draft, the address or a saved view. Storage that
 * refuses them leaves them in memory, where they last as long as the page.
 */
import { isBlank } from "@/lib/screening/copy/format";

export const SENDER_KEY = "rise-your-schools-sender-v1";
export const SENDER_FIELDS = ["name", "email", "organisation"] as const;
export type SenderField = (typeof SENDER_FIELDS)[number];
export type Sender = Readonly<Record<SenderField, string>>;
export type SenderProblem = "missing" | "characters" | "email" | "long";

/** The most characters each takes. 254 is the longest address email itself allows. */
export const SENDER_MAX: Readonly<Record<SenderField, number>> = { name: 100, email: 254, organisation: 120 };
export const NO_SENDER: Sender = Object.freeze({ name: "", email: "", organisation: "" });

/** A line break or another control character, which could add a line of its own to a message or a file. */
const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}]/u;

/** Spaces tidied, and half a character gone, which a box that is full can leave of an emoji. */
const tidy = (text: string) =>
  text
    .replace(/\p{Surrogate}/gu, "")
    .replace(/\s+/g, " ")
    .trim();

function problemOf(field: SenderField, text: string): SenderProblem | null {
  // Looked for before the spaces are tidied, which would turn a line break into a space and let it through.
  if (CONTROL.test(text)) return "characters";
  const value = tidy(text);
  if (isBlank(value)) return "missing";
  if (value.length > SENDER_MAX[field]) return "long";
  // One @ with text on both sides, a dot after it and no spaces. Anything stricter turns real addresses away.
  if (field === "email" && !/^[^\s@]+@[^\s@]*\.[^\s@]*$/.test(value)) return "email";
  return null;
}

export type CheckedSender =
  | { readonly ok: true; readonly sender: Sender }
  | { readonly ok: false; readonly problems: ReadonlyMap<SenderField, SenderProblem> };

/** The sender the three boxes give, cleaned, or everything wrong with them, in the boxes' order. */
export function checkSender(typed: Sender): CheckedSender {
  const problems = new Map<SenderField, SenderProblem>();
  for (const field of SENDER_FIELDS) {
    const problem = problemOf(field, typed[field]);
    if (problem) problems.set(field, problem);
  }
  if (problems.size) return { ok: false, problems };
  return {
    ok: true,
    sender: { name: tidy(typed.name), email: tidy(typed.email), organisation: tidy(typed.organisation) },
  };
}

export interface SenderStore {
  /** What the boxes hold, as typed. */
  snapshot(): Sender;
  subscribe(listener: () => void): () => void;
  set(typed: Sender): void;
  clear(): void;
}

function parse(text: string | null): Sender {
  try {
    const held = JSON.parse(text ?? "null") as Record<string, unknown> | null;
    const whole = SENDER_FIELDS.every((field) => {
      const value = held?.[field];
      return typeof value === "string" && value.length <= SENDER_MAX[field];
    });
    if (!whole) return NO_SENDER;
    const { name, email, organisation } = held as unknown as Sender;
    return { name, email, organisation };
  } catch {
    return NO_SENDER;
  }
}

export function createSenderStore(
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null
): SenderStore {
  let state = NO_SENDER;
  try {
    state = parse(storage?.getItem(SENDER_KEY) ?? null);
  } catch {
    // Blocked: the boxes start empty and stay in memory.
  }
  const listeners = new Set<() => void>();
  const commit = (next: Sender) => {
    state = next;
    const empty = SENDER_FIELDS.every((field) => next[field] === "");
    try {
      if (!empty) storage?.setItem(SENDER_KEY, JSON.stringify(next));
    } catch {
      // Full or blocked. What was kept before is no longer what the boxes say, so it goes too.
      storedGone();
    }
    if (empty) storedGone();
    listeners.forEach((listener) => listener());
  };
  const storedGone = () => {
    try {
      storage?.removeItem(SENDER_KEY);
    } catch {
      // Blocked, so nothing was kept.
    }
  };
  return {
    snapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set: commit,
    clear: () => commit(NO_SENDER),
  };
}

let shared: SenderStore | null = null;

/** The tab's one store, made on first use. Reading `sessionStorage` itself can throw when it is blocked. */
export function senderStore(): SenderStore {
  if (shared) return shared;
  let storage: Storage | null = null;
  try {
    storage = window.sessionStorage;
  } catch {
    storage = null;
  }
  return (shared = createSenderStore(storage));
}
