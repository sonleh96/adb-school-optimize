/**
 * The full map key's "What the marks mean": each mark with what it means and how many schools carry it, and the total
 * those counts add up to. First-time testers misread a range of ranks and the records to verify, so the key names every
 * mark once, with its count.
 *
 * Failure modes, each with the test that catches it:
 *  1. The counts do not add up to the total the list header shows.                 -> "add up to the list header ..."
 *  2. The counts keep the last rule's numbers after the rule changes.               -> "follow the rule switch ..."
 *  3. The counts keep counting every school after a province is chosen, or keep the
 *     province's numbers after it is cleared.                                       -> "follow the province ..."
 *  4. A mark no school in the list carries keeps a row naming a mark the reader cannot
 *     find, or its leaving breaks the sum.                                          -> "a mark no school carries ..."
 *  5. Under a choice, the key drops a mark the map still draws faint, or the counts and
 *     the colour strip's whole-list note read as one set of numbers.               -> "follow the province ...",
 *                                                                                      "a search that matches nothing ..."
 *  6. The key counts schools the map cannot draw and says nothing about them.      -> "add up to the list header ...",
 *                                                                                      "follow the province ..."
 *  7. On a phone the counts overflow the key, sit away from their marks, or the total
 *     cannot be reached.                                                            -> "on a phone ..."
 *  8. The short key grows counts and stops being one line.                          -> "add up to the list header ..."
 *
 * The expected counts are read by hand from the synthetic fixture's result files (e2e/fixtures/screening/results).
 */
import type { Locator, Page } from "@playwright/test";

import { expect, openRules, openWorkspace, test, waitForMap } from "./screening-helpers";

const key = (page: Page) => page.locator("[data-slot=legend]");
const toggle = (page: Page) => key(page).locator("[data-region=key-toggle]");
const ROWS = ["legend-number", "legend-point", "legend-range", "legend-queue"] as const;
const countIn = (row: Locator) => row.locator("[data-count]");
const heading = (page: Page) => key(page).locator("[data-region=legend-marks-heading]");
const unmapped = (page: Page) => key(page).locator("[data-region=legend-unmapped]");

/** The four marks' counts, null for a mark the open key leaves out, and the total line. */
async function readKey(page: Page) {
  const total = key(page).locator("[data-region=legend-total]");
  await expect(total).toBeVisible();
  const counts: (number | null)[] = [];
  for (const region of ROWS) {
    const row = key(page).locator(`[data-region=${region}]`);
    counts.push((await row.count()) === 0 ? null : Number(await countIn(row).getAttribute("data-count")));
  }
  return { counts, total: await total.innerText() };
}

/** The numbers the list header gives: "25 schools: 22 in order, then 3 to verify". */
async function header(page: Page) {
  const text = await page.locator("[data-region=list-count]").innerText();
  const m = text.match(/^(\d+) schools: (\d+) in order, then (\d+) to verify$/);
  expect(m, text).not.toBeNull();
  return { all: Number(m![1]), ordered: Number(m![2]), queue: Number(m![3]) };
}

const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);

test.describe("on a wide screen", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the marks' counts add up to the list header's total, and the short key has none", async ({
    page,
  }) => {
    await openWorkspace(page);
    // The short key stays one line of marks with no numbers.
    await expect(key(page).locator("[data-count]")).toHaveCount(0);
    await expect(key(page).locator("[data-region=legend-total]")).toHaveCount(0);

    await toggle(page).click();
    await expect(heading(page)).toHaveText("What the marks mean");
    await expect(key(page).locator("[data-region=legend-number] b")).toHaveText("Numbered: ranks 1 to 10");
    await expect(key(page).locator("[data-region=legend-point] b")).toHaveText("One rank");
    await expect(key(page).locator("[data-region=legend-range] b")).toHaveText("A range of ranks");
    await expect(key(page).locator("[data-region=legend-queue] b")).toHaveText("Not in the list yet");
    await expect(key(page).locator("[data-region=legend-queue] small")).toHaveText(
      "A detail in its record is missing or needs checking. This says nothing about its need."
    );

    const { counts, total } = await readKey(page);
    const head = await header(page);
    expect(head).toEqual({ all: 25, ordered: 22, queue: 3 });
    expect(counts).toEqual([10, 7, 5, 3]);
    expect(sum(counts)).toBe(head.all);
    // The marks in the list add up to the header's "in order", and the empty rings to its "to verify".
    expect(sum(counts.slice(0, 3))).toBe(head.ordered);
    expect(counts[3]).toBe(head.queue);
    expect(total).toBe("All schools\n25");
    // A screen reader hears the count with its noun.
    await expect(countIn(key(page).locator("[data-region=legend-number]"))).toHaveText("10 schools");
    // Two of the 25 have no coordinates: the 13th and a record to verify. The list counts them; the map cannot draw them.
    await expect(unmapped(page)).toHaveText(
      "2 of these schools have no location recorded, so they are in the list but not on the map."
    );
  });

  test("the counts follow the rule switch while the key is open", async ({ page }) => {
    await openWorkspace(page);
    await toggle(page).click();
    expect((await readKey(page)).counts).toEqual([10, 7, 5, 3]);

    await openRules(page);
    await page.locator("[data-region=rule-switch] [data-rule=additive_u]").click();
    // Under the rule with urgency, one more record to verify and one fewer school with one rank.
    await expect(countIn(key(page).locator("[data-region=legend-queue]"))).toHaveAttribute("data-count", "4");
    const { counts, total } = await readKey(page);
    expect(counts).toEqual([10, 6, 5, 4]);
    const head = await header(page);
    expect(head).toEqual({ all: 25, ordered: 21, queue: 4 });
    expect(sum(counts)).toBe(head.all);
    expect(total).toBe("All schools\n25");
  });

  test("the counts follow the province chosen, and return to every school when it is cleared", async ({
    page,
  }) => {
    await openWorkspace(page, "?prov=East+Province");
    await toggle(page).click();
    // East Province: the 2nd, the 11th and 13th, two ranges, and no record to verify. The map still draws the other
    // provinces' empty rings faint, so the key keeps naming that mark, with 0.
    let read = await readKey(page);
    expect(read.counts).toEqual([1, 2, 2, 0]);
    expect(sum(read.counts)).toBe(5);
    expect(read.total).toBe("Schools in East Province\n5 of 25");
    // The heading scopes the counts, apart from the colour strip's note above, which counts the whole list.
    await expect(heading(page)).toHaveText("What the marks mean in East Province");
    await expect(key(page).locator("[data-region=legend-ramp-note]")).toContainText(
      "17 schools with one rank"
    );
    // East's 13th has no coordinates.
    await expect(unmapped(page)).toHaveText(
      "One of these schools has no location recorded, so it is in the list but not on the map."
    );
    // The header still counts every school, so the total names it.
    expect((await header(page)).all).toBe(25);

    await page.locator("[data-region=find-status]").getByRole("button", { name: "Clear" }).click();
    await expect(key(page).locator("[data-region=legend-total]")).toHaveText("All schools\n25", {
      useInnerText: true,
    });
    read = await readKey(page);
    expect(read.counts).toEqual([10, 7, 5, 3]);
    await expect(heading(page)).toHaveText("What the marks mean");
  });

  test("a search that matches nothing still names every mark, each with 0", async ({ page }) => {
    await openWorkspace(page, "?q=nothing+matches+this");
    await toggle(page).click();
    const { counts, total } = await readKey(page);
    expect(counts).toEqual([0, 0, 0, 0]);
    expect(total).toBe("Schools that match your search\n0 of 25");
    await expect(heading(page)).toHaveText("What the marks mean for the schools that match your search");
    await expect(unmapped(page)).toHaveCount(0);
  });

  test("a mark no school carries is left out, and the rows still add up", async ({ page }) => {
    // The conventional benchmark leaves air quality out, so no school shows a range.
    await openWorkspace(page, "?rule=benchmark");
    await toggle(page).click();
    const { counts, total } = await readKey(page);
    expect(counts).toEqual([10, 11, null, 4]);
    await expect(key(page).locator("[data-count='0']")).toHaveCount(0);
    expect(sum(counts)).toBe((await header(page)).all);
    expect(total).toBe("All schools\n25");
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

  test("the counts sit beside their marks inside the key, and the total can be scrolled to", async ({
    page,
  }) => {
    await page.goto("/screening");
    await waitForMap(page);
    await page.locator("[data-region=pane-switch]").getByRole("button", { name: "Map", exact: true }).click();
    await toggle(page).click();
    const box = (await key(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    for (const region of ROWS) {
      const row = key(page).locator(`[data-region=${region}]`);
      await row.scrollIntoViewIfNeeded();
      const name = (await row.locator("b").boundingBox())!;
      const count = (await countIn(row).boundingBox())!;
      // The count is on the name's line, at the key's right side, and inside the key.
      expect(Math.abs(count.y - name.y)).toBeLessThan(6);
      expect(count.x).toBeGreaterThan(box.x + box.width * 0.75);
      expect(count.x + count.width).toBeLessThanOrEqual(box.x + box.width);
    }
    const total = key(page).locator("[data-region=legend-total]");
    await total.scrollIntoViewIfNeeded();
    await expect(total).toBeInViewport({ ratio: 1 });
    await expect(total).toHaveText("All schools\n25", { useInnerText: true });
    // Nothing in the page scrolls sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
