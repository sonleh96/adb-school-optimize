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
 */
import { describe, expect, it } from "vitest";

import { parseWith } from "@/lib/screening/schema";
import { legacyKeysOf } from "@/lib/screening/school-ids";
import { type InputsResponse, type RuleId, type SchoolKey, inputsResponse } from "@/lib/screening/types";
import { droppedKeys, linkOf, stateOf } from "@/lib/screening/views/pack";
import { type Known, revalidate, searchWithState, stateFromSearch } from "@/lib/screening/workspace/state";
import { createWorkspaceStore } from "@/lib/screening/workspace/store";

const S = "additive_u" as RuleId;
const RULES = new Set(["additive_u", "additive_no_u"]);
const OLD_A = "0123456789abcdef0123456789abcdef";
const OLD_B = "fedcba9876543210fedcba9876543210";
const UNKNOWN_OLD = "00000000000000000000000000000000";
const A = "PNG-SEC-9001";
const B = "PNG-SEC-9002";

const inputs = (schools: { school_key: string; legacy_key?: unknown }[]): InputsResponse =>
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
    { school_key: A, legacy_key: OLD_A },
    { school_key: B, legacy_key: OLD_B },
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

  it("is read even when an old key is not text", () => {
    expect(legacyKeysOf(inputs([{ school_key: A, legacy_key: 7 }])).size).toBe(0);
  });
});
