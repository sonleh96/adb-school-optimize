/**
 * Sends one of the reader's schools to the research team, when the reader presses Send and at no other time. The API
 * stores it for the team to check (`POST /api/v1/submissions`); it never changes the study's list.
 *
 * The request goes to this site's own address, which passes it on, even where reads go straight to the API: the API lets
 * no page of another origin write. Each attempt has an id. The same thing sent again keeps its id, so an answer lost on
 * the way cannot store it twice; anything changed, the sender's name included, is another submission with its own.
 */
import { ApiRequestError, getApiAccessToken } from "@/lib/api";

import type { OwnSchool } from "./ranks";
import type { Sender } from "./sender";
import { ownSchoolsStore } from "./store";

const ATTEMPTS_KEY = "rise-your-schools-attempts-v1";
/** A phone on a slow connection, and an API that has to start first, can take this long. */
export const TIMEOUT_MS = 30_000;

/** The body the API takes, less its id. */
export function submissionOf(school: OwnSchool, version: string, sender: Sender) {
  return {
    ...(school.kind === "study"
      ? // The API takes a study school's name and place from the record itself.
        { kind: school.kind, school_id: school.id }
      : {
          kind: school.kind,
          school_name: school.name,
          province: school.province,
          district: school.district,
        }),
    input_version: version,
    details: school.details,
    contributor: sender,
  };
}

/** Why it was not sent, in the kinds the panel words differently. */
export type NotSent =
  /** The browser had no connection, so it never left. */
  | { readonly why: "offline" }
  /** No answer came back, or none the API wrote: it may have arrived. */
  | { readonly why: "unsure" }
  /** The API takes no more for now. */
  | { readonly why: "full" }
  /** Sending is off, the API is older than this page, or it is not working. */
  | { readonly why: "down" }
  /** The sign-in ended. */
  | { readonly why: "session" }
  /** The API did not accept something, by its own name for it when it gave one. */
  | { readonly why: "details"; readonly fields: readonly string[] }
  /** The list has the school now. */
  | { readonly why: "listed" }
  /** The study's data is no longer what the page shows. */
  | { readonly why: "moved" };
type Outcome = { readonly sentAt: string } | NotSent;

interface Refusal {
  error?: { code?: string; details?: { issues?: { field?: string | null }[] } };
}

async function refusalOf(response: Response): Promise<NotSent> {
  const body = (await response.json().catch(() => null)) as Refusal | null;
  const code = body?.error?.code;
  switch (response.status) {
    case 401:
    case 403:
      return { why: "session" };
    case 409:
      if (code === "school_in_list") return { why: "listed" };
      if (code === "school_not_in_study" || code === "input_version_gone") return { why: "moved" };
      return { why: "down" };
    case 422: {
      const fields = (body?.error?.details?.issues ?? []).flatMap((issue) => issue?.field ?? []);
      return { why: "details", fields: [...new Set(fields)] };
    }
    case 429:
      return { why: "full" };
    default:
      // The API says what is wrong in its own words. A 5xx without them is from something between it and the browser,
      // which may have lost the API's answer.
      return { why: response.status >= 500 && !code ? "unsure" : "down" };
  }
}

async function post(body: object): Promise<Outcome> {
  if (!navigator.onLine) return { why: "offline" };
  let token: string | null | undefined;
  try {
    token = await getApiAccessToken();
  } catch (error) {
    return { why: error instanceof ApiRequestError ? "session" : "down" };
  }
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const response = await fetch("/api/v1/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: stop.signal,
    });
    if (response.status !== 201) return await refusalOf(response);
    // It is stored, even if the rest of the answer is lost.
    const at = ((await response.json().catch(() => null)) as { received_at?: string } | null)?.received_at;
    return { sentAt: at && !Number.isNaN(Date.parse(at)) ? at : new Date().toISOString() };
  } catch {
    // A connection that failed on the way out looks the same to the page as one that failed on the way back.
    return { why: "unsure" };
  } finally {
    clearTimeout(timer);
  }
}

/** A version 4 UUID. `crypto.randomUUID` is missing on a plain http address; the random numbers are not. */
function uuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}

/* -------------------------------------------- what is on its way, by school */

/**
 * The attempts at each school since it was last stored: the id, a digest of what it sent, whether that may have arrived,
 * and whether the school has been changed or removed since. The digest tells the same thing sent again, at once or after
 * another, and holds none of what was typed, so nothing of the sender stays here once their boxes are empty. They
 * outlive a change and a removal: Undo puts the school back, and a removal has to say what may have arrived.
 */
type Attempt = { id: string; digest: string; unsure: boolean; past?: boolean };
type Attempts = Record<string, readonly Attempt[]>;
let attempts: Attempts | null = null;

function readAttempts(): Attempts {
  if (attempts) return attempts;
  try {
    const held = JSON.parse(window.sessionStorage.getItem(ATTEMPTS_KEY) ?? "{}") as Attempts;
    return (attempts = held && typeof held === "object" ? held : {});
  } catch {
    return (attempts = {});
  }
}
function writeAttempts(next: Attempts) {
  attempts = next;
  try {
    if (Object.keys(next).length) window.sessionStorage.setItem(ATTEMPTS_KEY, JSON.stringify(next));
    else window.sessionStorage.removeItem(ATTEMPTS_KEY);
  } catch {
    // Blocked or full: this page still holds them.
  }
}
const attemptsAt = (id: string): readonly Attempt[] => readAttempts()[id] ?? [];
const withoutAttempts = (id: string) =>
  Object.fromEntries(Object.entries(readAttempts()).filter(([school]) => school !== id));

/** 64 bits, mixed with the attempt's own random id. `crypto.subtle` is missing on a plain http address. */
function digestOf(id: string, text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const unit of `${id}${text}`) {
    const point = unit.codePointAt(0)!;
    a = Math.imul(a ^ point, 2654435761);
    b = Math.imul(b ^ point, 1597334677);
    a ^= b >>> 15;
    b ^= a >>> 13;
  }
  return [a, b].map((half) => (half >>> 0).toString(16).padStart(8, "0")).join("");
}

export type Sending = "sending" | NotSent;
let states: ReadonlyMap<string, Sending> = new Map();
const listeners = new Set<() => void>();
function setState(id: string, state: Sending | null) {
  const next = new Map(states);
  if (state) next.set(id, state);
  else next.delete(id);
  states = next;
  listeners.forEach((listener) => listener());
}

/** What each school's last Send came to, for `useSyncExternalStore`. A school sent, or not tried, has no entry. */
export const sendings = {
  snapshot: () => states,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Whether the research team may have the school though no answer said so. */
  mayHaveArrived: (id: string) => attemptsAt(id).some((attempt) => attempt.unsure),
  /** The same for the school as it is now, so that sending it again is the way to be sure. */
  awaitsAnswer: (id: string) => attemptsAt(id).some((attempt) => attempt.unsure && !attempt.past),
  /** Forgets the last answer about a school the reader removed, or changed, so that it was about something else. */
  forget(id: string) {
    if (attemptsAt(id).length)
      writeAttempts({
        ...readAttempts(),
        [id]: attemptsAt(id).map((attempt) => ({ ...attempt, past: true })),
      });
    if (states.has(id) && states.get(id) !== "sending") setState(id, null);
  },
};

/**
 * Sends the school once, however often it is pressed while that is under way, and marks it sent. It finishes even if the
 * reader closes the panel. True when it was stored.
 */
export async function sendSchool(school: OwnSchool, version: string, sender: Sender): Promise<string | null> {
  if (states.get(school.id) === "sending") return null;
  const body = submissionOf(school, version, sender);
  const sent = JSON.stringify(body);
  const before = attemptsAt(school.id).find((attempt) => attempt.digest === digestOf(attempt.id, sent));
  const id = before?.id ?? uuid();
  const keep = (unsure: boolean) => {
    const others = attemptsAt(school.id).filter((attempt) => attempt.id !== id);
    const attempt = { id, digest: digestOf(id, sent), unsure };
    writeAttempts({ ...readAttempts(), [school.id]: [...others, attempt] });
  };
  // Until there is an answer it may have arrived, and a page closed now never gets one.
  keep(true);
  setState(school.id, "sending");
  const outcome = await post({ id, ...body });
  if ("why" in outcome) {
    keep(outcome.why === "unsure" || before?.unsure === true);
    setState(school.id, outcome);
    return null;
  }
  writeAttempts(withoutAttempts(school.id));
  ownSchoolsStore().markSent(school, outcome.sentAt);
  setState(school.id, null);
  return outcome.sentAt;
}
