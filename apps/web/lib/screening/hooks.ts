"use client";

import {
  type QueryClient,
  keepPreviousData,
  skipToken,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";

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
import type {
  CompareResponse,
  InputsResponse,
  ResultsResponse,
  RuleId,
  SchoolDetailResponse,
  SchoolKey,
} from "./types";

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

/**
 * Every read of the screening data is keyed by `moved`: the version the API's latest data moved to while this tab
 * was open, or undefined until it moves. When a read that names no version answers from a version other than the
 * one the tab has been reading, the API's default has moved, and every key changes with it, so each read is asked
 * for again and answers from the new version. Nothing read before the move is joined to anything read after it.
 */
export const screeningKeys = {
  all: ["screening"] as const,
  served: () => ["screening", "served"] as const,
  rules: (moved?: string) => ["screening", "rules", moved] as const,
  inputs: (pin: Pin, moved?: string) => ["screening", "inputs", pin, moved] as const,
  results: (query: ResultsQuery | null, moved?: string) => ["screening", "results", query, moved] as const,
  school: (key: SchoolKey | null, pin: Pin, moved?: string) =>
    ["screening", "school", key, pin, moved] as const,
  compare: (pair: RulePair | null, pin: Pin, moved?: string) =>
    ["screening", "compare", pair, pin, moved] as const,
};

/** The version the tab first read, and the one the API's default moved to since, if it has. */
interface Served {
  first: string;
  moved?: string;
}

/** The version the API's default moved to while the tab was open, or undefined. Held in the query cache. */
function useMoved(): string | undefined {
  return useQuery({
    queryKey: screeningKeys.served(),
    queryFn: skipToken,
    staleTime: Infinity,
    gcTime: Infinity,
    select: (served: Served) => served.moved,
  }).data;
}

/**
 * Records `version`, the version a read that named none answered from. `asked` is the `moved` its key carried. An
 * answer to a read asked before the latest move belongs to a key nothing shows any more, so it moves nothing.
 */
function noteVersion(client: QueryClient, version: string, asked: string | undefined, pin: Pin) {
  if (pin.inputVersion) return;
  const served = client.getQueryData<Served>(screeningKeys.served());
  if (!served) client.setQueryData<Served>(screeningKeys.served(), { first: version });
  else if (asked === served.moved && version !== (served.moved ?? served.first))
    client.setQueryData<Served>(screeningKeys.served(), { ...served, moved: version });
}

/** A fetcher that notes the version its answer is of, as `noteVersion` says. */
function noting<T>(
  client: QueryClient,
  moved: string | undefined,
  pin: Pin,
  versionOf: (answer: T) => string,
  read: (signal: AbortSignal) => Promise<T>
) {
  return async ({ signal }: { signal: AbortSignal }) => {
    const answer = await read(signal);
    noteVersion(client, versionOf(answer), moved, pin);
    return answer;
  };
}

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
  const moved = useMoved();
  return useQuery({
    queryKey: screeningKeys.rules(moved),
    queryFn: ({ signal }) => fetchScreeningRules(signal),
    ...transient,
  });
}

/**
 * The ordered list of one rule, or nothing while `query` is null.
 * While another rule's list loads, the previous rows stay and `isPlaceholderData` is true, so callers can mark them stale.
 */
export function useScreeningResults(query: ResultsQuery | null) {
  const client = useQueryClient();
  const moved = useMoved();
  return useQuery({
    queryKey: screeningKeys.results(query, moved),
    queryFn: query
      ? noting<ResultsResponse>(
          client,
          moved,
          query,
          (r) => r.run.input_version,
          (signal) => fetchScreeningResults(query, signal)
        )
      : skipToken,
    ...transient,
    placeholderData: keepPreviousData,
  });
}

/**
 * One school's whole record, for its card. A read that has started is never cancelled: stepping through the list
 * with the arrow keys leaves each school's record in the cache, so stepping back shows it at once.
 */
export function useScreeningSchool(key: SchoolKey | null, pin: Pin = {}) {
  const client = useQueryClient();
  const moved = useMoved();
  return useQuery({
    queryKey: screeningKeys.school(key, pin, moved),
    queryFn: key
      ? noting<SchoolDetailResponse>(
          client,
          moved,
          pin,
          (r) => r.input_version,
          () => fetchScreeningSchool(key, pin)
        )
      : skipToken,
    ...transient,
  });
}

export function useScreeningCompare(pair: RulePair | null, pin: Pin = {}) {
  const client = useQueryClient();
  const moved = useMoved();
  return useQuery({
    queryKey: screeningKeys.compare(pair, pin, moved),
    queryFn: pair
      ? noting<CompareResponse>(
          client,
          moved,
          pin,
          (r) => r.input_version,
          (signal) => fetchScreeningCompare(pair.a, pair.b, pin, signal)
        )
      : skipToken,
    ...transient,
  });
}

/** Every school's stored inputs, in one read. Nothing is asked for until `enabled`. */
export function useScreeningInputs(enabled: boolean, pin: Pin = {}) {
  const client = useQueryClient();
  const moved = useMoved();
  return useQuery({
    queryKey: screeningKeys.inputs(pin, moved),
    queryFn: enabled
      ? noting<InputsResponse>(
          client,
          moved,
          pin,
          (r) => r.input_version,
          (signal) => fetchScreeningInputs(pin, signal)
        )
      : skipToken,
    ...transient,
  });
}
