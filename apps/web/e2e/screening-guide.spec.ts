/**
 * The guide rail, on the fixture datasets. Failure modes and the test for each (notes/final.md, "Interaction checks,
 * mapped to failure modes"):
 *  1. A first-time user lands on a closed rail, or a returning user is taught twice   -> "a first visit ..." and
 *     "a returning visitor ..."
 *  2. A guide step lands on the wrong screen, or a pasted link does not reproduce it   -> "every step sets ..." and
 *     "a pasted link ..."
 *  3. A ring points at nothing, or a step says the screen moved on when it has not    -> "every step sets ..."
 *  4. A step that follows the selection does not retitle for the school chosen, or keeps it past a school it
 *     cannot explain                                                                   -> "a step that follows ..."
 *  5. The screen moves on and the rail does not say so, or cannot put it back          -> "when the screen moves on ..."
 *  6. Presenting breaks the sequence, or first-time users see two counters or key hints -> "presenting ..." and
 *     "one counter ..."
 *  7. A guide whose example the data lacks is offered, or the rail breaks on one school (R13) -> "on data with one school ..."
 *  8. A long or one-letter name leaves the rail or reads as punctuation (R7, R18, R23) -> "worst-case names ..."
 *  9. The guide copy fails to download and the rail is stuck                           -> "a failed download ..."
 * 10. Guides can be started before there is anything to guide (R14)                    -> "with no schools ..."
 * 11. The narrow layout keeps the rail beside the map, or a map step hides the map     -> "in the narrow layout ..."
 * 12. A link to guide 5 is dropped when the rules answer after the list, so the screen opens without the step
 *                                                                                      -> "a link to guide 5 ..."
 * 13. Start here cannot be put away from its top, comes back on the next visit once hidden, cannot be brought back
 *     from Help, or a guide link no longer opens it                                    -> "Hide puts Start here away ..."
 * 14. Junk or blocked storage breaks the screen, hides Start here from a first-time reader, or stops Hide working
 *                                                                                      -> "with junk storage ...", "with blocked storage ..."
 * 15. The school need step leaves the line under each part, which compares its record with the list, unexplained
 *                                                                                      -> "the school need step ..."
 * 16. The range step names a figure the range schools do not lack, such as air quality alone
 *                                                                                      -> "the range step names ..."
 * 17. Guide 6 takes the keyboard from Next as the panel opens, replaces what the reader entered with an empty form, or
 *     says the screen moved on when they go on to Send                                 -> "guide 6 stays with ..."
 * 18. On a phone the open panel folds guide 6 away, leaves no room for the form, or All guides shows nothing
 *                                                                                      -> "guide 6 shows beside ..."
 */
import type { Page } from "@playwright/test";

import {
  MAIN_RULE,
  ORDERED,
  expect,
  helpButton,
  helpItem,
  keyOf,
  markAt,
  settledMark,
  openWorkspace,
  test,
  useMockDataset,
  waitForMap,
} from "./screening-helpers";

test.use({ viewport: { width: 1600, height: 1000 }, firstVisit: true });
test.describe.configure({ timeout: 90_000 });

const MEMORY = "rise-screening-guides-v1";
const rail = (page: Page) => page.getByTestId("guide-rail");
const stepTitle = (page: Page) => page.getByTestId("guide-step-title");
const railState = (page: Page) =>
  page.evaluate(
    () => window.__screeningGuide!.snapshot().state.rail as { kind: string; guide?: string; step?: number }
  );
const workspace = (page: Page) => page.evaluate(() => window.__screeningWorkspace!.getState());
const ringCount = (page: Page) => page.locator("[data-testid=guide-rings] > div").count();

async function ready(page: Page, search = "") {
  await openWorkspace(page, search || "?");
  await expect(page.locator("[data-region=ranked-list], [data-region=queue-list]").first()).toBeAttached();
}

/** Waits until the rings have settled on at least one region. */
async function ringed(page: Page) {
  await expect.poll(() => ringCount(page), { timeout: 10_000 }).toBeGreaterThan(0);
}

test("a first visit opens the rail at its start, with the guides the data can teach", async ({ page }) => {
  await ready(page);
  await expect(rail(page).getByRole("heading", { name: "What do you want to find out?" })).toBeVisible();
  await expect(rail(page).locator("button[data-guide]")).toHaveCount(6);
  await expect(rail(page).getByRole("button", { name: /How this works/ })).toBeVisible();
  // The rail's place comes out of the map, not out of the list: the column starts at the rail's edge.
  const railBox = (await rail(page).boundingBox())!;
  const column = (await page.locator("[data-slot=column]").boundingBox())!;
  expect(railBox.width).toBe(312);
  expect(column.x).toBeGreaterThanOrEqual(railBox.x + railBox.width);
  // Explore on my own closes it and remembers, so the next visit starts closed.
  await rail(page).getByRole("button", { name: "Explore on my own" }).click();
  await expect(rail(page)).toHaveCount(0);
  await page.reload();
  await openWorkspace(page, "?");
  await expect(rail(page)).toHaveCount(0);
  await expect(await helpItem(page, "Guides")).toBeEnabled();
});

test("Hide puts Start here away from its top, a reload keeps it away, and Help then Guides brings it back", async ({
  page,
}) => {
  await ready(page);
  const start = rail(page).getByRole("heading", { name: "What do you want to find out?" });
  await expect(start).toBeVisible();
  // Hide sits at the top of the panel, above everything it would otherwise have to scroll past.
  const hide = rail(page).getByRole("button", { name: "Hide the guides" });
  const hideBox = (await hide.boundingBox())!;
  expect(hideBox.y).toBeLessThan((await start.boundingBox())!.y);
  await hide.click();
  await expect(rail(page)).toHaveCount(0);
  // Focus goes to Help, where the guides come back from.
  await expect(helpButton(page)).toBeFocused();
  const kept = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)!), MEMORY);
  expect(kept.seen).toBe(true);
  // The column takes the rail's place.
  await expect.poll(async () => (await page.locator("[data-slot=column]").boundingBox())!.x).toBeLessThan(40);

  await page.reload();
  await openWorkspace(page, "?");
  await expect(rail(page)).toHaveCount(0);
  expect(new URL(page.url()).search).toBe("");

  await (await helpItem(page, "Guides")).click();
  await expect(start).toBeVisible();
  await expect(await helpItem(page, /^Guides/)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");

  // A link that names a guide opens it, hidden or not; one that names the start list opens that.
  await page.goto("/screening?guide=q2&gstep=1");
  await expect(stepTitle(page)).toBeVisible();
  await page.goto("/screening?guide=start");
  await expect(start).toBeVisible();
});

for (const [kind, script] of [
  [
    "junk",
    ([key]: string[]) => {
      window.localStorage.setItem(key, "{not json");
    },
  ],
  [
    "blocked",
    () => {
      Storage.prototype.getItem = () => {
        throw new DOMException("blocked", "SecurityError");
      };
      Storage.prototype.setItem = () => {
        throw new DOMException("blocked", "SecurityError");
      };
    },
  ],
] as const) {
  test(`with ${kind} storage the screen still opens on Start here, and Hide still puts it away`, async ({
    page,
    context,
  }) => {
    await context.addInitScript(script, [MEMORY]);
    await ready(page);
    await expect(rail(page).getByRole("heading", { name: "What do you want to find out?" })).toBeVisible();
    await expect(page.locator(`${ORDERED} button`).first()).toBeVisible();
    await rail(page).getByRole("button", { name: "Hide the guides" }).click();
    await expect(rail(page)).toHaveCount(0);
    // Nothing remembers it, but the screen goes on working: Help still brings the guides back.
    await (await helpItem(page, "Guides")).click();
    await expect(rail(page).locator("button[data-guide]")).toHaveCount(6);
  });
}

/** Holds the page's scripts back, so the server's HTML is on screen before the page runs, as on a slow laptop. */
const slowScripts = (page: Page) =>
  page.route(/\/_next\/static\/chunks\/.*\.js$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });

test("a first visit paints with the rail's place already kept, so nothing moves sideways when the page runs", async ({
  page,
}) => {
  await slowScripts(page);
  await page.goto("/screening", { waitUntil: "domcontentloaded" });
  // Before any of the page's scripts have run, the server's HTML already leaves the rail's width free.
  const left = await page
    .locator("[data-slot=stage]")
    .evaluate((stage) => stage.getBoundingClientRect().left);
  expect(left).toBe(312);
  expect(await page.evaluate(() => typeof window.__screeningGuide)).toBe("undefined");
  await waitForMap(page);
  expect((await page.locator("[data-slot=stage]").boundingBox())!.x).toBe(312);
});

test("a returning visitor starts with the rail closed and sees what they have seen", async ({
  page,
  context,
}) => {
  await context.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    [MEMORY, JSON.stringify({ seen: true, done: ["q1", "q2"], last: { guide: "q5", step: 2 } })]
  );
  await ready(page);
  await expect(rail(page)).toHaveCount(0);
  const guides = await helpItem(page, /^Guides/);
  await expect(guides).toContainText("2 of 6 seen");
  await guides.click();
  await expect(rail(page).getByText("Guides", { exact: true })).toBeVisible();
  const rows = rail(page).locator("button[data-guide]");
  await expect(rows.nth(0)).toContainText("Seen");
  await expect(rows.nth(1)).toContainText("Seen");
  await expect(rows.nth(3)).toContainText("3-step guide");
  await expect(rows.nth(4)).toContainText("Step 2 of 4");
  await expect(rail(page).getByRole("button", { name: "Close guides" })).toBeVisible();
});

/** What each step must leave on screen: the workspace keys it sets, and a region its ring is round. */
const SCRIPT: { guide: string; step: number; state: Record<string, unknown>; shows: string }[] = [
  { guide: "q1", step: 1, state: { rule: "additive_no_u", school: null, view: "ranked" }, shows: ORDERED },
  {
    guide: "q1",
    step: 2,
    state: { rule: "additive_no_u", school: null },
    shows: "[data-region=rule-identity]",
  },
  { guide: "q1", step: 3, state: { rule: "additive_no_u", school: null }, shows: "[data-region=legend]" },
  {
    guide: "q1",
    step: 4,
    state: { rule: "additive_no_u", school: null, panel: null },
    shows: "[data-region=export-button]",
  },
  {
    guide: "q2",
    step: 1,
    state: { rule: "additive_no_u", view: "ranked" },
    shows: "[data-region=inspector-why]",
  },
  { guide: "q2", step: 2, state: { rule: "additive_no_u" }, shows: "[data-region=need-box]" },
  { guide: "q2", step: 3, state: { rule: "additive_no_u" }, shows: "[data-region=inspector-breakdown]" },
  { guide: "q3", step: 1, state: { rule: "additive_no_u" }, shows: "[data-region=inspector-place]" },
  { guide: "q3", step: 2, state: { rule: "additive_no_u", school: null }, shows: "[data-region=list-order]" },
  {
    guide: "q3",
    step: 3,
    state: { rule: "additive_no_u", school: null },
    shows: "[data-region=legend-range]",
  },
  { guide: "q4", step: 1, state: { view: "queue", school: null }, shows: "[data-region=queue-list]" },
  {
    guide: "q4",
    step: 2,
    state: { view: "queue", qgroup: "evidence" },
    shows: "[data-region=queue-missing]",
  },
  { guide: "q4", step: 3, state: { view: "queue" }, shows: "[data-region=inspector-place]" },
  {
    guide: "q5",
    step: 1,
    state: { rule: "additive_no_u", compare: "additive_u" },
    shows: "[data-region=changed-lead]",
  },
  {
    guide: "q5",
    step: 2,
    state: { rule: "additive_no_u", compare: "additive_u" },
    shows: "[data-region=rule-switch]",
  },
  {
    guide: "q5",
    step: 3,
    state: { rule: "additive_no_u", compare: "additive_u" },
    shows: "[data-region=changed-example]",
  },
  {
    guide: "q5",
    step: 4,
    state: { rule: "additive_no_u", compare: "additive_u" },
    shows: "[data-region=rule-switch]",
  },
  { guide: "q6", step: 1, state: { fill: "open", school: null }, shows: "[data-region=fill-start]" },
  { guide: "q6", step: 2, state: { fill: "open", view: "queue" }, shows: "[data-region=school-form]" },
  { guide: "q6", step: 3, state: { fill: "new", school: null }, shows: "#own-name" },
  { guide: "q6", step: 4, state: { fill: "new", school: null }, shows: "[data-region=fill-submit]" },
];

test("every step sets its screen, rings what it points at and says nothing has moved on, through Next to the end", async ({
  page,
}) => {
  await ready(page);
  await rail(page).locator("button[data-guide=q1]").click();
  for (const [index, expected] of SCRIPT.entries()) {
    await expect
      .poll(() => railState(page))
      .toEqual({ kind: "step", guide: expected.guide, step: expected.step });
    await expect(page).toHaveURL(new RegExp(`guide=${expected.guide}&gstep=${expected.step}`));
    await expect.poll(() => workspace(page)).toMatchObject(expected.state);
    await expect(page.locator(expected.shows).first()).toBeVisible();
    await ringed(page);
    await expect(page.getByTestId("guide-drift")).toHaveCount(0);
    const next = rail(page).getByRole("button", { name: /^(Next|Next guide|Finish)$/ });
    if (index < SCRIPT.length - 1) await next.click();
  }
  // Finish closes the rail and counts every guide as seen.
  await rail(page).getByRole("button", { name: "Finish", exact: true }).click();
  await expect(rail(page)).toHaveCount(0);
  const memory = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)!), MEMORY);
  expect(memory.done).toEqual(["q1", "q2", "q3", "q4", "q5", "q6"]);
});

test("opening a guide moves focus to its step, and closing the rail hands focus to Help, which holds Guides", async ({
  page,
}) => {
  await ready(page);
  await rail(page).locator("button[data-guide=q2]").click();
  await expect(stepTitle(page)).toBeFocused();
  await rail(page).getByRole("button", { name: "Skip this guide" }).click();
  await expect(rail(page)).toHaveCount(0);
  await expect(helpButton(page)).toBeFocused();
  // By keyboard too: Help, then Guides past the questions people ask, opens the start list with its title focused,
  // and Enter on a guide focuses its step.
  await page.keyboard.press("Enter");
  const guides = page.locator("#screening-help-menu [data-region=guides]");
  for (let tab = 0; tab < 12 && !(await guides.evaluate((el) => el === document.activeElement)); tab += 1)
    await page.keyboard.press("Tab");
  await expect(guides).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(rail(page).getByRole("heading", { name: "What do you want to find out?" })).toBeFocused();
  await rail(page).locator("button[data-guide=q1]").focus();
  await page.keyboard.press("Enter");
  await expect(stepTitle(page)).toBeFocused();
});

test("rings follow a scrolled panel at once and ease only between steps", async ({ page }) => {
  await ready(page, "?guide=q1&gstep=1");
  await ringed(page);
  const ring = page.locator("[data-testid=guide-rings] > div").first();
  await expect(ring).not.toHaveAttribute("data-moving", /.*/);
  // The ring is cut to the list's visible part, so as the rows scroll up its lower edge rises with them.
  const bottom = async () => {
    const box = (await ring.boundingBox())!;
    return Math.round(box.y + box.height);
  };
  const before = await bottom();
  await page.locator("#screening-list").evaluate((list) => (list.scrollTop = 40));
  await expect.poll(bottom).toBe(before - 40);
  await expect(ring).not.toHaveAttribute("data-moving", /.*/);
  await rail(page).getByRole("button", { name: "Next", exact: true }).click();
  await expect(ring).toHaveAttribute("data-moving");
  await expect(ring).not.toHaveAttribute("data-moving", /.*/);
});

test("a step left on screen stops measuring once its rings have settled", async ({ page }) => {
  await ready(page, "?guide=q1&gstep=2");
  await ringed(page);
  await page.waitForTimeout(800);
  // Every layout read on the page for one idle second: a ring that measures each frame would read about sixty times.
  const reads = await page.evaluate(async () => {
    let count = 0;
    const read = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      count += 1;
      return read.call(this);
    };
    await new Promise((resolve) => setTimeout(resolve, 1000));
    Element.prototype.getBoundingClientRect = read;
    return count;
  });
  expect(reads).toBeLessThan(5);
});

test("opening the rail after the map brought a school into view frames the country in the room the map has", async ({
  page,
}) => {
  await ready(page, "?guide=off");
  // A school whose dot lies outside the clear part the card will leave, so selecting it moves the map to it.
  const keys = await page
    .locator(`${ORDERED} button`)
    .evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.schoolKey!));
  let outside: string | null = null;
  for (const key of keys) {
    const at = await markAt(page, key);
    if (at && (at.x < 472 || at.x > 1600 - 448)) {
      outside = key;
      break;
    }
  }
  expect(outside).not.toBeNull();
  await page.locator(`[data-school-key="${outside}"]`).click();
  await expect(page.locator("[data-region=inspector]")).toBeVisible();
  // The map has moved to the school and stopped there.
  const settled = await settledMark(page, outside!);
  expect(settled.x).toBeGreaterThanOrEqual(472);
  expect(settled.x).toBeLessThanOrEqual(1600 - 448);
  // The rail makes the list step aside for the card, and the map frames the country again in what is left. That fit
  // must not also count the room the earlier move asked for (MapLibre warns, and the test's console check fails).
  await (await helpItem(page, "Guides")).click();
  await expect(page.locator("[data-slot=column]")).toHaveAttribute("inert", "");
  await expect(page.getByTestId("screening-map")).toHaveAttribute("data-map-moving", "false");
  await page.waitForTimeout(500);
});

test("a pasted link to a step reproduces its screen", async ({ page }) => {
  await ready(page, "?guide=q4&gstep=3");
  await expect(stepTitle(page)).toContainText("What");
  await expect.poll(() => workspace(page)).toMatchObject({ view: "queue" });
  const { school } = await workspace(page);
  expect(school).not.toBeNull();
  await expect(page.locator("[data-region=inspector]")).toBeVisible();
  await expect(page.locator(`[data-school-key="${school}"]`)).toHaveAttribute("aria-pressed", "true");
  // A link to the urgency guide puts the main rule on screen with What changed against the rule with urgency.
  await ready(page, "?guide=q5&gstep=1");
  await expect(page.locator("[data-region=changed-lead]")).toBeVisible();
  await expect.poll(() => workspace(page)).toMatchObject({ rule: "additive_no_u", compare: "additive_u" });
});

test("the school need step says what the last line under each part is", async ({ page }) => {
  await ready(page, "?guide=q2&gstep=2");
  await expect(rail(page)).toContainText(
    "Under each part, a line compares the school's record with the other schools in the list."
  );
  await expect(page.locator("[data-region=need-box] [data-region=need-standing]")).toHaveCount(5);
});

test("a step that follows the selection retitles for the school chosen and keeps it on the next step", async ({
  page,
}) => {
  await ready(page, "?guide=q2&gstep=1");
  await expect(page.locator("[data-region=inspector]")).toBeVisible();
  // Beside the list and the map, the step offers its Try it.
  await expect(rail(page).getByText("Try it")).toBeVisible();
  const first = (await stepTitle(page).textContent())!;
  // The list may have stepped aside for the card; choose the next school from the card itself.
  await page.getByRole("button", { name: "Next school" }).click();
  await expect(stepTitle(page)).not.toHaveText(first);
  const chosen = (await workspace(page)).school;
  const name = await page.locator("[data-region=inspector] h2").textContent();
  await expect(stepTitle(page)).toContainText(name!);
  await expect(page.getByTestId("guide-drift")).toHaveCount(0);
  await rail(page).getByRole("button", { name: "Next", exact: true }).click();
  await expect.poll(async () => (await workspace(page)).school).toBe(chosen);
});

test("when the screen moves on from a step the rail says so, and puts it back", async ({ page }) => {
  // The other rule's list is still loading when the step puts its own rule back, so the page cancels that read, as
  // it does whenever a reader switches rules faster than a list loads. A cancelled read is no failure of the page.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/v1\/screening\/results\?rule=benchmark$/, async (route) => {
    await held;
    await route.continue().catch(() => undefined);
  });
  await ready(page, "?guide=q1&gstep=2");
  await ringed(page);
  await page.evaluate(() => window.__screeningWorkspace!.setState({ rule: "benchmark" }));
  await expect(page.getByTestId("guide-drift")).toContainText("The screen has moved on from this step.");
  await page.getByRole("button", { name: "Show this step again" }).click();
  await expect.poll(async () => (await workspace(page)).rule).toBe("additive_no_u");
  await expect(page.getByTestId("guide-drift")).toHaveCount(0);
  release();
  // Every key a step sets counts: opening the scope detail moves the screen on too.
  await page.evaluate(() => window.__screeningWorkspace!.setState({ scope: true }));
  await expect(page.getByTestId("guide-drift")).toBeVisible();
  await page.getByRole("button", { name: "Show this step again" }).click();
  await expect.poll(async () => (await workspace(page)).scope).toBe(false);
});

test("presenting widens the rail, shows Up next and the key hints, and Page Down and Page Up cross guides", async ({
  page,
}) => {
  await ready(page, "?guide=q1&gstep=4");
  // One counter, and no key hints, before presenting.
  await expect(rail(page).getByText("Step 4 of 4", { exact: true })).toBeVisible();
  await expect(rail(page).locator("kbd")).toHaveCount(0);
  await expect(rail(page).getByText("Page Down for next")).toHaveCount(0);
  await expect(rail(page).getByText(/Guide \d of \d/)).toHaveCount(0);

  await rail(page).getByRole("button", { name: "Presentation mode" }).click();
  await expect(page).toHaveURL(/present=1/);
  expect((await rail(page).boundingBox())!.width).toBe(400);
  await expect(rail(page).locator("kbd")).toHaveText("PgDn");
  await expect(rail(page).getByText("Page Down for next")).toBeVisible();
  await expect(rail(page).getByText("Up next")).toBeVisible();

  await page.keyboard.press("PageDown");
  await expect.poll(() => railState(page)).toEqual({ kind: "step", guide: "q2", step: 1 });
  await page.keyboard.press("PageUp");
  await expect.poll(() => railState(page)).toEqual({ kind: "step", guide: "q1", step: 4 });
  // Back crosses guides too while presenting.
  await page.keyboard.press("PageDown");
  await rail(page).getByRole("button", { name: "Back" }).click();
  await expect.poll(() => railState(page)).toEqual({ kind: "step", guide: "q1", step: 4 });
  await rail(page).getByRole("button", { name: "Leave presentation mode" }).click();
  expect((await rail(page).boundingBox())!.width).toBe(312);
});

test("a link to guide 5 lands on its step when the rules answer after the list", async ({ page }) => {
  // The list is asked for beside the rules; held back, the rules come in after it.
  await page.route("**/api/v1/screening/rules", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.goto("/screening?guide=q5&gstep=1");
  await expect(stepTitle(page)).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => railState(page)).toEqual({ kind: "step", guide: "q5", step: 1 });
  await expect(page.locator("[data-region=changed-lead]")).toBeVisible();
});

test("on data with one school the rail offers the guides it can teach and they run", async ({
  page,
  context,
}) => {
  await useMockDataset(context, "one");
  await page.goto("/screening");
  await expect(rail(page).locator("button[data-guide]")).toHaveCount(4);
  await expect(rail(page).locator("button[data-guide=q3], button[data-guide=q4]")).toHaveCount(0);
  for (const guide of ["q1", "q2", "q5", "q6"]) {
    await page.goto(`/screening?guide=${guide}&gstep=1`);
    await expect(stepTitle(page)).toBeVisible();
    await expect(page.getByTestId("guide-drift")).toHaveCount(0);
  }
  // A link to a guide the data cannot teach falls back to the start.
  await page.goto("/screening?guide=q3&gstep=2");
  await expect(rail(page).getByRole("heading", { name: "What do you want to find out?" })).toBeVisible();
});

test("worst-case names stay inside the rail and read as names", async ({ page, context }) => {
  await useMockDataset(context, "worst-names");
  for (const link of [
    "?guide=start",
    "?guide=q1&gstep=1",
    "?guide=q2&gstep=1",
    "?guide=q3&gstep=2",
    "?guide=q4&gstep=3",
    "?guide=q6&gstep=2",
  ]) {
    await page.goto(`/screening${link}`);
    await expect(rail(page).locator("aside")).toBeVisible();
    await expect(rail(page).locator("[aria-busy=true]")).toHaveCount(0);
    const spills = await rail(page).evaluate((root) =>
      [...root.querySelectorAll("*")]
        .filter(
          (el) =>
            el.clientWidth > 1 &&
            !el.closest("[aria-hidden=true]") &&
            el.scrollWidth > el.clientWidth + 1 &&
            getComputedStyle(el).overflowX !== "auto"
        )
        .map((el) => `${el.tagName}.${el.className}: ${el.textContent?.slice(0, 40)}`)
    );
    expect(spills, link).toEqual([]);
    const text = (await rail(page).textContent()) ?? "";
    expect(text, link).not.toMatch(/\bnull\b|undefined|NaN|—/);
  }
  // Names in a step's sentences are set apart, so even a one-letter name reads as a name (R18).
  await page.goto("/screening?guide=q1&gstep=1");
  const names = rail(page).locator("[data-testid=guide-step-body] [data-name-kind=school]");
  await expect(names).toHaveCount(3);
});

test("a failed download of the guide copy says so, and Retry loads it", async ({ page, problems }) => {
  // The guide copy's chunk fails until the person asks again.
  let allowed = false;
  let failures = 0;
  await page.route(/\/_next\/static\/chunks\/.*\.js$/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (!allowed && body.includes("What do you want to find out?")) {
      failures += 1;
      return route.abort();
    }
    return route.fulfill({ response, body });
  });
  await page.goto("/screening");
  await waitForMap(page);
  await expect(rail(page).getByRole("alert")).toContainText("Some of the information did not load");
  allowed = true;
  await rail(page).getByRole("button", { name: "Retry" }).click();
  await expect(rail(page).getByRole("heading", { name: "What do you want to find out?" })).toBeVisible();
  expect(failures).toBeGreaterThan(0);
  // The aborted chunk is the failure this test provokes.
  problems.splice(0, problems.length, ...problems.filter((p) => !/requestfailed|ERR_FAILED/.test(p)));
});

test("a failed download of a layer's own code says so, and Retry loads it again", async ({
  page,
  problems,
}) => {
  // The rail's own code fails, however often it is asked for, until the person presses Retry; Retry must ask for it
  // again rather than show the same failure.
  let allowed = false;
  let failures = 0;
  await page.route(/\/_next\/static\/chunks\/.*\.js$/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (!allowed && body.includes("guide-step-title")) {
      failures += 1;
      return route.abort();
    }
    return route.fulfill({ response, body });
  });
  await page.goto("/screening");
  await waitForMap(page);
  await expect(rail(page).getByRole("alert")).toContainText("Some of the information did not load");
  allowed = true;
  await rail(page).getByRole("button", { name: "Retry" }).click();
  await expect(rail(page).getByRole("heading", { name: "What do you want to find out?" })).toBeVisible();
  expect(failures).toBeGreaterThan(0);
  // The aborted chunk, and React's report of the error the boundary caught, are what this test provokes.
  problems.splice(
    0,
    problems.length,
    ...problems.filter(
      (p) => !/requestfailed|ERR_FAILED|ChunkLoadError|Failed to load chunk|Loading chunk/i.test(p)
    )
  );
});

test("Page Down and Page Up stay with How this works and the glossary while either is open", async ({
  page,
}) => {
  await ready(page, "?guide=q1&gstep=2&page=how");
  const main = page.getByRole("main", { name: "How this works" });
  await expect(main.locator("section h2")).toHaveCount(6);
  await page.keyboard.press("PageDown");
  await expect(main).toBeVisible();
  expect(await railState(page)).toEqual({ kind: "step", guide: "q1", step: 2 });
  await page.getByRole("button", { name: "Back to the map" }).click();
  await expect(main).toHaveCount(0);
  await (await helpItem(page, "Glossary of terms")).click();
  const drawer = page.getByRole("complementary", { name: "Glossary of terms" });
  await drawer.getByRole("button", { name: "Rank in the list", exact: true }).click();
  await page.keyboard.press("PageUp");
  await expect(drawer).toBeVisible();
  expect(await railState(page)).toEqual({ kind: "step", guide: "q1", step: 2 });
});

test("with no schools the guides cannot be started", async ({ page, context, problems }) => {
  await useMockDataset(context, "empty");
  await page.goto("/screening");
  await expect(page.getByText("No school data has been loaded yet")).toBeVisible();
  await expect(rail(page).locator("button[data-guide]")).toHaveCount(0);
  await rail(page).getByRole("button", { name: "Explore on my own" }).click();
  await expect(await helpItem(page, "Guides")).toBeDisabled();
  await expect(await helpItem(page, "Explain this screen")).toBeDisabled();
  // The empty dataset answers its reads with the empty-store 404s this test is about.
  problems.splice(0, problems.length, ...problems.filter((p) => !/404/.test(p)));
});

test.describe("in the narrow layout", () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  test("the rail takes the map band's place, a step on the map shows the band, and nothing scrolls sideways", async ({
    page,
  }) => {
    await ready(page, "?guide=q2&gstep=1");
    const band = (await rail(page).boundingBox())!;
    expect(band.y).toBe(56);
    expect(band.width).toBe(768);
    // Guide 2 opens the card over the list region, so its Try it (the list, the map) is not offered here.
    await expect(stepTitle(page)).toBeVisible();
    await expect(rail(page).getByText("Try it")).toHaveCount(0);
    await expect(rail(page).getByRole("button", { name: "Presentation mode" })).toHaveCount(0);
    // Guide 2 left a card over the list region, so All guides brings Start here back in the band, in full.
    await rail(page).getByRole("button", { name: "All guides" }).click();
    await rail(page).locator("button[data-guide=q1]").click();
    await rail(page).getByRole("button", { name: "Next", exact: true }).click();
    await rail(page).getByRole("button", { name: "Next", exact: true }).click();
    // Guide 1 step 3 points at the map: the band returns under a one-line guide bar.
    await expect(page.getByTestId("guide-compact")).toBeVisible();
    await expect(page.getByTestId("screening-map")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth)).toBe(true);
    await page.getByTestId("guide-compact").getByRole("button", { name: "Next", exact: true }).click();
    // Guide 1 step 4 points at Download or print the list, which the narrow layout keeps in its menu: the ring is round
    // the menu's button.
    await expect.poll(() => railState(page)).toEqual({ kind: "step", guide: "q1", step: 4 });
    await ringed(page);
    const menu = (await page.getByRole("button", { name: "Menu" }).boundingBox())!;
    // The ring moves from the last step's place; once it settles it holds the whole button.
    await expect
      .poll(async () => {
        const ring = (await page.locator("[data-testid=guide-rings] > div").first().boundingBox())!;
        return (
          ring.x <= menu.x &&
          ring.y <= menu.y &&
          ring.x + ring.width >= menu.x + menu.width &&
          ring.y + ring.height >= menu.y + menu.height
        );
      })
      .toBe(true);
    await rail(page).getByRole("button", { name: "Next guide", exact: true }).click();
    await expect.poll(() => railState(page)).toEqual({ kind: "step", guide: "q2", step: 1 });
  });
});

test("while the guide copy downloads, the rail, the page and the glossary say what is loading", async ({
  page,
}) => {
  // Hold the guide copy's chunk until the test lets it go.
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/_next\/static\/chunks\/.*\.js$/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (body.includes("What do you want to find out?")) await held;
    return route.fulfill({ response, body });
  });
  // Not the load event: when the held chunk starts before it, the load event waits for the release, which waits
  // for the load event.
  await page.goto("/screening", { waitUntil: "domcontentloaded" });
  await waitForMap(page);
  await expect(rail(page).getByRole("status")).toHaveText("Loading the guide");
  await expect(rail(page).locator("[aria-busy=true]")).toHaveCount(1);

  await (await helpItem(page, "Glossary of terms")).click();
  await expect(page.getByRole("complementary", { name: "Glossary of terms" }).getByRole("status")).toHaveText(
    "Loading the glossary"
  );

  await page.keyboard.press("Escape");
  await (await helpItem(page, "How this works")).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Loading How this works");

  release();
  await expect(rail(page).getByRole("heading", { name: "What do you want to find out?" })).toBeVisible();
  await expect(page.getByRole("main", { name: "How this works" }).locator("section h2")).toHaveCount(6);
});

test("the range step names the figures the range schools lack", async ({ page }) => {
  await ready(page, "?guide=q3&gstep=1");
  // The fixture's five range schools lack different figures: air quality, emissions and land cover between them.
  const body = page.getByTestId("guide-step-body");
  await expect(body).toContainText(
    "Five schools lack air-quality, nearby emissions or land-cover figures the rule reads."
  );
  await expect(body).not.toContainText("an air-pollution index");
});

/** The panel's form, with what the rank needs, for a school from outside the study. */
async function fillNewSchool(page: Page) {
  await page.locator("#own-name").fill("Example Secondary School");
  for (const place of ["province", "district"])
    await page.locator(`#own-${place}`).selectOption({ index: 1 });
  for (const count of await page.locator("[data-region=school-form] input[inputmode=numeric]").all())
    await count.fill("1");
  for (const group of await page.locator("[data-region=school-form] [role=radiogroup]").all())
    await group.getByRole("radio").first().check();
}
const nextStep = (page: Page) => rail(page).getByRole("button", { name: "Next", exact: true });

test("guide 6 stays with a reader who adds a school as it goes, up to who is sending", async ({ page }) => {
  await ready(page, "?guide=q6&gstep=1");
  await expect(page.locator("[data-region=fill-start]")).toBeVisible();
  // The form that each step opens leaves the keyboard on Next.
  await nextStep(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-region=school-form]")).toBeVisible();
  await expect(nextStep(page)).toBeFocused();
  const title = (await stepTitle(page).textContent())!;
  // The step follows another record to verify, chosen on the map.
  const other = ["Sample School 21", "Sample School 22"].find((name) => !title.includes(name))!;
  const mark = await settledMark(page, keyOf(MAIN_RULE, other));
  await page.mouse.click(mark.x, mark.y);
  await expect(stepTitle(page)).toContainText(other);
  await expect(page.locator("#own-form-title")).toHaveText(other);
  await expect(page.getByTestId("guide-drift")).toHaveCount(0);

  await nextStep(page).click();
  await fillNewSchool(page);
  await nextStep(page).click();
  await expect(page.locator("#own-name")).toHaveValue("Example Secondary School");
  await expect(page.locator("[data-region=fill-submit]")).toBeInViewport();
  await ringed(page);
  await page.locator("[data-region=fill-submit]").click();
  await expect(page.locator("[data-region=own-result]")).toContainText("Example Secondary School");
  // Back and Next keep the school just entered on screen, with the ring round Send to the research team.
  await rail(page).getByRole("button", { name: "Back", exact: true }).click();
  await nextStep(page).click();
  await expect(page.locator("[data-region=own-result]")).toContainText("Example Secondary School");
  await expect(page.locator("[data-region=fill-send]")).toBeInViewport();
  await ringed(page);
  await page.locator("[data-region=fill-send]").click();
  await expect(page.locator("[data-region=sender]")).toBeVisible();
  await ringed(page);
  await expect(page.getByTestId("guide-drift")).toHaveCount(0);
  // Finish puts the guide away and leaves the reader where they are.
  await rail(page).getByRole("button", { name: "Finish", exact: true }).click();
  await expect(rail(page)).toHaveCount(0);
  await expect(page.locator("[data-region=sender]")).toBeVisible();
});

for (const [width, height] of [
  [360, 740],
  [640, 400],
])
  test.describe(`at ${width} by ${height}`, () => {
    test.use({ viewport: { width, height } });
    test("guide 6 shows beside the panel, and All guides closes the panel to show the guides", async ({
      page,
    }) => {
      await ready(page, "?guide=q6&gstep=1");
      for (const shown of ["fill-start", "school-form", "school-form", "fill-submit"]) {
        await expect(page.locator(`[data-region=${shown}]`)).toBeInViewport();
        await expect(stepTitle(page)).toBeVisible();
        await ringed(page);
        const band = (await rail(page).boundingBox())!;
        const panel = (await page.locator("[data-slot=fill-panel]").boundingBox())!;
        expect(panel.y).toBeGreaterThanOrEqual(band.y + band.height - 1);
        expect(panel.height).toBeGreaterThan(150);
        if (shown !== "fill-submit") await nextStep(page).click();
      }
      await rail(page).getByRole("button", { name: "All guides" }).click();
      await expect(page.locator("[data-slot=fill-panel]")).toHaveCount(0);
      await expect(rail(page).locator("[data-region=open-guides]")).toBeVisible();
    });
  });
