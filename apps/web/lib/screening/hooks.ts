"use client";

import { type Query, keepPreviousData, skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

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
import type { ResultsResponse, RuleId, RulesResponse, SchoolKey } from "./types";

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
 * The rules once they name data version `version`: a data release adds a version the rules read before it do not
 * name, so they are read again from the API, past the browser's copy. `data` is undefined while the rules read first
 * name it; `waiting` is true while the read again is under way.
 */
export function useRulesNaming(version: string | undefined) {
  const first = useScreeningRules();
  const names = (rules: RulesResponse | undefined) =>
    !!rules?.input_versions?.some((v) => v.input_version === version);
  const missing = version !== undefined && first.data !== undefined && !names(first.data);
  const again = useQuery({
    queryKey: ["screening", "rules", "naming", version ?? ""],
    queryFn: missing ? ({ signal }) => fetchScreeningRules(signal, true) : skipToken,
    ...transient,
  });
  return {
    data: missing && names(again.data) ? again.data : undefined,
    waiting: missing && again.isFetching,
    retry: () => {
      if (missing) void again.refetch();
    },
  };
}

/**
 * `read` if its answer is of `of`, or else the same read named to version `of`, which is asked for only then. The
 * screen joins a list to inputs, other lists and comparisons, and shows a school's record beside it, so each must be
 * of the list's version. A read that names no version answers from the API's latest data, which a data release can
 * move while the screen is open, and the browser may still hold an answer from before the release.
 */
function ofVersion<T extends { input_version: string }, Q extends { data?: T }>(
  read: Q,
  named: Q,
  of: string | undefined,
  pin: Pin
): Q {
  return askByName(read.data?.input_version, of, pin) ? named : read;
}

/** Whether a read with no version named answered from another version than `of`, so it must be asked by name. */
const askByName = (answer: string | undefined, of: string | undefined, pin: Pin) =>
  of !== undefined && !pin.inputVersion && answer !== undefined && answer !== of;

/**
 * Once the data on screen has moved to another version in this tab, a list read that names no version checks with the
 * API past the browser's copy, which the API lets the browser keep for a minute, so a list read before the move cannot
 * bring the old version back.
 */
let pastBrowserCopy = false;

/** The next list reads check with the API past the browser's copy: a card's record of the version on screen is gone. */
export function readListsAfresh() {
  pastBrowserCopy = true;
}

/**
 * When the version on screen moves, lists cached from another version are let go, so going back to a rule read before
 * the move shows its list on the latest data, not the old one: an unused list is dropped, and one in use, such as the
 * main rule's list the copy reads beside another rule's, is read again.
 */
export function useLatestListsOnly(version: string | undefined) {
  const client = useQueryClient();
  const last = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (version === undefined) return;
    const before = last.current;
    last.current = version;
    if (before === undefined || before === version) return;
    pastBrowserCopy = true;
    const other = (query: Query) => {
      const asked = query.queryKey[2] as ResultsQuery | null | undefined;
      const answer = query.state.data as ResultsResponse | undefined;
      return !asked?.inputVersion && !!answer && answer.run.input_version !== version;
    };
    client.removeQueries({ queryKey: ["screening", "results"], type: "inactive", predicate: other });
    void client.invalidateQueries({ queryKey: ["screening", "results"], type: "active", predicate: other });
  }, [client, version]);
}

/**
 * The ordered list of one rule, or nothing while `query` is null.
 * While another rule's list loads, the previous rows stay and `isPlaceholderData` is true, so callers can mark them stale.
 * With `of`, a list of another version is read again by name (see `ofVersion`).
 */
export function useScreeningResults(query: ResultsQuery | null, of?: string) {
  const read = useQuery({
    queryKey: screeningKeys.results(query),
    queryFn: query ? ({ signal }) => fetchScreeningResults(query, signal, pastBrowserCopy) : skipToken,
    ...transient,
    placeholderData: keepPreviousData,
  });
  const named = query && of !== undefined ? { ...query, inputVersion: of } : null;
  const byName = useQuery({
    queryKey: screeningKeys.results(named),
    queryFn:
      named && askByName(read.data?.run.input_version, of, query ?? {})
        ? ({ signal }) => fetchScreeningResults(named, signal)
        : skipToken,
    ...transient,
  });
  return askByName(read.data?.run.input_version, of, query ?? {}) ? byName : read;
}

/**
 * One school's whole record, for its card. A read that has started is never cancelled: stepping through the list
 * with the arrow keys leaves each school's record in the cache, so stepping back shows it at once.
 * With `of`, a record of another version is read again by name (see `ofVersion`).
 */
export function useScreeningSchool(key: SchoolKey | null, pin: Pin = {}, of?: string) {
  const read = useQuery({
    queryKey: screeningKeys.school(key, pin),
    queryFn: key ? () => fetchScreeningSchool(key, pin) : skipToken,
    ...transient,
  });
  const named = { ...pin, inputVersion: of ?? "" };
  const byName = useQuery({
    queryKey: screeningKeys.school(key, named),
    queryFn:
      key && askByName(read.data?.input_version, of, pin)
        ? () => fetchScreeningSchool(key, named)
        : skipToken,
    ...transient,
  });
  return ofVersion(read, byName, of, pin);
}

/** The recorded comparison of two rules. With `of`, one of another version is read again by name (see `ofVersion`). */
export function useScreeningCompare(pair: RulePair | null, pin: Pin = {}, of?: string) {
  const read = useQuery({
    queryKey: screeningKeys.compare(pair, pin),
    queryFn: pair ? ({ signal }) => fetchScreeningCompare(pair.a, pair.b, pin, signal) : skipToken,
    ...transient,
  });
  const named = { ...pin, inputVersion: of ?? "" };
  const byName = useQuery({
    queryKey: screeningKeys.compare(pair, named),
    queryFn:
      pair && askByName(read.data?.input_version, of, pin)
        ? ({ signal }) => fetchScreeningCompare(pair.a, pair.b, named, signal)
        : skipToken,
    ...transient,
  });
  return ofVersion(read, byName, of, pin);
}

/**
 * Every school's stored inputs, in one read. Nothing is asked for until `enabled`. With `of`, inputs of another
 * version are read again by name (see `ofVersion`).
 */
export function useScreeningInputs(enabled: boolean, pin: Pin = {}, of?: string) {
  const read = useQuery({
    queryKey: screeningKeys.inputs(pin),
    queryFn: enabled ? ({ signal }) => fetchScreeningInputs(pin, signal) : skipToken,
    ...transient,
  });
  const named = { ...pin, inputVersion: of ?? "" };
  const byName = useQuery({
    queryKey: screeningKeys.inputs(named),
    queryFn:
      enabled && askByName(read.data?.input_version, of, pin)
        ? ({ signal }) => fetchScreeningInputs(named, signal)
        : skipToken,
    ...transient,
  });
  return ofVersion(read, byName, of, pin);
}
