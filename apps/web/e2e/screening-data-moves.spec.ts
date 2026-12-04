/**
 * The API's latest data can move while a reader has the screen open: a data release marks a new version as the
 * default, and every read that names no version answers from it. Failure modes and the test for each:
 *  1. A list read after the move meets the inputs cached from before it, the join throws, and the reader gets the
 *     failed state with Retry instead of the list                                -> "a list read after the data moves..."
 *  2. The screen joins the new list to the old inputs, or shows a notice, instead of reading the new version's
 *     inputs and showing the list once both match                               -> "a list read after the data moves..."
 *  3. Going back to a rule whose list was read before the move shows the old version again, so the data version
 *     line flips between the two                                                -> "a list read after the data moves..."
 *  4. A second release in the same open tab is not followed, because the tab stopped asking for the latest data
 *     after the first                                                           -> "a list read after the data moves..."
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import {
  ORDERED,
  RULE,
  expect,
  mainRule,
  openRules,
  openWorkspace,
  orderedNames,
  test,
} from "./screening-helpers";

test.describe.configure({ timeout: 60_000 });
test.use({ viewport: { width: 1440, height: 900 } });

const LATEST = JSON.parse(
  readFileSync(path.resolve(__dirname, "fixtures/screening/results/additive_no_u.json"), "utf8")
).run.input_version as string;
/** The versions two data releases make the default while the screen is open. */
const NEXT = "release-2026-12-05";
const LATER = "release-2026-12-06";

const versionLine = (page: Page) => page.locator("[data-region=data-version]:visible");

/**
 * Once `move(version)` is called, every screening read answers as the API does after a release: the same figures,
 * of `version`. A read that names a version is answered as captured, so asking for a new version by name would fail.
 */
async function releaseLater(page: Page) {
  let served: string | null = null;
  const reads: string[] = [];
  await page.route(/\/api\/v1\/screening\//, async (route) => {
    const response = await route.fetch();
    if (served === null) return route.fulfill({ response });
    reads.push(new URL(route.request().url()).pathname);
    const body = (await response.text()).replaceAll(LATEST, served);
    return route.fulfill({ response, body });
  });
  return {
    move: (version: string) => {
      served = version;
      reads.length = 0;
    },
    reads,
  };
}

/** Picks one of Other rules, as a reader does. */
async function pickOtherRule(page: Page, label: string) {
  await openRules(page);
  await page.locator("[aria-controls=screening-other-rules]").click();
  await page
    .locator("#screening-other-rules")
    .getByRole("button", { name: new RegExp(`^${label}`) })
    .click();
}

test("a list read after the data moves shows on the new version, with no error, and stays there", async ({
  page,
}) => {
  const release = await releaseLater(page);
  await openWorkspace(page);
  await expect(versionLine(page)).toContainText(`Data version ${LATEST}`);

  release.move(NEXT);
  // A rule whose list the screen has not read yet, so its list comes from the new version.
  await pickOtherRule(page, RULE.needFirst);
  await expect(versionLine(page)).toContainText(`Data version ${NEXT}`);
  await expect(page.locator(`${ORDERED} button`)).toHaveCount(orderedNames("need_first_u").length);
  // The inputs were read again, from the new version, rather than joined from the old.
  expect(release.reads).toContain("/api/v1/screening/inputs");

  // The main rule's list was read before the move; going back to it must not bring the old version back.
  await mainRule(page, RULE.main).click();
  await expect(mainRule(page, RULE.main)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(`${ORDERED} button`)).toHaveCount(orderedNames("additive_no_u").length);
  await expect(versionLine(page)).toContainText(`Data version ${NEXT}`);

  release.move(LATER);
  await pickOtherRule(page, "Largest-factor rule, with urgency");
  await expect(versionLine(page)).toContainText(`Data version ${LATER}`);
  await expect(page.locator(`${ORDERED} button`)).toHaveCount(orderedNames("bottleneck_u").length);
  expect(release.reads).toContain("/api/v1/screening/inputs");
});
