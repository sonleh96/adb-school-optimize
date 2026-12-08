/**
 * Back on the map screen, over every sequence of five things a reader can press, from the plain list and from links.
 *
 * What could go wrong:
 *  1. Back leaves the tool, or skips a step, while something the reader opened is still open.
 *  2. A Back does nothing, because a closed view left its entry behind.
 *  3. Closing a view goes back too far, even out of the tool, because a view a link opened was counted as having an
 *     entry.
 *  4. Switching List and Map under the panel loses the panel's earlier view.
 *  5. A reload forgets any of this.
 */
import { describe, expect, it } from "vitest";

import {
  type BrowserHistory,
  type WorkspaceStore,
  createWorkspaceStore,
} from "@/lib/screening/workspace/store";
import type { RuleId } from "@/lib/screening/types";

const STARTS = [
  "",
  "?school=k1",
  "?fill=open",
  "?school=k1&fill=open",
  "?panel=export",
  "?panel=export&school=k1",
];
/** What the screen's own buttons set. Escape sets what the button that closes the view on top does. */
const PRESS = {
  card: { school: "k2" },
  "close card": { school: null },
  sheet: { panel: "export" },
  "close sheet": { panel: null },
  map: { pane: "map" },
  list: { pane: "list" },
  panel: { school: null, fill: "open" },
  "fill in": { fill: "open" },
  choose: { school: "k1", fill: "open" },
  add: { school: null, fill: "new" },
  "all your schools": { school: null, fill: "open" },
  send: { fill: "send" },
  "close panel": { fill: null },
} as const;
type Move = keyof typeof PRESS | "back" | "forward" | "reload";
/** What closes a view just opened. */
const CLOSES: Partial<Record<Move, Move>> = {
  card: "close card",
  sheet: "close sheet",
  map: "list",
  panel: "close panel",
  "fill in": "close panel",
  add: "all your schools",
  choose: "all your schools",
};

/** A browser tab that opened the map screen from another page. */
class Tab {
  private entries: { search: string; state: unknown }[];
  private at = 0;
  private going = 0;
  private left = false;
  private store!: WorkspaceStore;

  constructor(start: string, path: readonly Move[] = []) {
    this.entries = [{ search: start, state: null }];
    this.load();
    path.forEach((move) => this.press(move));
  }

  private load() {
    const entry = () => this.entries[this.at];
    const write = (add: 0 | 1) => (state: unknown, _title: string, href?: string | URL | null) => {
      this.at += add;
      const next = { search: String(href).replace("/screening", ""), state };
      this.entries.splice(this.at, add ? this.entries.length : 1, next);
    };
    const history = {
      replaceState: write(0),
      pushState: write(1),
      go: (by = 0) => void (this.going += by),
    } as BrowserHistory;
    Object.defineProperty(history, "state", { get: () => entry().state });
    const location = { search: "", pathname: "/screening", hash: "" };
    Object.defineProperty(location, "search", { get: () => entry().search });
    this.store = createWorkspaceStore("additive_no_u" as RuleId);
    this.store.attachUrl(location, history);
  }

  press(move: Move) {
    if (this.left) return;
    if (move === "reload") this.load();
    else if (move === "back") this.going = -1;
    else if (move === "forward") this.going = 1;
    else this.store.setState(PRESS[move]);
    // The browser goes once the script that asked for it has ended, and then says so.
    while (this.going && !this.left) {
      this.at += this.going;
      this.going = 0;
      this.left = this.at < 0;
      if (!this.left) this.store.readUrl();
    }
  }

  get screen() {
    const { school, panel, pane, fill } = this.store.snapshot();
    return this.left ? "another page" : [school, panel, pane, fill].join();
  }

  /** What can be pressed on the screen as it is. */
  moves(phone: boolean): Move[] {
    const { school, panel, pane, fill } = this.store.snapshot();
    const on: Move[] = this.at < this.entries.length - 1 ? ["back", "reload", "forward"] : ["back", "reload"];
    if (panel) return [...on, "close sheet"];
    on.push("sheet");
    if (phone) on.push(pane === "map" ? "list" : "map");
    if (fill === "open" && !school) return [...on, "close panel", "choose", "add"];
    if (fill)
      return [...on, "close panel", "all your schools", ...(fill === "send" ? [] : ["send" as const])];
    return school ? [...on, "close card", "fill in"] : [...on, "card", "panel"];
  }
}

describe.each([
  ["a phone", true],
  ["a wide screen", false],
])("Back on %s", (_name, phone) => {
  it.each(STARTS)("undoes what was opened, and nothing else, from /screening%s", (start) => {
    const wrong: string[] = [];
    let checked = 0;
    const walk = (path: readonly Move[]) => {
      const here = new Tab(start, path);
      if (here.screen === "another page") return;
      const after = (...more: Move[]) => new Tab(start, [...path, ...more]).screen;
      const say = (ok: boolean, what: string) => {
        checked += 1;
        if (!ok) wrong.push(`${path.join(" > ") || "at once"}: ${what}`);
      };
      const back = after("back");
      say(back !== here.screen, "Back does nothing");
      for (const move of here.moves(phone)) {
        if (move !== "back") say(after(move) !== "another page", `${move} leaves the tool`);
        if (move === "reload") say(after("reload", "back") === back, "a reload changes where Back goes");
        const close = CLOSES[move];
        if (close) {
          say(after(move, "back") === here.screen, `Back does not undo ${move}`);
          if (after(move, close) === here.screen)
            say(after(move, close, "back") === back, `${move}, then ${close}, changes where Back goes`);
        }
        if (path.length < 4) walk([...path, move]);
      }
    };
    walk([]);
    expect(wrong.slice(0, 12)).toEqual([]);
    expect(checked).toBeGreaterThan(500);
  });
});

it("passes the panel's first view on the way back when List was chosen over its form", () => {
  const tab = new Tab("", ["map", "panel", "choose", "list"]);
  const seen = ["back", "back", "back"].map(() => (tab.press("back"), tab.screen));
  expect(seen).toEqual([",,map,open", ",,map,", ",,list,"]);
});
