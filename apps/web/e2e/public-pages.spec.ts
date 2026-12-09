/**
 * The method, about and privacy pages, read by a first-time reader on any screen. Failure modes, each with its test:
 *  1. A page scrolls sideways on a phone, so a line runs off the screen  -> "no width ... scrolls sideways"
 *  2. Headings skip a level or a page has two titles, so a screen reader's outline breaks, or the keyboard has no way
 *     past the masthead, or the focus ring does not show                  -> "one title, headings in order..."
 *  3. On a wide screen the reading column shrinks to the width of the contents box, so a page without contents
 *     reads as a narrow strip                                              -> "on a wide screen the text gets..."
 *  4. The method page's contents lead nowhere                             -> "each entry in the method's contents..."
 *  5. What changed shows its entries out of order, with the wrong mark, or loses the coverage table or the line on
 *     printed lists, or the footer has no way to it                       -> "what changed shows each entry..."
 * With sign-in required, e2e/auth-gate.spec.ts checks that a signed-out reader is sent to sign in first.
 */
import { HOME } from "../lib/home/copy";
import { CHANGES, longDate } from "../lib/home/changes";
import { METHOD, PUBLIC_LINKS, PUBLIC_PAGES } from "../lib/home/pages";

import { expect, test } from "./screening-helpers";

for (const { href } of PUBLIC_LINKS) {
  test(`${href}: no width from a small phone to a wide screen scrolls sideways`, async ({ page }) => {
    for (const width of [1440, 1280, 1024, 768, 390, 360, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(href);
      const { scroll, client } = await page.evaluate(() => ({
        scroll: document.scrollingElement!.scrollWidth,
        client: document.scrollingElement!.clientWidth,
      }));
      expect(scroll, `${width} px wide`).toBeLessThanOrEqual(client);
    }
  });

  test(`${href}: one title, headings in order, a keyboard way in and a visible focus ring`, async ({
    page,
  }) => {
    await page.goto(href);
    await expect(page.getByRole("banner")).toHaveCount(1);
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("contentinfo")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    const levels = await page
      .locator("h1, h2, h3, h4, h5, h6")
      .evaluateAll((headings) => headings.map((h) => Number(h.tagName.slice(1))));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i += 1)
      expect(levels[i], `heading ${i + 1}`).toBeLessThanOrEqual(levels[i - 1] + 1);

    const skip = page.getByRole("link", { name: HOME.skip });
    await page.keyboard.press("Tab");
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    // The masthead's way home shows its ring when the keyboard reaches it.
    await page.keyboard.press("Shift+Tab");
    const focused = page.locator(":focus");
    await expect(focused).toHaveCount(1);
    expect(await focused.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
  });
}

for (const { href } of PUBLIC_LINKS) {
  test(`${href}: on a wide screen the text gets a full reading column`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(href);
    const width = await page.locator("article").evaluate((el) => el.getBoundingClientRect().width);
    expect(width).toBeGreaterThan(600);
  });
}

test("each entry in the method's contents leads to its section", async ({ page }) => {
  await page.goto("/method");
  const contents = page.getByRole("navigation", { name: METHOD.contentsLabel });
  const links = contents.getByRole("link");
  const count = await links.count();
  // What the list can tell, the weights, the three notes, leave one part out, the method in full, its sections, the
  // sources, the contact.
  expect(count).toBe(METHOD.full.sections.length + 7);
  for (let i = 0; i < count; i += 1) {
    const link = links.nth(i);
    const id = (await link.getAttribute("href"))!.slice(1);
    await expect(page.getByRole("region", { name: await link.innerText() }), id).toHaveAttribute("id", id);
  }
});

test("what changed shows each entry newest first, with its date, its mark and the coverage of a release", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: PUBLIC_PAGES.changes.label }).click();
  await expect(page).toHaveURL(/\/changes$/);
  await expect(page.getByRole("heading", { level: 1, name: CHANGES.title })).toBeVisible();
  await expect(page.getByText(CHANGES.note)).toBeVisible();

  const items = page.getByRole("list", { name: CHANGES.listLabel }).getByRole("listitem");
  await expect(items).toHaveCount(CHANGES.entries.length);
  for (const [i, entry] of CHANGES.entries.entries()) {
    const item = items.nth(i);
    await expect(item.getByRole("heading", { level: 2 })).toHaveText(entry.title);
    await expect(item.locator("time")).toHaveAttribute("datetime", entry.date);
    await expect(item.locator("time")).toHaveText(longDate(entry.date));
    await expect(item.getByText(entry.moves ? CHANGES.moves : CHANGES.same, { exact: true })).toBeVisible();
    const table = item.getByRole("table");
    if (!entry.coverage) {
      await expect(table).toHaveCount(0);
      continue;
    }
    await expect(table.locator("caption")).toHaveText(entry.coverage.title);
    const rows = table.locator("tbody tr");
    await expect(rows).toHaveCount(entry.coverage.rows.length);
    for (const [r, row] of entry.coverage.rows.entries())
      await expect(rows.nth(r)).toHaveText(`${row.input}${CHANGES.countOf(row.count, entry.coverage.total)}`);
  }
});
