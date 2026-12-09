/**
 * The method, about and privacy pages, read by a first-time reader on any screen. Failure modes, each with its test:
 *  1. A page scrolls sideways on a phone, so a line runs off the screen  -> "no width ... scrolls sideways"
 *  2. Headings skip a level or a page has two titles, so a screen reader's outline breaks, or the keyboard has no way
 *     past the masthead, or the focus ring does not show                  -> "one title, headings in order..."
 *  3. On a wide screen the reading column shrinks to the width of the contents box, so a page without contents
 *     reads as a narrow strip                                              -> "on a wide screen the text gets..."
 *  4. The method page's contents lead nowhere                             -> "each entry in the method's contents..."
 *  5. The What changed page, removed on 9 December 2026, is still linked from the bar or the footer, or still
 *     answers at its old address                                           -> "no page links to what changed..."
 * With sign-in required, e2e/auth-gate.spec.ts checks that a signed-out reader is sent to sign in first.
 */
import { HOME } from "../lib/home/copy";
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

test("no page links to what changed, and its old address finds nothing", async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const href of ["/", ...PUBLIC_LINKS.map((link) => link.href)]) {
    await page.goto(href);
    // The footer lists every public page, so the test can see a link it would find.
    await expect(
      page.getByRole("contentinfo").getByRole("link", { name: PUBLIC_PAGES.about.label })
    ).toBeVisible();
    await expect(page.locator('a[href="/changes"]'), href).toHaveCount(0);
    // The old link's own words. The tool's What changed panel, which stays, is named in the guide's text and pictures.
    await expect(page.getByRole("link", { name: "What changed", exact: true }), href).toHaveCount(0);
  }
  // A request, not a visit: the page fixture fails a test on any 404 a page loads.
  expect((await request.get("/changes")).status()).toBe(404);
});
