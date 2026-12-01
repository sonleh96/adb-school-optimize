"use client";

import { useEffect, useMemo, useState } from "react";

import { type ListedVersion, isListed } from "@/lib/screening/data-choice";
import { chosenData, dataInSearch, replaceAddressParam } from "@/lib/screening/data-address";
import { isEmptyStore } from "@/lib/screening/errors";
import {
  ScreeningPin,
  useScreeningInputs,
  useScreeningResults,
  useScreeningRules,
} from "@/lib/screening/hooks";
import type { RuleId } from "@/lib/screening/types";

import styles from "./explore.module.css";

type Body = typeof import("./ExploreBody").ExploreBody;

/** The words the page shows before the charts load, passed from the server so this chunk carries no copy module. */
export interface WaitingWords {
  readonly loading: string;
  readonly failed: string;
  readonly retry: string;
  readonly empty: string;
}

/**
 * The data the address names, as the workspace reads it: undefined until the address is read, null for the API's
 * default, and only a version the API lists. A version it does not list, or its default spelled out, leaves the
 * address, and a version is asked for only once the rules say the API holds it.
 */
function useChosenData(versions: readonly ListedVersion[] | null) {
  const [asked, setAsked] = useState<string | null | undefined>(undefined);
  useEffect(() => setAsked(dataInSearch(window.location.search)), []);
  const chosen =
    asked === undefined || (asked !== null && !versions) ? undefined : chosenData(versions ?? [], asked);
  useEffect(() => {
    if (asked && chosen === null) replaceAddressParam("data", null);
  }, [asked, chosen]);
  // A version the API does not list, as against its default spelled out, is a part of the link that could not open.
  const lost = !!asked && !!versions && !isListed(versions, asked);
  return { data: chosen, lost };
}

/**
 * The data boundary of the explore page. It reads the rules, the list of the main rule and every school's stored
 * inputs, all at once, from the routes the workspace already reads; the list is the main rule's unless the API does
 * not offer it, as in the workspace. The data is the version the address names, as on the workspace. The charts, the
 * school picker and the words that bind the data are one chunk, asked for at the same moment, so the page's first
 * load carries none of them and they never wait for the data.
 */
export function ExploreData({ rule, words }: { rule: string; words: WaitingWords }) {
  const [body, setBody] = useState<{ Body: Body } | "failed" | null>(null);
  useEffect(() => {
    import("./ExploreBody").then(
      (mod) => setBody({ Body: mod.ExploreBody }),
      () => setBody("failed")
    );
  }, []);

  const rules = useScreeningRules();
  const offered = !rules.data || rules.data.rules.some((r) => r.rule_id === rule);
  const shown = (offered ? rule : rules.data!.default_rule_id) as RuleId;
  const versions = useMemo(() => (rules.data ? (rules.data.input_versions ?? []) : null), [rules.data]);
  const { data, lost } = useChosenData(versions);
  const pin = { inputVersion: data ?? undefined };
  const results = useScreeningResults(data === undefined ? null : { rule: shown, ...pin });
  const inputs = useScreeningInputs(data !== undefined, pin);

  if (isEmptyStore(results.error) || isEmptyStore(inputs.error) || results.data?.rows.length === 0)
    return <p className={styles.state}>{words.empty}</p>;
  if (body === "failed" || rules.error || results.error || inputs.error)
    return (
      <div className={styles.state} role="alert">
        <p>{words.failed}</p>
        <button
          type="button"
          className={styles.retry}
          onClick={() => {
            // A chunk that did not arrive comes with a fresh page; a read that failed is asked for again.
            if (body === "failed") window.location.reload();
            void rules.refetch();
            void results.refetch();
            void inputs.refetch();
          }}
        >
          {words.retry}
        </button>
      </div>
    );
  if (!body || !rules.data || !results.data || !inputs.data || results.data.run.rule_id !== shown)
    return (
      <p className={styles.state} role="status">
        {words.loading}
      </p>
    );
  // The charts' own reads (the other rules' lists) read the same data.
  return (
    <ScreeningPin inputVersion={data ?? null}>
      <body.Body
        rules={rules.data}
        results={results.data}
        inputs={inputs.data}
        failed={words.failed}
        dataLost={lost}
      />
    </ScreeningPin>
  );
}
