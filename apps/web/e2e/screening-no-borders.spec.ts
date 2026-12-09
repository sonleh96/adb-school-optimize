/**
 * No map on the site draws a border, national or provincial, as ADB asked on 9 December 2026. Failure modes, each with
 * its test:
 *  1. The tool's background map draws the border lines its style carries (CARTO names them `boundary_*`); the test
 *     style carries two such lines, named as CARTO names the national and provincial ones -> "the tool's map..."
 *  2. The charts page or the homepage draws the provinces again, whose outlines are their borders
 *                                                                         -> "no page fetches or draws..."
 */
import { expect, openWorkspace, test } from "./screening-helpers";

test("the tool's map draws none of its background's border lines", async ({ page }) => {
  await openWorkspace(page);
  await expect
    .poll(() => page.evaluate(() => window.__screeningMapTest?.shownLayers() ?? null))
    .toEqual(["background"]);
});

test("no page fetches or draws a map of the provinces", async ({ page }) => {
  const fetched: string[] = [];
  page.on("request", (request) => fetched.push(request.url()));
  for (const path of ["/", "/explore"]) {
    await page.goto(path);
    if (path === "/explore")
      await expect(page.locator("[data-region=province]")).toBeVisible({ timeout: 45_000 });
    await expect(page.locator("path[data-province]")).toHaveCount(0);
    await expect(page.locator("[data-region=province-map]")).toHaveCount(0);
  }
  expect(fetched.filter((url) => /provinces?\.(svg|geojson)/.test(url))).toEqual([]);
});
