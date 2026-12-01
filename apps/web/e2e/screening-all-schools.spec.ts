/**
 * Every school in one list: the schools in order first, in rank order, then the records to verify under their own
 * heading. Failure modes and the test for each:
 *  1. A school is missing from the list, or shows twice                              -> "the one list holds..."
 *  2. The records to verify come before or among the schools in order, or the schools in order leave their rank order
 *                                                                                    -> "the one list holds..."
 *  3. The heading counts the wrong schools, or a record to verify does not say it has no place yet and what to verify
 *                                                                                    -> "the one list holds..."
 *  4. An old link that names the records to verify (`view=queue`: the homepage's link, a copied address) opens the
 *     list at its top, or loses `view=queue` from the address                        -> "a link that names..."
 *  5. Guide 3, "Which schools are not in the list yet", or a saved view that names the records, opens the list
 *     at its top                                                                     -> "guide 3...", "a saved view..."
 *  6. A record to verify cannot be chosen, or its card does not open                 -> "a record to verify opens..."
 *  7. The arrow keys stop at the last school in order, so the keyboard never reaches the records to verify
 *                                                                                    -> "the arrow keys go on..."
 */
import type { BrowserContext, Page } from "@playwright/test";

import {
  INCOMPLETE,
  MAIN_RULE,
  ORDERED,
  ORDERED_COUNT,
  atPanelTop,
  expect,
  listCount,
  openWorkspace,
  orderedNames,
  queueHead,
  queuedNames,
  queuedRow,
  rowsOf,
  test,
  waitForMap,
} from "./screening-helpers";

// The design's reference size, where an open card leaves the list beside it.
test.use({ viewport: { width: 1600, height: 1000 } });
test.describe.configure({ timeout: 60_000 });

const QUEUED = queuedNames(MAIN_RULE);
const ALL = rowsOf(MAIN_RULE).length;
const QUEUE_HEAD = "[data-region=queue-head]";
const search = (page: Page) => new URL(page.url()).search;

test("the one list holds every school once, in order first and the records to verify after their heading", async ({
  page,
}) => {
  await openWorkspace(page);
  await expect(listCount(page)).toHaveText(
    `${ALL} schools: ${ORDERED_COUNT} in order, then ${QUEUED.length} to verify`
  );
  await expect(listCount(page)).toHaveRole("heading");

  // Every row on screen, in the order the page holds them, with the part each is in.
  const rows = await page.locator("#screening-list button[data-school-key]").evaluateAll((buttons) =>
    buttons.map((b) => ({
      key: (b as HTMLElement).dataset.schoolKey!,
      name: b.querySelector("[class*=name]")!.textContent!,
      queued: b.closest("[data-region=queue-list]") !== null,
    }))
  );
  expect(rows).toHaveLength(ALL);
  expect(new Set(rows.map((r) => r.key)).size).toBe(ALL);
  expect(rows.map((r) => r.queued)).toEqual([
    ...Array(ORDERED_COUNT).fill(false),
    ...Array(QUEUED.length).fill(true),
  ]);
  // The schools in order keep the API's rank order; the records to verify are listed by province, as before.
  expect(rows.slice(0, ORDERED_COUNT).map((r) => r.name)).toEqual(orderedNames(MAIN_RULE));
  expect(rows.slice(ORDERED_COUNT).map((r) => r.name)).toEqual(QUEUED);

  // The heading sits between the two parts, and names them by the map key's words with their count.
  const between = await page.evaluate(
    ([ordered, head, queued]) => {
      const a = document.querySelector(ordered)!;
      const h = document.querySelector(head)!;
      const q = document.querySelector(queued)!;
      return (
        !!(a.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        !!(h.compareDocumentPosition(q) & Node.DOCUMENT_POSITION_FOLLOWING)
      );
    },
    [ORDERED, QUEUE_HEAD, INCOMPLETE]
  );
  expect(between).toBe(true);
  await expect(queueHead(page).getByRole("heading")).toHaveText(`Not in the list yet (${QUEUED.length})`);

  // Each record to verify says it has no place, with the map's ring where a rank would be, and what to verify.
  const first = queuedRow(page, QUEUED[0]);
  await expect(first.locator("[data-place=queue] [data-mark=ring]")).toHaveCount(1);
  await expect(first.locator("[data-region=queue-chips]")).toContainText("What to verify");
  await expect(first.locator("[data-region=queue-chips] > span").first()).not.toBeEmpty();
  // The list starts at its top: the first school in order shows, the records' heading does not.
  await expect(page.locator(`${ORDERED} button`).first()).toBeInViewport();
  expect(await atPanelTop(page, QUEUE_HEAD)).toBe(false);
});

test("a link that names the records to verify opens the list at their heading and keeps its address", async ({
  page,
}) => {
  // The homepage's link to them, as a reader follows it.
  await page.goto("/");
  await page.getByRole("link", { name: "See the schools not in the list yet" }).first().click();
  await expect(page).toHaveURL(/\/screening\?view=queue$/);
  await waitForMap(page);
  await expect.poll(() => atPanelTop(page, QUEUE_HEAD)).toBe(true);
  await expect(queuedRow(page, QUEUED[0])).toBeInViewport();
  expect(search(page)).toBe("?view=queue");

  // An old address with more in it still parses, and keeps every part it named.
  await openWorkspace(page, "?rule=additive_u&view=queue&qgroup=evidence");
  await expect.poll(() => atPanelTop(page, QUEUE_HEAD)).toBe(true);
  await expect(page.getByRole("button", { name: "What to verify", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  expect(search(page)).toBe("?rule=additive_u&view=queue&qgroup=evidence");

  // With the method details on, whose own list of the schools in order comes in after the first paint.
  await openWorkspace(page, "?analyst=1&view=queue");
  await expect(page.locator("[data-region=queue-missing]").first()).toBeVisible();
  await expect.poll(() => atPanelTop(page, QUEUE_HEAD)).toBe(true);
});

test("guide 3 opens the list at the records to verify", async ({ page }) => {
  await openWorkspace(page, "?guide=q4&gstep=1");
  await expect(page.getByTestId("guide-step-title")).toHaveText(
    `${QUEUED.length} schools are not in the list yet`
  );
  await expect.poll(() => atPanelTop(page, QUEUE_HEAD)).toBe(true);
  await expect(page.locator("[data-testid=guide-rings] > div").first()).toBeAttached();
});

test.describe("a saved view", () => {
  test.use({ firstVisit: true });

  async function store(context: BrowserContext, views: unknown[]) {
    await context.addInitScript(
      (text) => {
        if (window.sessionStorage.getItem("all-schools-seeded")) return;
        window.sessionStorage.setItem("all-schools-seeded", "1");
        window.localStorage.setItem("rise-screening-saved-views-v1", text);
      },
      JSON.stringify({ v: 1, views })
    );
  }

  test("a saved view that names the records to verify opens the list at their heading", async ({
    page,
    context,
  }) => {
    await store(context, [{ seed: "top" }, { name: "Board", q: "view=queue" }, { seed: "queue" }]);
    await openWorkspace(page, "?");
    const views = page.locator("[data-region=saved-views] button[data-view]");
    await expect(views.first()).toBeEnabled();

    // A view a person saved from an address with `view=queue`.
    await views.nth(1).click();
    await expect(page.getByTestId("guide-step-title")).toHaveText("Board");
    await expect.poll(() => atPanelTop(page, QUEUE_HEAD)).toBe(true);

    // The seed view "Not in the list yet", from the top of the list.
    await page.locator("#screening-list").evaluate((list) => (list.scrollTop = 0));
    await page.getByTestId("guide-rail").getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByTestId("guide-step-title")).toHaveText("Not in the list yet");
    await expect.poll(() => atPanelTop(page, QUEUE_HEAD)).toBe(true);
  });
});

test("a record to verify opens its card from the list", async ({ page }) => {
  await openWorkspace(page);
  const row = queuedRow(page, QUEUED[0]);
  await row.click();
  await expect(row).toHaveAttribute("aria-pressed", "true");
  const card = page.locator("[data-region=inspector]");
  await expect(card).toHaveAttribute("aria-label", QUEUED[0]);
  await expect(page.getByTestId("card-place")).toHaveText("Cannot be put in order yet");
  await expect(card).toContainText("What to verify");
  expect(new URL(page.url()).searchParams.get("view")).toBe("queue");
});

test("the arrow keys go on from the last school in order to the last record to verify, and back", async ({
  page,
}) => {
  await openWorkspace(page);
  const ordered = orderedNames(MAIN_RULE);
  const last = page.locator(`${ORDERED} button`).last();
  await last.click();
  for (const name of QUEUED) {
    await page.keyboard.press("ArrowDown");
    await expect(queuedRow(page, name)).toHaveAttribute("aria-pressed", "true");
    await expect(queuedRow(page, name)).toBeFocused();
  }
  // The last record to verify is the end of the list.
  await page.keyboard.press("ArrowDown");
  await expect(queuedRow(page, QUEUED.at(-1)!)).toHaveAttribute("aria-pressed", "true");
  for (let i = 0; i < QUEUED.length; i += 1) await page.keyboard.press("ArrowUp");
  await expect(page.locator(`${ORDERED} button[aria-pressed=true] [class*=name]`)).toHaveText(
    ordered.at(-1)!
  );
});
