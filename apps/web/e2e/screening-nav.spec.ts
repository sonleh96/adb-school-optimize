/**
 * The row at the head of the list: Home, the charts page and the guides, on every screen.
 * Failure modes, each with the test that catches it:
 *  1. Home or the charts page is missing from some layout (the top bar from 700 to 1023 px, the head of the list
 *     otherwise), leads to another address, or pushes the product's name off the top bar's line
 *                                                                  -> "Home and the charts page are at the head ..."
 *  2. The guides button does not hide guides that are on screen, or does not bring them back once hidden, on a wide
 *     screen (the rail) or a phone (the Start here card); or its words do not say what it will do
 *                                                                  -> "the guides button hides the guides ..."
 *  3. The row wraps to a second line, or fits with no room for wider-set text, in any list column or phone width, or
 *     covers the product's name in the top bar, so the list moves when the row arrives or the guides button changes
 *     its words                          -> "the row stays one line ..."
 */
import type { Page } from "@playwright/test";

import { GUIDE } from "../lib/screening/copy/guide";
import { WORKSPACE_NAV } from "../lib/screening/copy/workspace-nav";
import { LAYOUT } from "../lib/screening/copy/words";

import { expect, openWorkspace, test } from "./screening-helpers";

const nav = (page: Page) => page.getByRole("navigation", { name: WORKSPACE_NAV.label });
const rail = (page: Page) => page.getByTestId("guide-rail");

// Wide layouts and phones show the row at the head of the list; from 700 to 1023 px it sits in the top bar.
const WIDTHS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 720, height: 450 },
  { width: 390, height: 844 },
];

for (const size of WIDTHS)
  test(`Home and the charts page are at the head of the list at ${size.width} px`, async ({ page }) => {
    await page.setViewportSize(size);
    await openWorkspace(page);
    const home = nav(page).getByRole("link", { name: WORKSPACE_NAV.home, exact: true });
    const charts = nav(page).getByRole("link", { name: LAYOUT.explore, exact: true });
    await expect(home).toBeVisible();
    // Where the row shares the top bar, the product's name stays on the bar's one line, beside the logo.
    const name = page.getByRole("heading", { level: 1, name: LAYOUT.productName });
    const logo = page.getByRole("img", { name: LAYOUT.logoAria });
    const middle = async (box: Promise<{ y: number; height: number } | null>) => {
      const b = (await box)!;
      return b.y + b.height / 2;
    };
    expect(Math.abs((await middle(name.boundingBox())) - (await middle(logo.boundingBox())))).toBeLessThan(
      12
    );
    await expect(home).toHaveAttribute("href", "/");
    await expect(charts).toBeVisible();
    await expect(charts).toHaveAttribute("href", "/explore");

    await charts.click();
    await expect(page).toHaveURL(/\/explore$/);
    await page.goBack();
    await nav(page).getByRole("link", { name: WORKSPACE_NAV.home, exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
  });

test.describe("on a first visit", () => {
  test.use({ firstVisit: true });

  test("the guides button hides the guides on a wide screen, and brings them back", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openWorkspace(page);
    await expect(rail(page)).toBeVisible();
    const toggle = nav(page).getByRole("button", { name: WORKSPACE_NAV.hideGuides, exact: true });
    await toggle.click();
    await expect(rail(page)).toBeHidden();
    // The same button now offers the guides back, and the rail's note named it.
    expect(GUIDE.firstNote).toContain(WORKSPACE_NAV.showGuides);
    await nav(page).getByRole("button", { name: WORKSPACE_NAV.showGuides, exact: true }).click();
    await expect(rail(page).getByRole("heading", { name: GUIDE.startTitle })).toBeVisible();
    await expect(
      nav(page).getByRole("button", { name: WORKSPACE_NAV.hideGuides, exact: true })
    ).toBeVisible();
  });

  test("the guides button hides the guides on a phone, and brings them back", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWorkspace(page);
    const start = page.getByText(GUIDE.startShort(6));
    await expect(start).toBeVisible();
    await nav(page).getByRole("button", { name: WORKSPACE_NAV.hideGuides, exact: true }).click();
    await expect(start).toBeHidden();
    await nav(page).getByRole("button", { name: WORKSPACE_NAV.showGuides, exact: true }).click();
    await expect(start).toBeVisible();
  });
});

// Text sets wider on some systems than others (CI's Linux by about 20 px on this row), so the row must fit with room
// to spare, not just fit.
const SPARE = 24;

for (const size of [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
  { width: 720, height: 450 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 320, height: 640 },
])
  test(`the row stays one line at ${size.width} px with room to spare, whichever the guides button says`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openWorkspace(page);
    const toggle = nav(page).locator("[data-region=guides-toggle]");
    for (const words of [WORKSPACE_NAV.showGuides, WORKSPACE_NAV.hideGuides]) {
      await expect(toggle).toHaveText(words);
      const fit = await nav(page).evaluate((row) => {
        const items = [...row.querySelectorAll("a, button")].map((item) => item.getBoundingClientRect());
        const style = getComputedStyle(row);
        const inner = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const gap = parseFloat(style.columnGap) || 0;
        return {
          lines: new Set(items.map((item) => Math.round(item.top))).size,
          spare: inner - items.reduce((sum, item) => sum + item.width, 0) - gap * (items.length - 1),
        };
      });
      expect(fit.lines, words).toBe(1);
      if (size.width >= 700 && size.width <= 1023) {
        // In the top bar, the row starts right of the product's name, with room between them.
        const nameEnd = await page
          .getByRole("heading", { level: 1, name: LAYOUT.productName })
          .evaluate((heading) => {
            const text = document.createRange();
            text.selectNodeContents(heading);
            return text.getBoundingClientRect().right;
          });
        const row = (await nav(page).locator("a").first().boundingBox())!;
        expect(row.x - nameEnd, words).toBeGreaterThanOrEqual(SPARE);
      } else {
        expect(fit.spare, words).toBeGreaterThanOrEqual(SPARE);
        // At the head of the list, the row is as tall as the room held for it while it loads (45 px with a mouse).
        expect(Math.round((await nav(page).boundingBox())!.height), words).toBe(45);
      }
      await toggle.click();
    }
  });
