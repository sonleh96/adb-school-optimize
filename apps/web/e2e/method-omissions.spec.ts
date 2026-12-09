/**
 * The method page's leave-one-part-out chart, as a first-time reader and a screen reader meet it.
 * Failure modes, each with its test:
 *  1. The section is missing from the page or its contents, or sits somewhere a reader would not look for it
 *                                                                   -> "the contents lead to Leave one part out..."
 *  2. A row shows a count other than the generated figure, sits in the wrong group or order, or its squares disagree
 *     with its count                                                -> "each row reads as ..."
 *  3. A screen reader hears the squares, or hears a row without its part's name or the word that says what the count
 *     means                                                         -> "each row reads as ..."
 *  4. The statement or the note on screen is not the one built from the figures -> "the contents lead to..."
 *  5. On a small phone the squares shrink too far to count, or a row spills out of its panel
 *                                                                   -> "on a 320 px phone the squares..."
 * Sideways scrolling from 320 to 1440 px is e2e/public-pages.spec.ts's, which opens /method at each width; the chart's
 * square corners and contrast are e2e/square-style.spec.ts's.
 */
import { METHOD } from "../lib/home/pages";
import { OMISSIONS } from "../lib/home/omissions.generated";

import { expect, test } from "./screening-helpers";

const { tested } = METHOD;

test("the contents lead to Leave one part out, after the three notes, with its statement and note", async ({
  page,
}) => {
  await page.goto("/method");
  const contents = page.getByRole("navigation", { name: METHOD.contentsLabel });
  const titles = await contents.getByRole("link").allInnerTexts();
  expect(titles.indexOf(tested.title)).toBe(titles.indexOf(METHOD.notes.title) + 1);
  await contents.getByRole("link", { name: tested.title }).click();
  const section = page.getByRole("region", { name: tested.title });
  await expect(section).toHaveAttribute("id", tested.id);
  await expect(section.getByText(tested.statement, { exact: true })).toBeVisible();
  await expect(section.getByText(tested.note, { exact: true })).toBeVisible();
});

test('each row reads as "part: n of 20 stay", in its group, with as many filled squares as stay', async ({
  page,
}) => {
  await page.goto("/method");
  const section = page.getByRole("region", { name: tested.title });
  expect(tested.groups.map((g) => g.rows.length)).toEqual([5, 6]);
  for (const group of tested.groups) {
    const items = section.getByRole("list", { name: group.title }).getByRole("listitem");
    await expect(items).toHaveCount(group.rows.length);
    for (const [i, row] of group.rows.entries()) {
      const item = items.nth(i);
      // What a screen reader says: the squares are hidden, the colon and "stay" are there for it alone.
      await expect(item).toHaveText(`${row.label}: ${row.kept} of ${row.of} stay`);
      const cells = item.locator("[aria-hidden=true] > span");
      await expect(cells).toHaveCount(row.of);
      await expect(item.locator("[aria-hidden=true] > [data-kept]")).toHaveCount(row.kept);
      // What the eye reads: the name and "12 of 20", without the hidden words.
      await expect(item).toContainText(row.label);
      await expect(item.getByText(tested.countOf(row.kept, row.of))).toBeVisible();
    }
  }
  // Every generated row is on the page, once.
  expect(tested.groups.flatMap((g) => g.rows.map((r) => r.id))).toEqual(OMISSIONS.rows.map((r) => r.id));
});

test("on a 320 px phone the squares stay large enough to count and every row stays in its panel", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/method");
  const section = page.getByRole("region", { name: tested.title });
  const sizes = await section.locator("li").evaluateAll((rows) =>
    rows.map((row) => {
      const panel = row.closest("ul")!.parentElement!.parentElement!.getBoundingClientRect();
      const box = row.getBoundingClientRect();
      const cell = row.querySelector("[aria-hidden=true] > span")!.getBoundingClientRect();
      return { cell: cell.width, inside: box.left >= panel.left && box.right <= panel.right + 0.5 };
    })
  );
  expect(sizes).toHaveLength(OMISSIONS.rows.length);
  for (const { cell, inside } of sizes) {
    expect(cell).toBeGreaterThanOrEqual(8);
    expect(inside).toBe(true);
  }
});
