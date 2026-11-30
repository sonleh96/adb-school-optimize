/**
 * Schools keyed by permanent ID, and links and saved views made before IDs, which carry a 32-character key.
 *
 * The ways this can fail, one test or more each:
 *  1. An old key in a link is dropped as invalid, so the link opens no school.
 *  2. An old key pasted before the data loads is dropped when the list arrives before the inputs that name it.
 *  3. An old key in a saved view is dropped, or reported as lost, or written back into the view's link.
 *  4. An unknown 32-character key opens some other school.
 *  5. The second school of a link (the hovered one) keeps its old key and points at nothing.
 *  6. An API from before IDs sends no old keys, and its own 32-character keys stop opening schools.
 *  7. A saved view keeps its old key in storage, so it loses its school once the old keys stop being served; or the
 *     rewrite touches storage when there is nothing to rewrite, or rewrites a key nobody names.
 *  8. Storage that refuses the write (blocked or full) makes the rewrite throw and break the page, or loses the other
 *     views for the visit.
 */
import { describe, expect, it } from "vitest";

import { parseWith } from "@/lib/screening/schema";
import { legacyKeysOf } from "@/lib/screening/school-ids";
import { type InputsResponse, type RuleId, type SchoolKey, inputsResponse } from "@/lib/screening/types";
import { droppedKeys, linkOf, stateOf } from "@/lib/screening/views/pack";
import { createViewsStore } from "@/lib/screening/views/store";
import { VIEWS_KEY } from "@/lib/screening/views/views";
import { type Known, revalidate, searchWithState, stateFromSearch } from "@/lib/screening/workspace/state";
import { createWorkspaceStore } from "@/lib/screening/workspace/store";

const S = "additive_u" as RuleId;
const RULES = new Set(["additive_u", "additive_no_u"]);
const OLD_A = "0123456789abcdef0123456789abcdef";
const OLD_B = "fedcba9876543210fedcba9876543210";
const UNKNOWN_OLD = "00000000000000000000000000000000";
const A = "PNG-SEC-9001";
const B = "PNG-SEC-9002";

const inputs = (schools: { school_key: string; legacy_keys?: unknown }[]): InputsResponse =>
  parseWith(
    inputsResponse,
    {
      input_version: "synthetic-v1",
      schools: schools.map((s) => ({ ...s, source_school_name: `School ${s.school_key}`, inputs: {} })),
    },
    "inputs"
  );

const legacyKeys = legacyKeysOf(
  inputs([
    { school_key: A, legacy_keys: [OLD_A] },
    { school_key: B, legacy_keys: [OLD_B] },
  ])
);
const known: Known = { ruleIds: RULES, defaultRule: S, schoolKeys: new Set([A, B]), legacyKeys };
const loading: Known = { ruleIds: null, defaultRule: S, schoolKeys: null };

describe("a link from before permanent IDs", () => {
  it("opens the same school and writes its ID back", () => {
    const state = stateFromSearch(`?school=${OLD_A}`, known);
    expect(state.school).toBe(A);
    expect(searchWithState("", state)).toBe(`?school=${A}`);
  });

  it("keeps its school while the list is in and the inputs that name it are not, then reads it as the ID", () => {
    const pasted = stateFromSearch(`?school=${OLD_A}`, loading);
    const listOnly = revalidate(pasted, { ...known, legacyKeys: null });
    expect(listOnly.school).toBe(OLD_A);
    expect(revalidate(listOnly, known).school).toBe(A);
  });

  it("is rewritten in the address once the store learns whose key it is", () => {
    const location = { search: `?school=${OLD_A}&hover=${OLD_B}`, pathname: "/screening", hash: "" };
    const history = {
      state: null as unknown,
      replaceState: (data: unknown, _unused: string, next: string | URL | null | undefined) => {
        history.state = data;
        location.search = String(next).replace(/^\/screening/, "");
      },
      pushState: () => {
        throw new Error("nothing is opened here");
      },
      back: () => {
        throw new Error("nothing is closed here");
      },
    };
    const store = createWorkspaceStore(S);
    store.attachUrl(location, history);
    store.setKnown({ ruleIds: RULES, schoolKeys: new Set([A, B]) });
    expect(store.getState().school).toBe(OLD_A);

    store.setKnown({ legacyKeys });

    expect([store.getState().school, store.getState().hover]).toEqual([A, B]);
    expect(location.search).toBe(`?school=${A}&hover=${B}`);
  });

  it("with two old keys, opens one school and points at the other", () => {
    const state = stateFromSearch(`?analyst=1&mode=compare&school=${OLD_A}&hover=${OLD_B}`, known);
    expect([state.school, state.hover]).toEqual([A, B]);
  });

  it("opens nothing when its key belongs to no school", () => {
    expect(stateFromSearch(`?school=${UNKNOWN_OLD}`, known).school).toBeNull();
    const pasted = stateFromSearch(`?school=${UNKNOWN_OLD}`, loading);
    expect(pasted.school).toBe(UNKNOWN_OLD);
    expect(revalidate(pasted, known).school).toBeNull();
  });
});

describe("a saved view from before permanent IDs", () => {
  const view = { q: `rule=additive_no_u&school=${OLD_A}` };

  it("opens its school, loses nothing, and its link carries the ID", () => {
    const state = stateOf(view, known);
    expect(state.school).toBe(A);
    expect(droppedKeys(view.q, known)).toEqual([]);
    expect(linkOf("https://example.test/screening", state, known)).toBe(
      `https://example.test/screening?rule=additive_no_u&school=${A}`
    );
  });

  it("whose school is unknown is said to have lost it", () => {
    expect(droppedKeys(`school=${UNKNOWN_OLD}`, known)).toEqual(["school"]);
  });
});

describe("an API from before permanent IDs", () => {
  const old = inputs([{ school_key: OLD_A }, { school_key: OLD_B }]);

  it("names no old keys, and its own keys still open their schools", () => {
    const keys = legacyKeysOf(old);
    expect(keys.size).toBe(0);
    const before: Known = { ...known, schoolKeys: new Set([OLD_A, OLD_B]), legacyKeys: keys };
    expect(stateFromSearch(`?school=${OLD_B}`, before).school).toBe(OLD_B as SchoolKey);
  });

  it("is read even when the old keys are not a list of text", () => {
    expect(legacyKeysOf(inputs([{ school_key: A, legacy_keys: 7 }])).size).toBe(0);
    expect(legacyKeysOf(inputs([{ school_key: A, legacy_keys: [7] }])).size).toBe(0);
  });
});

describe("old keys of more than one version", () => {
  it("each open the school", () => {
    const keys = legacyKeysOf(inputs([{ school_key: A, legacy_keys: [OLD_A, OLD_B] }]));
    expect([keys.get(OLD_A), keys.get(OLD_B)]).toEqual([A, A]);
  });
});

describe("the saved views kept in the browser", () => {
  const storage = (text: string) => {
    const kept = new Map([[VIEWS_KEY, text]]);
    let writes = 0;
    return {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => {
        writes += 1;
        kept.set(key, value);
      },
      removeItem: (key: string) => void kept.delete(key),
      text: () => kept.get(VIEWS_KEY),
      writes: () => writes,
    };
  };
  const kept = (views: unknown[]) => JSON.stringify({ v: 1, views });

  it("keep the ID in place of a school's old key, and nothing else changes", () => {
    const browser = storage(
      kept([
        { seed: "top" },
        { name: "Board", q: `rule=additive_no_u&school=${OLD_A}&view=queue` },
        { name: "Other", q: `rule=additive_u&school=${UNKNOWN_OLD}` },
      ])
    );
    createViewsStore(browser).keepSchoolIds(legacyKeys);

    expect(JSON.parse(browser.text()!).views).toEqual([
      { seed: "top" },
      { name: "Board", q: `rule=additive_no_u&school=${A}&view=queue` },
      { name: "Other", q: `rule=additive_u&school=${UNKNOWN_OLD}` },
    ]);
  });

  it("survive storage that refuses the write: no throw, and every view stays for the visit", () => {
    const text = kept([
      { seed: "top" },
      { name: "Board", q: `rule=additive_no_u&school=${OLD_A}` },
      { name: "Other", q: `rule=additive_u&view=queue` },
    ]);
    const full = {
      getItem: (key: string) => (key === VIEWS_KEY ? text : null),
      setItem: () => {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      },
      removeItem: () => {},
    };
    const store = createViewsStore(full);

    expect(() => store.keepSchoolIds(legacyKeys)).not.toThrow();
    expect(store.entries()).toEqual([
      { seed: "top" },
      { name: "Board", q: `rule=additive_no_u&school=${A}` },
      { name: "Other", q: `rule=additive_u&view=queue` },
    ]);
  });

  it("are not written when none holds an old key, or no old keys are known", () => {
    const browser = storage(kept([{ name: "Board", q: `rule=additive_no_u&school=${A}` }]));
    const store = createViewsStore(browser);
    store.keepSchoolIds(legacyKeys);
    store.keepSchoolIds(new Map());
    expect(browser.writes()).toBe(0);
  });
});
