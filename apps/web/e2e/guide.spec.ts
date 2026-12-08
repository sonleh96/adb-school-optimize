/**
 * The technical guide, whose text its build writes as HTML and MathML. Failure modes, each with its test:
 *  1. An equation shows as raw LaTeX, or as nothing                        -> "every equation is drawn..."
 *  2. A picture does not load                                             -> "every picture loads..."
 *  3. A link to a section, a table or a figure, from the contents or the text, leads nowhere
 *                                                                         -> "every link inside the guide..."
 *  4. On a phone a wide table, equation or code block is cut off, with no way to reach the rest of it, by hand or
 *     from the keyboard                                                   -> "on a phone what is too wide..."
 *  5. The PDF link gives something else than the guide's PDF, or the method page has no way to the guide
 *                                                                         -> "a reader goes from the method..."
 *  6. Beside the contents a table is wider than its column, so a reader at a desk must scroll it
 *                                                                         -> "beside the contents no table..."
 *  7. The page names a school by its ID, or the service the location data came through
 *                                                                         -> auth-gate.spec.ts, provenance.test.ts
 *     The PDF is a binary file, which neither reads: docs/technical-guide/build.py checks its text and its title.
 *  8. The page scrolls sideways, its headings skip a level, or a signed-out reader is sent to sign in
 *                                                                         -> public-pages.spec.ts, auth-gate.spec.ts
 */
import { readFile } from "node:fs/promises";

import { GUIDE_FACTS } from "../lib/home/guide-facts.generated";
import { GUIDE, METHOD, PUBLIC_PAGES } from "../lib/home/pages";

import { expect, test } from "./screening-helpers";

test("every equation is drawn as maths, and no raw LaTeX shows", async ({ page }) => {
  await page.goto(PUBLIC_PAGES.guide.href);
  const maths = await page.locator("article math").evaluateAll((all) =>
    all.map((el) => {
      const box = el.getBoundingClientRect();
      return { block: el.getAttribute("display") === "block", width: box.width, height: box.height };
    })
  );
  expect(GUIDE_FACTS.equations).toBeGreaterThan(5);
  expect(maths).toHaveLength(GUIDE_FACTS.maths);
  expect(maths.filter((m) => m.block)).toHaveLength(GUIDE_FACTS.equations);
  for (const [i, m] of maths.entries()) {
    expect(m.width, `maths ${i + 1}`).toBeGreaterThan(3);
    expect(m.height, `maths ${i + 1}`).toBeGreaterThan(3);
  }
  // A command may hold a dollar sign or a backslash, so the code is left out.
  const words = await page.locator("article").evaluate((article) => {
    const copy = article.cloneNode(true) as HTMLElement;
    for (const code of copy.querySelectorAll("code")) code.remove();
    return copy.textContent;
  });
  expect(words).not.toMatch(/\$[^$]+\$|\\[a-zA-Z]{2,}/);
});

test("every picture loads, says what it shows and opens its full-size file", async ({ page }) => {
  await page.goto(PUBLIC_PAGES.guide.href);
  const pictures = page.locator("article figure img");
  const count = await pictures.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    const picture = pictures.nth(i);
    await picture.scrollIntoViewIfNeeded();
    await expect
      .poll(
        () => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
        `picture ${i + 1}`
      )
      .toBeGreaterThan(0);
    expect((await picture.getAttribute("alt"))!.length, `picture ${i + 1}`).toBeGreaterThan(10);
    const full = await page.request.get((await picture.locator("xpath=..").getAttribute("href"))!);
    expect(full.headers()["content-type"], `picture ${i + 1}`).toMatch(/^image\//);
  }
});

test("every link inside the guide leads to one place in it", async ({ page }) => {
  await page.goto(PUBLIC_PAGES.guide.href);
  const { links, lost } = await page.locator("main a[href^='#']").evaluateAll((all) => ({
    links: all.length,
    lost: all
      .map((a) => decodeURIComponent(a.getAttribute("href")!.slice(1)))
      .filter((id) => document.querySelectorAll(`[id="${id}"]`).length !== 1),
  }));
  expect(links).toBeGreaterThan(10);
  expect(lost).toEqual([]);
});

test("on a phone what is too wide scrolls inside its own box", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PUBLIC_PAGES.guide.href);
  const { scrolled, stuck } = await page.locator("article").evaluate((article) => {
    const edge = article.getBoundingClientRect().right;
    const stuck: string[] = [];
    let scrolled = 0;
    for (const el of article.querySelectorAll("table, math[display=block], pre code")) {
      const box = el.closest("[data-scroll], [data-math]");
      if (!box || box.getBoundingClientRect().right > edge + 1) {
        stuck.push(`no box: ${el.textContent!.slice(0, 60)}`);
        continue;
      }
      if (box.scrollWidth <= box.clientWidth) continue;
      if ((box as HTMLElement).tabIndex !== 0) stuck.push(`no keyboard: ${el.textContent!.slice(0, 60)}`);
      // Its start is in view, and scrolled all the way its end is too.
      if (el.getBoundingClientRect().left < box.getBoundingClientRect().left - 1)
        stuck.push(`start cut off: ${el.textContent!.slice(0, 60)}`);
      box.scrollLeft = box.scrollWidth;
      if (box.scrollLeft > 0) scrolled += 1;
      else stuck.push(`does not scroll: ${el.textContent!.slice(0, 60)}`);
    }
    return { scrolled, stuck };
  });
  expect(stuck).toEqual([]);
  expect(scrolled).toBeGreaterThan(0);
});

test("beside the contents no table needs scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto(PUBLIC_PAGES.guide.href);
  const tables = page.locator("article [data-scroll]:has(table)");
  expect(await tables.count()).toBeGreaterThan(5);
  const wide = await tables.evaluateAll((all) =>
    all.filter((box) => box.scrollWidth > box.clientWidth).map((box) => box.textContent!.slice(0, 60))
  );
  expect(wide).toEqual([]);
});

test("a reader goes from the method to the guide, and downloads its PDF", async ({ page }) => {
  await page.goto(PUBLIC_PAGES.method.href);
  await page
    .getByRole("region", { name: METHOD.full.title })
    .getByRole("link", { name: PUBLIC_PAGES.guide.label })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: GUIDE.title })).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: GUIDE.pdf.label }).click(),
  ]);
  const file = await readFile(await download.path());
  expect(file.subarray(0, 5).toString()).toBe("%PDF-");
  expect(file.byteLength).toBe(GUIDE_FACTS.bytes);
});
