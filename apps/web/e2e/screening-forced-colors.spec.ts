/**
 * Forced-colours mode (Windows High Contrast and similar). The browser drops box shadows and replaces every
 * background and text colour with the system's, so a two-way switch that marks its chosen side with a ring and a
 * white fill shows two identical sides. Failure modes and the tests for them:
 *  1. A switch's chosen side looks the same as the other side  -> one test per switch, below.
 *  2. The chosen side is marked the way focus is, by an outline, so a reader cannot tell the chosen side from the
 *     focused one                                               -> the same tests: the chosen side is filled, and
 *     focus still adds an outline to it.
 */
import type { Locator, Page } from "@playwright/test";

import { expect, openRules, openWorkspace, test } from "./screening-helpers";

test.use({ colorScheme: "light", contextOptions: { forcedColors: "active" } });
test.describe.configure({ timeout: 60_000 });

/** What the browser still draws round a button in forced colours: its outline. */
const outline = (button: Locator) =>
  button.evaluate((b) => {
    const s = getComputedStyle(b);
    return s.outlineStyle === "none" ? 0 : parseFloat(s.outlineWidth);
  });
const fill = (button: Locator) => button.evaluate((b) => getComputedStyle(b).backgroundColor);
/** The system colour for selected items, as the browser resolves it. */
const highlight = (page: Page) =>
  page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.cssText = "forced-color-adjust:none;background:Highlight";
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  });

async function expectChosenSideMarked(page: Page, group: Locator) {
  await expect(group).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const chosen = group.locator("button[aria-pressed=true]");
  const other = group.locator("button[aria-pressed=false]").first();
  await expect(chosen).toHaveCount(1);
  // With nothing focused, the chosen side is filled with the selection colour and carries no outline.
  const selected = await highlight(page);
  expect(await fill(chosen)).toBe(selected);
  expect(await fill(other)).not.toBe(selected);
  expect(await outline(chosen)).toBe(0);
  expect(await outline(other)).toBe(0);
  // Focus from the keyboard adds its ring to the filled side, so focus and choice stay two different marks.
  await page.keyboard.press("Shift");
  await chosen.focus();
  expect(await chosen.evaluate((b) => b.matches(":focus-visible"))).toBe(true);
  expect(await outline(chosen)).toBeGreaterThanOrEqual(2);
  expect(await fill(chosen)).toBe(selected);
}

test("the rule switch shows which rule is chosen", async ({ page }) => {
  await openWorkspace(page);
  await openRules(page);
  await expectChosenSideMarked(page, page.locator("[data-region=rule-switch]"));
});

test("the Not in the list yet tab's grouping switch shows which grouping is chosen", async ({ page }) => {
  await openWorkspace(page, "?view=queue");
  await expectChosenSideMarked(page, page.locator("[role=group][aria-labelledby=screening-group-by]"));
});

test("the export sheet's length and kind switches show which side is chosen", async ({ page }) => {
  await openWorkspace(page, "?analyst=1&panel=export");
  const sheet = page.locator("[data-region=export-sheet]");
  await expectChosenSideMarked(page, sheet.locator("[role=group]:has(button[data-region=pack-tab])"));
  await expectChosenSideMarked(page, sheet.locator("[role=group]:not(:has(button[data-region=pack-tab]))"));
});

test("the comparison's top 10 or 20 switch shows which is chosen", async ({ page }) => {
  await openWorkspace(page, "?analyst=1&mode=compare&rule=need_first_u&compare=additive_u");
  await expectChosenSideMarked(page, page.locator("[data-region=slope-chart] [role=group]"));
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the List and Map switch shows which view is chosen", async ({ page }) => {
    await openWorkspace(page);
    await expectChosenSideMarked(page, page.locator("[data-region=pane-switch]"));
  });
});
