/**
 * The screen always shows the latest data. Links and saved views from when the method details offered a choice of
 * data carry `data=`; they must still open. Failure modes and the test for each:
 *  1. An old link that names data, listed or no longer held, fails, shows a notice, or asks the API for that data
 *                                                                                            -> "an old link..."
 *  2. The address, or the link Copy link copies, keeps `data`, so the next reader inherits it -> "an old link..."
 *  3. The method details still offer a choice of data, or the data version line is gone     -> "the method details..."
 *  4. A saved view stored with `data` fails to open, is marked as having lost part of itself, or passes `data` on in
 *     the saved views file                                                                   -> "a saved view..."
 *  5. The explore page shows a notice for an old link's data, or keeps it in its address     -> "the explore page..."
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import {
  MAIN_RULE,
  ORDERED,
  URGENCY_RULE,
  expect,
  keyOf,
  orderedNames,
  test,
  waitForMap,
} from "./screening-helpers";

test.describe.configure({ timeout: 60_000 });
test.use({ viewport: { width: 1440, height: 900 } });

const LATEST = JSON.parse(
  readFileSync(path.resolve(__dirname, "fixtures/screening/results/additive_no_u.json"), "utf8")
).run.input_version as string;
/** The older version an old link names. The API still lists it, as production lists the paper's data. */
const OLD = "paper-2026-10-12";
const VIEWS_KEY = "rise-screening-saved-views-v1";

const versionLine = (page: Page) => page.locator("[data-region=data-version]:visible");
const dataInAddress = (page: Page) => new URL(page.url()).searchParams.get("data");

/** The rules list `OLD` beside the latest, as the API does; a read of `OLD` itself is never served. */
async function listOld(page: Page) {
  await page.route(/\/api\/v1\/screening\/rules/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.input_versions.push({ ...body.input_versions[0], input_version: OLD, is_default: false });
    body.input_versions[0].is_default = true;
    return route.fulfill({ response, json: body });
  });
}

/** Every API read that names a data version other than the latest. The research file names the list's own. */
function versionReads(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const named = new URL(request.url()).searchParams.get("input_version");
    if (named !== null && named !== LATEST) asked.push(request.url());
  });
  return asked;
}

test("an old link that names data opens the latest list, says nothing, and its copied link names no data", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await listOld(page);
  const asked = versionReads(page);
  await page.goto(`/screening?data=${OLD}&rule=${URGENCY_RULE}`);
  await waitForMap(page);
  await expect(page.locator(`${ORDERED} button`)).toHaveCount(orderedNames(URGENCY_RULE).length);
  await expect(versionLine(page)).toContainText(`Data version ${LATEST}`);
  await expect(page.locator("[data-region=link-lost]")).toHaveCount(0);
  await expect.poll(() => dataInAddress(page)).toBeNull();
  // The rest of the link still holds.
  expect(new URL(page.url()).searchParams.get("rule")).toBe(URGENCY_RULE);
  expect(asked).toEqual([]);

  await page.getByRole("button", { name: "Copy link" }).click();
  const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
  expect(copied.searchParams.has("data")).toBe(false);
  expect(copied.searchParams.get("rule")).toBe(URGENCY_RULE);
});

test("an old link to data the API no longer holds opens the latest list and says nothing", async ({
  page,
}) => {
  const asked = versionReads(page);
  await page.goto("/screening?data=paper-2020-01-01");
  await waitForMap(page);
  await expect(versionLine(page)).toContainText(`Data version ${LATEST}`);
  await expect(page.locator("[data-region=link-lost]")).toHaveCount(0);
  await expect.poll(() => dataInAddress(page)).toBeNull();
  expect(asked).toEqual([]);
});

test("the method details offer no choice of data, and the data version line still names the data", async ({
  page,
}) => {
  await listOld(page);
  await page.goto("/screening?analyst=1");
  await waitForMap(page);
  await expect(page.locator("[data-region=data-choice]")).toHaveCount(0);
  await expect(page.getByRole("group", { name: "The data the lists are read from" })).toHaveCount(0);
  await expect(versionLine(page)).toContainText(`Data version ${LATEST}`);
});

test.describe("with the guide rail, which lists the saved views", () => {
  test.use({ firstVisit: true });

  test("a saved view stored with data opens on the latest data, lost nothing, and the saved views file names no data", async ({
    page,
    context,
  }) => {
    const views = [{ seed: "top" }, { name: "Paper data board", q: `data=${OLD}&rule=${URGENCY_RULE}` }];
    await context.addInitScript(
      ([key, text]) => {
        if (window.sessionStorage.getItem("latest-seeded")) return;
        window.sessionStorage.setItem("latest-seeded", "1");
        window.localStorage.setItem(key, text);
      },
      [VIEWS_KEY, JSON.stringify({ v: 1, views })]
    );
    await listOld(page);
    const asked = versionReads(page);
    await page.goto("/screening");
    await waitForMap(page);
    const view = page.locator("[data-region=saved-views] button[data-view]").nth(1);
    await expect(view).toBeEnabled();
    await view.click();
    await expect
      .poll(() => page.evaluate(() => window.__screeningWorkspace!.getState()))
      .toMatchObject({ rule: URGENCY_RULE });
    await expect(page.locator("[data-region=view-dropped]")).toHaveCount(0);
    await expect(versionLine(page)).toContainText(`Data version ${LATEST}`);
    expect(dataInAddress(page)).toBeNull();
    expect(asked).toEqual([]);

    await page.goto("/screening?guide=off&analyst=1&panel=export&pack=1");
    await waitForMap(page);
    await expect(page.locator("[data-region=view-dropped]")).toHaveCount(0);
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download the saved views" }).click(),
    ]);
    const pack = JSON.parse(readFileSync((await file.path())!, "utf8"));
    for (const saved of pack.saved_views) expect(new URL(saved.link).searchParams.has("data")).toBe(false);
    // One record per rule, each on the latest data.
    expect(Object.keys(pack.method_record).sort()).toEqual([MAIN_RULE, URGENCY_RULE].sort());
    for (const record of Object.values(pack.method_record) as string[][])
      expect(record).toContain(`input_version: ${LATEST}`);
  });
});

test("the explore page opens an old link's school on the latest data, says nothing, and drops data", async ({
  page,
}) => {
  const school = keyOf(MAIN_RULE, orderedNames(MAIN_RULE)[0]);
  await listOld(page);
  const asked = versionReads(page);
  await page.goto(`/explore?data=${OLD}&school=${school}`);
  await expect(page.locator("[data-region=scope]")).toContainText(`Data version ${LATEST}`);
  await expect(page.locator("figure[data-part] svg circle").first()).toBeVisible();
  await expect(page.locator("[data-region=link-lost]")).toHaveCount(0);
  await expect.poll(() => dataInAddress(page)).toBeNull();
  expect(new URL(page.url()).searchParams.get("school")).toBe(school);
  expect(asked).toEqual([]);
});
