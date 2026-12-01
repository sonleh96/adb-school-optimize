"use client";

import { keepPreviousData, skipToken, useQuery } from "@tanstack/react-query";
import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  type Pin,
  type ResultsQuery,
  fetchScreeningCompare,
  fetchScreeningInputs,
  fetchScreeningResults,
  fetchScreeningRules,
  fetchScreeningSchool,
} from "./api";
import { classifyFailure } from "./errors";
import type { RuleId, SchoolKey } from "./types";

/** Retry what may pass (a failing server, a dropped connection) once; a 401, a 404 or a bad body will not improve. */
const transient = {
  retry: (failures: number, error: unknown) =>
    failures < 1 && ["server", "network"].includes(classifyFailure(error)),
  retryDelay: 400,
};

export interface RulePair {
  a: RuleId;
  b: RuleId;
}

export const screeningKeys = {
  all: ["screening"] as const,
  rules: () => ["screening", "rules"] as const,
  inputs: (pin: Pin) => ["screening", "inputs", pin] as const,
  results: (query: ResultsQuery | null) => ["screening", "results", query] as const,
  school: (key: SchoolKey | null, pin: Pin) => ["screening", "school", key, pin] as const,
  compare: (pair: RulePair | null, pin: Pin) => ["screening", "compare", pair, pin] as const,
};

const NO_PIN: Pin = Object.freeze({});
const PinContext = createContext<Pin>(NO_PIN);

/**
 * The data version every read below reads, unless a read names its own. Without it, or with `inputVersion` unset,
 * reads name no version and the API answers from its default, so their cache keys are those of the default list.
 */
export function ScreeningPin({
  inputVersion,
  waiting = false,
  children,
}: {
  inputVersion: string | null;
  /** The data is not yet known to be one the API holds: no read below asks for anything until it is. */
  waiting?: boolean;
  children: ReactNode;
}) {
  const pin = useMemo(
    () => (waiting ? WAITING : inputVersion ? { inputVersion } : NO_PIN),
    [inputVersion, waiting]
  );
  return createElement(PinContext.Provider, { value: pin }, children);
}

/** The pin while the chosen data is checked, told apart by identity: every read below holds off. */
const WAITING: Pin = Object.freeze({});
const isWaiting = (pin: Pin) => pin === WAITING;

/** The pin of the nearest `ScreeningPin`, under any the caller names. */
const usePin = (own?: Pin): Pin => {
  const pin = useContext(PinContext);
  return own && !isWaiting(pin) ? { ...pin, ...own } : pin;
};

/**
 * False until `when` has held and the browser has painted what it showed. Gate heavy work on it so that work
 * starts after the first paint of what the user came for, not alongside it.
 */
export function useAfterPaint(when: boolean): boolean {
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    if (!when || painted) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The frame callback runs just before the paint; the timeout that follows runs after it.
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setPainted(true), 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [when, painted]);
  return painted;
}

export function useScreeningRules() {
  return useQuery({
    queryKey: screeningKeys.rules(),
    queryFn: ({ signal }) => fetchScreeningRules(signal),
    ...transient,
  });
}

/**
 * The ordered list of one rule, or nothing while `query` is null.
 * While another rule's list loads, the previous rows stay and `isPlaceholderData` is true, so callers can mark them stale.
 */
export function useScreeningResults(asked: ResultsQuery | null) {
  const pin = usePin();
  const query = asked && !isWaiting(pin) ? { ...pin, ...asked } : null;
  return useQuery({
    queryKey: screeningKeys.results(query),
    queryFn: query ? ({ signal }) => fetchScreeningResults(query, signal) : skipToken,
    ...transient,
    placeholderData: keepPreviousData,
  });
}

/**
 * One school's whole record, for its card. A read that has started is never cancelled: stepping through the list
 * with the arrow keys leaves each school's record in the cache, so stepping back shows it at once.
 */
export function useScreeningSchool(key: SchoolKey | null, own?: Pin) {
  const pin = usePin(own);
  return useQuery({
    queryKey: screeningKeys.school(key, pin),
    queryFn: key && !isWaiting(pin) ? () => fetchScreeningSchool(key, pin) : skipToken,
    ...transient,
  });
}

export function useScreeningCompare(pair: RulePair | null, own?: Pin) {
  const pin = usePin(own);
  return useQuery({
    queryKey: screeningKeys.compare(pair, pin),
    queryFn:
      pair && !isWaiting(pin)
        ? ({ signal }) => fetchScreeningCompare(pair.a, pair.b, pin, signal)
        : skipToken,
    ...transient,
    // Other data's comparison of the same two rules keeps the previous one while it loads, as a list does, so the
    // screen does not go back to its first load. Another pair never borrows one.
    placeholderData: (previous, query) => {
      const was = query?.queryKey[2] as RulePair | null | undefined;
      return pair && was && was.a === pair.a && was.b === pair.b ? previous : undefined;
    },
  });
}

/** Every school's stored inputs, in one read. Nothing is asked for until `enabled`. */
export function useScreeningInputs(enabled: boolean, own?: Pin) {
  const pin = usePin(own);
  return useQuery({
    queryKey: screeningKeys.inputs(pin),
    queryFn: enabled && !isWaiting(pin) ? ({ signal }) => fetchScreeningInputs(pin, signal) : skipToken,
    ...transient,
    // Other data's inputs keep the previous ones on screen while they load, as a list does.
    placeholderData: keepPreviousData,
  });
}
