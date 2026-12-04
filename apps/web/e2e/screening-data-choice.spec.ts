/**
 * The reader's choice of data in the method details, end to end. The fixture API holds one data version, so each test
 * adds a second, synthetic one: the rules list it, and its reads are the fixture's reads renamed. Failure modes and
 * the test for each:
 *  1. The choice shows on the first screen, or choosing the other data leaves the address or the data version line
 *     unchanged, or choosing the default again leaves `data` in the address        -> "the choice..."
 *  2. The other data's inputs arrive before its list, and the page binds the previous list to the new inputs and
 *     fails, or blanks the list while the switch loads                               -> "a switch whose list..."
 *  3. Back after a switch keeps the new data                                         -> "Back..."
 *  4. A link that names data the API does not hold fails the page, or keeps `data` in the address -> "a link to..."
 *  5. Switching data closes the open school                                          -> "switching keeps..."
 *  6. The way to the explore page, or back from it, loses the data                   -> "the explore page..."
 *  7. The choice cannot be made from the keyboard, or choosing loses focus because the screen redraws from its first
 *     load                                                                           -> "the choice can be made..."
 *  8. The research file is of the default data while the screen shows other data    -> "the research file..."
 *  9. A starting saved view, which names no data, switches the screen to the default data -> "a starting view..."
 * 10. With the guide rail open, a link to data the API does not hold asks the API for that data
 *                                                                                    -> "with the rail open..."
 * 11. The saved views file records a view's rule from the default data though the view shows other data
 *                                                                                    -> "the saved views file..."
 * 12. The explore page drops a link's unknown data without saying so, or says so for a spelled-out default
 *                                                                                    -> "the explore page says..."
 */
import { readFileSync } from "node:fs";

import type { Page } from "@playwright/test";

import { SOURCE_KIND } from "../lib/screening/types";

import {
  MAIN_RULE,
  ORDERED,
  ORDERED_COUNT,
  expect,
  keyOf,
  openWorkspace,
  orderedNames,
  test,
  waitForMap,
} from "./screening-helpers";

test.describe.configure({ timeout: 60_000 });
test.use({ viewport: { width: 1440, height: 900 } });

const DEFAULT = "synthetic-fixture-v1";
const OTHER = "synthetic-paper-v1";
const RELEASE = "PNG-2025.2";

/**
 * Serves a second data version beside the fixture's: the default becomes a version with location data of `RELEASE`,
 * and `OTHER` a version of the study's files. A read of `OTHER` is the fixture's read under its name, its list
 * `listDelay` ms late and the rules `rulesDelay` ms late.
 */
async function twoVersions(page: Page, listDelay = 0, rulesDelay = 0) {
  await page.route(/\/api\/v1\/screening\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/rules")) {
      const response = await route.fetch();
      const body = await response.json();
      if (rulesDelay) await new Promise((r) => setTimeout(r, rulesDelay));
      const [version] = body.input_versions;
      const file = { kind: SOURCE_KIND.studyFile, name: "invented records", release: null, fields: [] };
      version.sources = [
        file,
        { kind: SOURCE_KIND.locationData, name: "school", release: RELEASE, fields: [] },
      ];
      body.input_versions.push({ ...version, input_version: OTHER, is_default: false, sources: [file] });
      return route.fulfill({ response, json: body });
    }
    if (url.searchParams.get("input_version") !== OTHER) return route.fallback();
    url.searchParams.delete("input_version");
    const response = await route.fetch({ url: url.toString() });
    const body = (await response.text()).replaceAll(DEFAULT, OTHER);
    if (listDelay && url.pathname.endsWith("/results")) await new Promise((r) => setTimeout(r, listDelay));
    return route.fulfill({ response, body });
  });
}

const choice = (page: Page) => page.locator("[data-region=data-choice]");
const tile = (page: Page, version: string) => choice(page).locator(`[data-version="${version}"]`);
const versionLine = (page: Page) => page.locator("[data-region=data-version]:visible");
const dataInAddress = (page: Page) => new URL(page.url()).searchParams.get("data");

test("the choice sits in the method details, and names the chosen data in the address and on screen", async ({
  page,
}) => {
  await twoVersions(page);
  await openWorkspace(page);
  await expect(choice(page)).toHaveCount(0);

  await page.goto("/screening?analyst=1");
  await waitForMap(page);
  await expect(tile(page, DEFAULT)).toHaveText(`Updated data, 2025 sources (default)Data version ${DEFAULT}`);
  // The synthetic version's ID holds no paper date, so its tile gives none.
  await expect(tile(page, OTHER)).toHaveText(`Earlier dataData version ${OTHER}`);
  await expect(tile(page, DEFAULT)).toHaveAttribute("aria-pressed", "true");
  await expect(choice(page)).toContainText("come from 2025 sources");
  await expect(choice(page)).not.toContainText(RELEASE);
  await expect(versionLine(page)).toContainText("Six of its inputs");
  await expect(versionLine(page)).not.toContainText(RELEASE);
  await expect(page.locator("body")).not.toContainText(RELEASE);

  await tile(page, OTHER).click();
  await expect(versionLine(page)).toContainText(`Data version ${OTHER}`);
  expect(dataInAddress(page)).toBe(OTHER);
  await expect(tile(page, OTHER)).toHaveAttribute("aria-pressed", "true");

  await tile(page, DEFAULT).click();
  await expect(versionLine(page)).toContainText(`Data version ${DEFAULT}`);
  expect(dataInAddress(page)).toBeNull();
});

test("a switch whose list arrives after its inputs keeps the list on screen and then shows the new one", async ({
  page,
}) => {
  await twoVersions(page, 1500);
  await page.goto("/screening?analyst=1");
  await waitForMap(page);
  // Listen before the click: the other data's inputs can arrive before the click resolves.
  const inputsIn = page.waitForResponse((r) => r.url().includes(`/inputs?input_version=${OTHER}`));
  await tile(page, OTHER).click();
  // The other data's inputs are in and its list is not: the previous list stays.
  await inputsIn;
  await expect(page.locator(`${ORDERED} button`)).toHaveCount(ORDERED_COUNT);
  await expect(versionLine(page)).toContainText(`Data version ${DEFAULT}`);
  await expect(versionLine(page)).toContainText(`Data version ${OTHER}`, { timeout: 10_000 });
  await expect(page.locator(`${ORDERED} button`)).toHaveCount(ORDERED_COUNT);
});

test("Back after a switch returns to the data before", async ({ page }) => {
  await twoVersions(page);
  await page.goto("/screening?analyst=1");
  await waitForMap(page);
  await tile(page, OTHER).click();
  await expect(versionLine(page)).toContainText(`Data version ${OTHER}`);
  await page.goBack();
  await expect(versionLine(page)).toContainText(`Data version ${DEFAULT}`);
  expect(dataInAddress(page)).toBeNull();
});

test("a link to data the API does not hold opens the default list and says so", async ({ page }) => {
  await twoVersions(page);
  await page.goto("/screening?data=nowhere");
  await waitForMap(page);
  await expect(page.locator(`${ORDERED} button`)).toHaveCount(ORDERED_COUNT);
  await expect(versionLine(page)).toContainText(`Data version ${DEFAULT}`);
  expect(dataInAddress(page)).toBeNull();
  await expect(page.locator("[data-region=link-lost]:visible")).toHaveText(
    "Part of this link could not be opened: the data version is not in the data, so the screen shows the default data instead."
  );
});

test("switching keeps the open school", async ({ page }) => {
  await twoVersions(page);
  const key = keyOf(MAIN_RULE, orderedNames(MAIN_RULE)[0]);
  await page.goto(`/screening?analyst=1&school=${key}`);
  await waitForMap(page);
  await expect(page.locator("[data-region=inspector-place]")).toBeVisible();
  await tile(page, OTHER).click();
  await expect(versionLine(page)).toContainText(`Data version ${OTHER}`);
  expect(new URL(page.url()).searchParams.get("school")).toBe(key);
  await expect(page.locator("[data-region=inspector-place]")).toBeVisible();
});

test("the explore page reads the chosen data, and its way back keeps it", async ({ page }) => {
  await twoVersions(page);
  await page.goto("/screening?analyst=1");
  await waitForMap(page);
  await tile(page, OTHER).click();
  await expect(versionLine(page)).toContainText(`Data version ${OTHER}`);
  await page.locator("[data-region=method-explore-link]").click();
  await page.waitForURL(/\/explore/);
  expect(dataInAddress(page)).toBe(OTHER);
  await expect(page.locator("[data-region=scope]")).toContainText(`Data version ${OTHER}`);
  await page.locator("[data-region=screening-link]").click();
  await page.waitForURL(/\/screening/);
  await waitForMap(page);
  await expect(versionLine(page)).toContainText(`Data version ${OTHER}`);
});

test("the choice can be made from the keyboard", async ({ page }) => {
  await twoVersions(page);
  await page.goto("/screening?analyst=1");
  await waitForMap(page);
  await tile(page, DEFAULT).focus();
  await page.keyboard.press("Tab");
  await expect(tile(page, OTHER)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(tile(page, OTHER)).toHaveAttribute("aria-pressed", "true");
  await expect(versionLine(page)).toContainText(`Data version ${OTHER}`);
  await expect(tile(page, OTHER)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(tile(page, DEFAULT)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(tile(page, DEFAULT)).toHaveAttribute("aria-pressed", "true");
});

test("the research file is of the data on screen", async ({ page }) => {
  await twoVersions(page);
  await page.goto("/screening?analyst=1");
  await waitForMap(page);
  await tile(page, OTHER).click();
  await expect(versionLine(page)).toContainText(`Data version ${OTHER}`);
  await page.getByRole("button", { name: "Download or print the list" }).click();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("dialog").getByRole("button", { name: "Download the research file" }).click(),
  ]);
  const record = readFileSync((await file.path())!, "utf8");
  expect(/# input_version: ([^\s",]+)/.exec(record)?.[1]).toBe(OTHER);
});

test.describe("with the guide rail, as on a first visit", () => {
  test.use({ firstVisit: true });

  test("a starting view opens on the data on screen", async ({ page }) => {
    await twoVersions(page);
    await page.goto(`/screening?data=${OTHER}`);
    await waitForMap(page);
    await page.locator("[data-region=saved-views] button[data-view]").first().click();
    await expect(page).toHaveURL(/gview=/);
    await expect(versionLine(page)).toContainText(`Data version ${OTHER}`);
    expect(dataInAddress(page)).toBe(OTHER);
  });

  test("with the rail open, a link to data the API does not hold asks for nothing of it", async ({
    page,
  }) => {
    // The rules arrive late, so the rail and its saved views are on screen before the data can be checked.
    await twoVersions(page, 0, 2000);
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("input_version=nowhere")) asked.push(request.url());
    });
    await page.goto("/screening?data=nowhere");
    await waitForMap(page);
    await expect(page.locator("[data-region=saved-views]")).toBeVisible();
    await expect(versionLine(page)).toContainText(`Data version ${DEFAULT}`);
    expect(asked).toEqual([]);
  });
});

test("the saved views file records a view's rule on the data the view shows", async ({ page, context }) => {
  await twoVersions(page);
  // The starting views, which show the default data, and one view saved on the other data.
  const views = [
    ...["top", "urgency", "range", "queue"].map((seed) => ({ seed })),
    { name: "On the other data", q: `data=${OTHER}&rule=additive_no_u` },
  ];
  await context.addInitScript(
    (text) => window.localStorage.setItem("rise-screening-saved-views-v1", text),
    JSON.stringify({ v: 1, views })
  );
  await page.goto("/screening?analyst=1&panel=export&pack=1");
  await waitForMap(page);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download the saved views" }).click(),
  ]);
  const pack = JSON.parse(readFileSync((await file.path())!, "utf8"));
  // The starting views show the default data, under the rule's own key as before; the saved one its own data.
  expect(pack.method_record.additive_no_u).toContain(`input_version: ${DEFAULT}`);
  expect(pack.method_record[`additive_no_u (${OTHER})`]).toContain(`input_version: ${OTHER}`);
});

test("the explore page says when a link's data is not held, and not for the default spelled out", async ({
  page,
}) => {
  await twoVersions(page);
  const note = page.locator("[data-region=link-lost]");
  await page.goto("/explore?data=nowhere");
  await expect(page.locator("[data-region=scope]")).toContainText(`Data version ${DEFAULT}`);
  await expect(note).toHaveText(
    "Part of this link could not be opened: the data version is not in the data, so the screen shows the default data instead."
  );
  expect(dataInAddress(page)).toBeNull();

  await page.goto(`/explore?data=${DEFAULT}`);
  await expect(page.locator("[data-region=scope]")).toContainText(`Data version ${DEFAULT}`);
  await expect(note).toHaveCount(0);
  expect(dataInAddress(page)).toBeNull();
});
