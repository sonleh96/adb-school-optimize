/**
 * The reader's choice of data: the `data` key of the workspace's address, carried to the explore page and back.
 *
 * Failure modes, each with the test that catches it:
 *  1. A link to the default list carries `data`, so two links to the same list differ and a link made before the
 *     default changes keeps the old data                                             -> "the default list..."
 *  2. An unknown version in a link breaks the page: it is kept once the API's versions are known, or a good one is
 *     dropped before they are, so a pasted link loses its data; the explore page reads a link by other rules
 *                                                                                    -> "a version the API does not...",
 *                                                                                       "a link read outside..."
 *  3. The choice drops the open school                                               -> "switching data keeps..."
 *  4. Back after a switch keeps the new data, so the previous list never returns     -> "Back after a switch..."
 *  5. A saved view on the earlier data reopens on the default                       -> "a saved view..."
 *  6. The way to the explore page or back to the workspace loses the data            -> "the links..."
 *  7. The choice puts the earlier data first, offers a choice with one version, or its tiles read the earlier data as
 *     the newer one or the updated data as the paper's only data                    -> "the options..."
 */
import { describe, expect, it } from "vitest";

import { exploreHref } from "@/lib/screening/data-choice";
import { chosenData, dataInSearch, screeningHref } from "@/lib/screening/data-address";
import { dataOptions } from "@/lib/screening/data-options";
import { buildMethod } from "@/lib/screening/copy/method";
import { type RuleId, SOURCE_KIND } from "@/lib/screening/types";
import { viewQuery } from "@/lib/screening/views/views";
import {
  DEFAULT_STATE,
  type Known,
  applyPatch,
  revalidate,
  searchWithState,
  stateFromSearch,
} from "@/lib/screening/workspace/state";
import {
  type BrowserHistory,
  type BrowserLocation,
  createWorkspaceStore,
} from "@/lib/screening/workspace/store";

const RULE = "additive_no_u" as RuleId;
const UPDATED = "paper-2026-12-04";
const PAPER = "paper-2026-10-12";
const SCHOOL = "PNG-SEC-9001";

const loading: Known = { ruleIds: null, defaultRule: RULE, schoolKeys: null };
const loaded: Known = {
  ruleIds: new Set([RULE]),
  defaultRule: RULE,
  schoolKeys: new Set([SCHOOL, "PNG-SEC-9002"]),
  versions: new Set([UPDATED, PAPER]),
  defaultVersion: UPDATED,
};

/** A browser's address and history with real entries, so Back lands on the entry before. */
function browser(search: string) {
  const entries: { search: string; state: unknown }[] = [{ search, state: null }];
  let at = 0;
  const location: BrowserLocation = { pathname: "/screening", hash: "", search };
  const go = (next: string | URL | null | undefined) => String(next).replace(/^\/screening/, "");
  let onPop = () => {};
  const history: BrowserHistory = {
    get state() {
      return entries[at].state;
    },
    replaceState(data, _unused, next) {
      entries[at] = { search: go(next), state: data };
      location.search = entries[at].search;
    },
    pushState(data, _unused, next) {
      entries.splice(at + 1, entries.length, { search: go(next), state: data });
      at += 1;
      location.search = entries[at].search;
    },
    back() {
      at -= 1;
      location.search = entries[at].search;
      onPop();
    },
  };
  return { location, history, listen: (pop: () => void) => (onPop = pop) };
}

function storeAt(search: string, known: Known = loaded) {
  const store = createWorkspaceStore(RULE);
  const page = browser(search);
  page.listen(store.readUrl);
  store.setKnown(known);
  store.attachUrl(page.location, page.history);
  return { store, page };
}

describe("the default list", () => {
  it("carries no data in its link, chosen or spelled out", () => {
    const chosen = applyPatch(applyPatch(DEFAULT_STATE, { data: PAPER }, loaded), { data: UPDATED }, loaded);
    expect(chosen.data).toBeNull();
    expect(searchWithState("", chosen)).toBe("");

    const { page } = storeAt(`?data=${UPDATED}`);
    expect(page.location.search).toBe("");
  });

  it("is left by the other data, which the link then names", () => {
    const { store, page } = storeAt("");
    store.setState({ data: PAPER });
    expect(page.location.search).toBe(`?data=${PAPER}`);
    expect(stateFromSearch(page.location.search, loaded).data).toBe(PAPER);
  });
});

describe("a version the API does not list", () => {
  it("is kept until the versions are known, then falls back to the default and leaves the address", () => {
    const store = createWorkspaceStore(RULE);
    const page = browser("?data=nowhere&n=10");
    store.attachUrl(page.location, page.history);
    expect(store.getState().data).toBe("nowhere");
    store.setKnown(loaded);
    expect(store.getState().data).toBeNull();
    expect(page.location.search).toBe("?n=10");
  });

  it("never replaces a good choice", () => {
    const onPaper = applyPatch(DEFAULT_STATE, { data: PAPER }, loaded);
    expect(applyPatch(onPaper, { data: "nowhere" }, loaded).data).toBe(PAPER);
    expect(applyPatch(onPaper, { data: "" }, loaded).data).toBe(PAPER);
  });

  it("does not drop a listed version from a link read before the versions are known", () => {
    expect(revalidate(stateFromSearch(`?data=${PAPER}`, loading), loaded).data).toBe(PAPER);
  });
});

describe("a link read outside the workspace", () => {
  const versions = [
    { input_version: UPDATED, is_default: true },
    { input_version: PAPER, is_default: false },
  ];
  it("reads a listed version, and the default or an unknown one as the default", () => {
    expect(chosenData(versions, PAPER)).toBe(PAPER);
    expect(chosenData(versions, UPDATED)).toBeNull();
    expect(chosenData(versions, "nowhere")).toBeNull();
    expect(chosenData(versions, null)).toBeNull();
  });
});

describe("switching data", () => {
  it("keeps the open school", () => {
    const { store, page } = storeAt(`?school=${SCHOOL}`);
    store.setState({ data: PAPER });
    expect(store.getState().school).toBe(SCHOOL);
    expect(new URLSearchParams(page.location.search).get("school")).toBe(SCHOOL);
  });
});

describe("Back after a switch", () => {
  it("returns to the data before, and keeps the school open", () => {
    const { store, page } = storeAt(`?school=${SCHOOL}`);
    store.setState({ data: PAPER });
    page.history.back();
    expect(store.getState().data).toBeNull();
    expect(store.getState().school).toBe(SCHOOL);
  });

  it("returns to the earlier data from the default", () => {
    const { store, page } = storeAt(`?data=${PAPER}`);
    store.setState({ data: null });
    expect(page.location.search).toBe("");
    page.history.back();
    expect(store.getState().data).toBe(PAPER);
  });
});

describe("a saved view", () => {
  it("reopens on the data it was saved on, the paper's or the default of the day", () => {
    const onPaper = applyPatch(DEFAULT_STATE, { data: PAPER }, loaded);
    expect(stateFromSearch(viewQuery(onPaper, loaded), loaded).data).toBe(PAPER);

    // Saved on the default, the updated data; reopened after the default moved to the earlier data.
    const q = viewQuery(DEFAULT_STATE, loaded);
    expect(stateFromSearch(q, { ...loaded, defaultVersion: PAPER }).data).toBe(UPDATED);
  });
});

describe("the links between the workspace and the explore page", () => {
  it("carry the chosen data both ways, and none for the default", () => {
    const there = exploreHref(PAPER, SCHOOL);
    expect(new URL(there, "https://x").searchParams.get("data")).toBe(PAPER);
    expect(new URL(there, "https://x").searchParams.get("school")).toBe(SCHOOL);
    expect(exploreHref(null)).toBe("/explore");

    const back = screeningHref(dataInSearch(new URL(there, "https://x").search));
    expect(stateFromSearch(new URL(back, "https://x").search, loaded).data).toBe(PAPER);
    expect(screeningHref(dataInSearch("?school=PNG-SEC-9001"))).toBe("/screening");
  });
});

describe("the options", () => {
  const file = { kind: "study_file", name: "EXP-15", release: null, fields: [] };
  const dataset = { kind: SOURCE_KIND.locationData, name: "school", release: "PNG-2025.2", fields: [] };
  const updated = { input_version: UPDATED, is_default: true, sources: [file, dataset] };
  const october = { input_version: PAPER, is_default: false, sources: [file] };

  it("carry the updated version's release and none for the earlier, the updated first", () => {
    expect(dataOptions([october, updated])).toEqual([
      { version: UPDATED, release: "PNG-2025.2", isDefault: true },
      { version: PAPER, release: null, isDefault: false },
    ]);
  });

  it("are named as updated and earlier data, so the later year is not read as the newer data", () => {
    const words = buildMethod().data;
    expect(words.option(UPDATED, "PNG-2025.2", true)).toBe("Updated data, 2025 sources (default)");
    expect(words.option(PAPER, null, false)).toBe("Earlier data, October 2026");
    expect(words.differs("PNG-2025.2", PAPER)).toBe(
      "The updated data is what the current version of the paper uses: six of its inputs, such as air quality, emissions and how many people live nearby, come from 2025 sources. The earlier data is what the earlier version of the paper, of 12 October 2026, used: every input comes from the study's own files."
    );
  });

  it("give no date for earlier data whose version ID holds none, rather than a date it does not have", () => {
    const words = buildMethod().data;
    expect(words.option("synthetic-paper-v1", null, true)).toBe("Earlier data (default)");
    expect(words.option("paper-2026-13-40", null, false)).toBe("Earlier data");
    expect(words.differs("PNG-2025.2", null)).toMatch(
      /The earlier data is what an earlier version of the paper used: every input comes from the study's own files\.$/
    );
  });

  it("are not offered when the API holds one version or says nothing", () => {
    expect(dataOptions([october])).toBeNull();
    expect(dataOptions([])).toBeNull();
    expect(dataOptions(undefined)).toBeNull();
  });
});
