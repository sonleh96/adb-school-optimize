/**
 * Failure modes of saved views for meetings, in their pure parts:
 *  1. Storage that holds junk (not JSON, another shape, wrong types) breaks the screen or shows junk views, instead of
 *     reading as nothing kept, so the seeds show.
 *  2. One bad item throws away the good ones; a list of nothing but junk reads as "the person removed every view".
 *  3. A kept name is longer than the name field allows, is blank, or is cut inside a character; or it loses the
 *     joiner that spells a word (Persian) or an emoji sequence.
 *  4. A bare list, a shape this screen never writes, is read as views instead of junk.
 *  5. A seed is offered twice.
 *  6. A seed whose subject the data lacks is offered; or removing a view removes another one, because the list skips
 *     seeds the data cannot show.
 *  7. Saving the first view loses the seeds; a view keeps what only passes (the pointer's school, an open sheet).
 *  8. Seeds are chosen by the order the API sent the schools, or name a school by id that the roles did not choose.
 * 10. Restore the starting views is offered when there is nothing to restore, or withheld after a seed was removed
 *     or the order changed.
 *  9. The pack's links carry junk or an unknown school, its file misses a rule a view shows, or its name is not the
 *     plain pattern.
 * 11. A name of nothing but invisible characters is kept, or a bidirectional override reorders what follows it.
 * 12. Storage holding thousands of views is read whole, so the rail takes seconds to draw; a save goes past the cap.
 * 13. Two tabs overwrite each other: each writes from what it read at load, and removing by position removes a view
 *     the other tab moved there; the other tab's rail never hears of the change.
 * 14. A view that names a school or rule the data no longer holds opens without it, and nothing can tell.
 * 15. A link to a saved view names its position, so a colleague's list opens a different screen.
 * 16. A view or a pack link saved on the default rule leaves the rule out, so it opens another rule once the default
 *     changes; or a view kept without a rule, from before views named it, can no longer be read.
 * 17. A view on data other than the default gets its rule's method record from the default data, or shares one entry
 *     with a view of the same rule on the default; a pack of views on the default data changes shape.
 */
import { describe, expect, it } from "vitest";

import { copyFor } from "@/lib/screening/copy";
import { rolesOf } from "@/lib/screening/guide/roles";
import type { RuleId } from "@/lib/screening/types";
import {
  droppedKeys,
  linkOf,
  linksText,
  packFileName,
  packText,
  rulesUsed,
  stateOf,
} from "@/lib/screening/views/pack";
import { seedsOf } from "@/lib/screening/views/seeds";
import { createViewsStore } from "@/lib/screening/views/store";
import {
  NAME_MAX,
  SEED_ENTRIES,
  type Seeds,
  VIEWS_KEY,
  VIEWS_MAX,
  canSave,
  cleanName,
  isStarting,
  parseEntries,
  resolve,
  viewIdOf,
  viewQuery,
  withRemoved,
  withSaved,
} from "@/lib/screening/views/views";
import { DEFAULT_STATE, type Known, applyPatch } from "@/lib/screening/workspace/state";

import { school } from "./copy/helpers";

const ALL_SEEDS: Seeds = { top: "rule=additive_u", urgency: "u", range: "school=r1", queue: "view=queue" };

describe("reading what storage holds", () => {
  it("reads junk as nothing kept, so the seeds show (1)", () => {
    for (const text of [null, "", "{broken", "null", "42", '"text"', "{}", '{"v":2,"views":[]}', '{"v":1}'])
      expect(parseEntries(text), String(text)).toBeNull();
  });

  it("keeps the good items of a list and drops the bad, but reads a list of only junk as junk (2)", () => {
    const text = JSON.stringify({
      v: 1,
      views: [
        { seed: "top" },
        7,
        { name: "Board", q: "rule=need_first_u" },
        { name: 3, q: "" },
        { seed: "x" },
      ],
    });
    expect(parseEntries(text)).toEqual([{ seed: "top" }, { name: "Board", q: "rule=need_first_u" }]);
    expect(parseEntries(JSON.stringify({ v: 1, views: [1, null, { q: "" }] }))).toBeNull();
    expect(parseEntries(JSON.stringify({ v: 1, views: [] }))).toEqual([]);
  });

  it("holds a name to the field's limit, in whole characters, and drops a blank one (3)", () => {
    const long = "Ö".repeat(70);
    const [kept] = parseEntries(JSON.stringify({ v: 1, views: [{ name: long, q: "" }] }))!;
    expect(kept).toEqual({ name: "Ö".repeat(NAME_MAX), q: "" });
    expect(cleanName(`${"🏫".repeat(59)}ab`)).toBe(`${"🏫".repeat(59)}a`);
    expect(cleanName("  Provincial   board \n meeting ")).toBe("Provincial board meeting");
    expect(parseEntries(JSON.stringify({ v: 1, views: [{ name: "   ", q: "" }] }))).toBeNull();
  });

  it("reads a bare list, which this screen never writes, as junk (4)", () => {
    const bare = [{ seed: "top" }, { name: "Board", q: "rule=need_first_u" }];
    expect(parseEntries(JSON.stringify(bare))).toBeNull();
  });

  it("drops invisible characters before the blank check, and keeps a right-to-left name whole (11)", () => {
    expect(cleanName("\u200b\u200c\u200d\u2060\ufeff")).toBe("");
    expect(cleanName("\u202eBoard\u202c meeting")).toBe("Board meeting");
    expect(cleanName("\u2067اجتماع المجلس\u2069")).toBe("اجتماع المجلس");
    expect(parseEntries(JSON.stringify({ v: 1, views: [{ name: "\u200b\u200b", q: "" }] }))).toBeNull();
  });

  it("keeps the joiners a name is written with, and still strips what hides or reorders it (13)", () => {
    // Persian writes its word-internal ZWNJ; an emoji sequence is joined by ZWJ.
    expect(cleanName("می\u200cخواهم")).toBe("می\u200cخواهم");
    const family = "\u{1F469}\u200D\u{1F469}\u200D\u{1F467}";
    expect(cleanName(`Visit ${family}`)).toBe(`Visit ${family}`);
    expect(cleanName("Board\u202e meeting\u200b\ufeff")).toBe("Board meeting");
    // A name of only zero-width characters is blank, joiners included, and is refused whole.
    expect(cleanName("\u200c\u200d\u2060")).toBe("");
    expect(cleanName(" \u200c ")).toBe("");
    expect(parseEntries(JSON.stringify({ v: 1, views: [{ name: "\u200c\u200d", q: "" }] }))).toBeNull();
  });

  it("reads at most the cap from storage, however much it holds, and refuses a save past it (12)", () => {
    const many = Array.from({ length: 30000 }, (_, i) => ({ name: `View ${i}`, q: "" }));
    const kept = parseEntries(JSON.stringify({ v: 1, views: many }))!;
    expect(kept).toHaveLength(VIEWS_MAX);
    expect(kept[0]).toEqual({ name: "View 0", q: "" });
    expect(canSave(kept)).toBe(false);
    expect(withSaved(kept, "One more", "")).toBe(kept);
    expect(canSave(null)).toBe(true);
  });

  it("offers a seed once (5)", () => {
    const text = JSON.stringify({ v: 1, views: [{ seed: "queue" }, { seed: "top" }, { seed: "queue" }] });
    expect(parseEntries(text)).toEqual([{ seed: "queue" }, { seed: "top" }]);
  });
});

describe("the list a person sees", () => {
  it("leaves out the seeds the data cannot show, and removes the view chosen (6)", () => {
    const noRange: Seeds = { top: "a", queue: "c" };
    const kept = [{ seed: "top" as const }, { seed: "range" as const }, { name: "Board", q: "b" }];
    const views = resolve(kept, noRange);
    expect(views.map((v) => v.seed ?? v.name)).toEqual(["top", "Board"]);
    expect(withRemoved(kept, views[1].entry)).toEqual([{ seed: "top" }, { seed: "range" }]);
    expect(resolve(null, noRange).map((v) => v.seed)).toEqual(["top", "queue"]);
  });

  it("keeps the seeds ahead of the first saved view, and saves the screen without what only passes (7)", () => {
    const state = applyPatch(
      DEFAULT_STATE,
      { school: "k1", hover: "k2", panel: "export", pack: true, view: "queue" },
      { ruleIds: null, defaultRule: "additive_u" as RuleId, schoolKeys: null }
    );
    const q = viewQuery(state, { defaultRule: "additive_u" as RuleId });
    expect(q).toBe("rule=additive_u&view=queue&school=k1");
    expect(resolve(withSaved(null, " Board ", q), ALL_SEEDS).map((v) => v.seed ?? v.name)).toEqual([
      "top",
      "urgency",
      "range",
      "queue",
      "Board",
    ]);
  });
});

describe("seeds, by role", () => {
  const copy = copyFor({});
  const first = school({ id: "c1", place: 1 });
  const second = school({ id: "c2", place: 2 });
  const wide = school({ id: "r2", cohort: "interval", bounds: [9, 30], blank: ["aqi"] });
  const early = school({ id: "r1", cohort: "interval", bounds: [4, 12], blank: ["aqi"] });
  const queued = school({ id: "q1", cohort: "queue", gate: ["permanent_classroom_deficit"] });

  it("picks the range school with the best possible place, whatever order the data arrives in (8)", () => {
    for (const order of [
      [wide, second, early, first, queued],
      [queued, first, early, second, wide],
    ])
      expect(seedsOf(rolesOf(order, copy)!, true)).toEqual({
        top: "rule=additive_no_u",
        urgency: "rule=additive_no_u&compare=additive_u",
        range: "school=r1",
        queue: "view=queue&qgroup=evidence",
      });
  });

  it("offers only what the data holds: one complete school, and no rule with urgency (6)", () => {
    expect(seedsOf(rolesOf([first], copy)!, false)).toEqual({ top: "rule=additive_no_u" });
    expect(seedsOf(rolesOf([first, queued], copy)!, true)).toEqual({
      top: "rule=additive_no_u",
      urgency: "rule=additive_no_u&compare=additive_u",
      queue: "view=queue&qgroup=evidence",
    });
  });
});

describe("the pack", () => {
  const known: Known = {
    ruleIds: new Set(["additive_u", "additive_no_u", "need_first_u"]),
    defaultRule: "additive_u" as RuleId,
    schoolKeys: new Set(["k1"]),
  };

  it("links each view to its state as the workspace reads it, never to junk or an unknown school (9)", () => {
    const page = "https://rise.example/screening";
    expect(linkOf(page, stateOf({ q: "rule=additive_u" }, known), known)).toBe(`${page}?rule=additive_u`);
    expect(linkOf(page, stateOf({ q: "school=k1&junk=1&rule=nope" }, known), known)).toBe(
      `${page}?rule=additive_u&school=k1`
    );
    expect(linkOf(page, stateOf({ q: "school=gone" }, known), known)).toBe(`${page}?rule=additive_u`);
  });

  it("keeps a view's rule when the default changes, and still reads a view kept without one (16)", () => {
    const before = { defaultRule: "additive_u" as RuleId };
    const after: Known = { ...known, defaultRule: "additive_no_u" as RuleId };
    // Saved, and linked, on the rule that was the default.
    const onDefault = applyPatch(DEFAULT_STATE, { school: "k1" }, known);
    const q = viewQuery(onDefault, before);
    expect(q).toBe("rule=additive_u&school=k1");
    expect(linkOf("p", onDefault, before)).toBe("p?rule=additive_u&school=k1");
    // Read once the default has changed: still the rule it was saved on.
    expect(stateOf({ q }, after)).toMatchObject({ rule: "additive_u", school: "k1" });
    expect(stateOf({ q: "rule=additive_u&school=k1" }, after).rule).toBe("additive_u");
    // A view or a pack link from before views named their rule still opens, on the default of the day.
    const old = stateOf({ q: "school=k1&view=ranked" }, after);
    expect(old).toMatchObject({ rule: null, school: "k1" });
    expect(rulesUsed([old], after)).toEqual([{ rule: "additive_no_u", data: null }]);
  });

  it("names every rule the views show, the compared one too, once each (9)", () => {
    const states = ["", "rule=additive_no_u&compare=additive_u", "mode=compare&rule=need_first_u", ""].map(
      (q) => stateOf({ q }, known)
    );
    expect(rulesUsed(states, known).map((entry) => entry.rule)).toEqual([
      "additive_u",
      "additive_no_u",
      "need_first_u",
    ]);
  });

  it("records a rule once on each data its views show it on, and keeps the default's key as it was (17)", () => {
    const onData: Known = {
      ...known,
      versions: new Set(["updated-1", "paper-1"]),
      defaultVersion: "updated-1",
    };
    const states = ["rule=additive_u", "data=paper-1&rule=additive_u", "data=updated-1&rule=additive_u"].map(
      (q) => stateOf({ q }, onData)
    );
    const used = rulesUsed(states, onData);
    expect(used).toEqual([
      { rule: "additive_u", data: null },
      { rule: "additive_u", data: "paper-1" },
    ]);
    const record = (version: string) => [{ key: "input_version", value: version }];
    const file = JSON.parse(
      packText(
        [],
        used.map((entry) => ({ ...entry, record: record(entry.data ?? "updated-1") }))
      )
    );
    expect(file.method_record).toEqual({
      additive_u: ["input_version: updated-1"],
      "additive_u (paper-1)": ["input_version: paper-1"],
    });
  });

  it("writes the views in order with each rule's record, under the plain file name (9)", () => {
    const items = [
      { name: "Top", link: "https://rise.example/screening" },
      { name: "Board", link: "https://rise.example/screening?school=k1" },
    ];
    expect(
      JSON.parse(
        packText(items, [
          { rule: "additive_u" as RuleId, data: null, record: [{ key: "rule_id", value: "additive_u" }] },
        ])
      )
    ).toEqual({
      saved_views: [
        { order: 1, name: "Top", link: "https://rise.example/screening" },
        { order: 2, name: "Board", link: "https://rise.example/screening?school=k1" },
      ],
      method_record: { additive_u: ["rule_id: additive_u"] },
    });
    expect(linksText(items)).toBe(
      "1. Top\nhttps://rise.example/screening\n\n2. Board\nhttps://rise.example/screening?school=k1"
    );
    expect(packFileName(new Date(2026, 9, 21, 23, 30))).toBe("rise-png-saved-views-2026-10-21.json");
  });
});

describe("when the starting views are what is kept", () => {
  const seeds = SEED_ENTRIES;
  it("is true for nothing kept and for the four seeds in order, so there is nothing to restore", () => {
    expect(isStarting(null)).toBe(true);
    expect(isStarting(seeds)).toBe(true);
  });
  it("is false once a seed is removed, the order changes, or a view is saved", () => {
    expect(isStarting([])).toBe(false);
    expect(isStarting(withRemoved(seeds, seeds[1]))).toBe(false);
    expect(isStarting([seeds[1], seeds[0], seeds[2], seeds[3]])).toBe(false);
    expect(isStarting(withSaved(null, "Board", "view=queue"))).toBe(false);
  });
});

describe("two tabs on the same storage", () => {
  /** One browser's local storage, shared by two tabs, and the storage event the browser sends the other tab. */
  function browser() {
    const data = new Map<string, string>();
    const tabs: ((event: { key: string | null }) => void)[] = [];
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v);
      },
      removeItem: (k: string) => {
        data.delete(k);
      },
    };
    const tab = () => {
      let listener: ((event: { key: string | null }) => void) | null = null;
      const events = {
        addEventListener: (_: "storage", fn: (event: { key: string | null }) => void) => {
          listener = fn;
          tabs.push(fn);
        },
        removeEventListener: () => undefined,
      };
      const store = createViewsStore(storage, events);
      // The browser tells every other tab after a write.
      const write = (fn: () => void) => {
        fn();
        for (const other of tabs) if (other !== listener) other({ key: VIEWS_KEY });
      };
      return { store, write };
    };
    return { tab, data };
  }

  it("keeps both tabs' saves, whatever each read at load (13)", () => {
    const { tab, data } = browser();
    const a = tab();
    const b = tab();
    a.write(() => a.store.save("From A", "view=queue"));
    b.write(() => b.store.save("From B", "school=k1"));
    const names = (JSON.parse(data.get(VIEWS_KEY)!).views as { name?: string }[]).map(
      (e) => e.name ?? "seed"
    );
    expect(names).toEqual(["seed", "seed", "seed", "seed", "From A", "From B"]);
  });

  it("removes the view chosen, not the one the other tab moved to its position (13)", () => {
    const { tab, data } = browser();
    const a = tab();
    const b = tab();
    a.write(() => a.store.save("Board", "view=queue"));
    const board = a.store.entries()!.find((e) => "name" in e)!;
    // The other tab removes the first starting view, so every view moves up one position.
    b.write(() => b.store.remove(b.store.entries()![0]));
    a.write(() => a.store.remove(board));
    const left = JSON.parse(data.get(VIEWS_KEY)!).views;
    expect(left).toEqual([{ seed: "urgency" }, { seed: "range" }, { seed: "queue" }]);
  });

  it("tells the other tab's rail about a change (13)", () => {
    const { tab } = browser();
    const a = tab();
    const b = tab();
    let heard = 0;
    b.store.subscribe(() => (heard += 1));
    a.write(() => a.store.save("Board", ""));
    expect(heard).toBe(1);
    expect(b.store.entries()!.some((e) => "name" in e && e.name === "Board")).toBe(true);
  });
});

describe("what a view names that the data no longer holds", () => {
  const known: Known = {
    ruleIds: new Set(["additive_u", "additive_no_u"]),
    defaultRule: "additive_u" as RuleId,
    schoolKeys: new Set(["k1"]),
  };
  it("names the keys the data dropped, and nothing for defaults, good values or keys it does not know (14)", () => {
    expect(droppedKeys("school=nope&rule=ghost&place=upper", known)).toEqual(["rule", "school"]);
    expect(droppedKeys("rule=additive_u&school=k1&view=queue&junk=1", known)).toEqual([]);
    expect(droppedKeys("compare=ghost", known)).toEqual(["compare"]);
  });
});

describe("a saved view's link", () => {
  it("names the view by what it is, so the same view has the same name in any list (15)", () => {
    const board = viewIdOf({ seed: null, name: "Board", q: "school=k1" });
    expect(board).toMatch(/^[0-9a-z]{4,10}$/);
    expect(viewIdOf({ seed: null, name: "Board", q: "school=k1" })).toBe(board);
    expect(viewIdOf({ seed: null, name: "Board", q: "school=k2" })).not.toBe(board);
    expect(viewIdOf({ seed: null, name: "Other", q: "school=k1" })).not.toBe(board);
    const range = viewIdOf({ seed: "range", name: null, q: "school=k1" });
    expect(viewIdOf({ seed: "range", name: null, q: "school=k1" })).toBe(range);
    const list = resolve([{ seed: "top" }, { name: "Board", q: "school=k1" }], { top: "" });
    expect(list.map((v) => v.id)).toEqual([viewIdOf({ seed: "top", name: null, q: "" }), board]);
  });
});
