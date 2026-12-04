/**
 * The API's latest data can move while a reader has the screen open: a data release marks a new version as the
 * default, and every read that names no version answers from it. The mock API plays the release (its
 * `mock-screening-release` cookie). Failure modes and the test for each:
 *  1. A list read after the release meets the inputs cached from before it, the join throws, and the reader gets the
 *     failed state with Retry instead of the list                         -> "a list read after a release..."
 *  2. The screen joins the new list to the old inputs, or shows a notice, instead of reading the new version's
 *     inputs by name and showing the list once both match                 -> "a list read after a release..."
 *  3. While the new version's inputs load, the screen drops to its loading line and the reader loses focus
 *                                                                         -> "a list read after a release..."
 *  4. A second release in the same open tab is not followed              -> "a list read after a release..."
 *  5. With the API's cache headers the browser still holds answers from before the release, and a rollback leaves
 *     answers of the old version cached too. Either mix leaves the screen loading for good
 *                                                                         -> "with the API's cache headers..."
 *  6. The research file read before a release is shown beside the new version's list, or the file of the API's
 *     latest data is shown beside a list read before the release        -> "the research file read before..."
 *  7. Inputs read again after a release, as a stale read, answer from it while the list is still the old version's,
 *     and the screen drops to its loading line and closes the card meanwhile    -> "a read that answers from a release..."
 *  8. Going back to a rule whose list was read before the release shows that list on the old version, against "the
 *     webapp always shows the latest data"                                 -> "a list read after a release..."
 *  9. A release that deletes the old version leaves a card opened on the old list failed, with a Retry that asks for
 *     the deleted record again and can never succeed                      -> "a card on a version the release deleted..."
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import type { BrowserContext, Page } from "@playwright/test";

import {
  APP_ORIGIN,
  RULE,
  expect,
  ORDERED,
  helpItem,
  keyOf,
  orderedRow,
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
const otherRules = (page: Page) => page.locator("[aria-controls=screening-other-rules]");

/** The API's default moves to `version`; `LATEST` moves it back to the data the page opened on. */
async function release(context: BrowserContext, version: string) {
  await context.addCookies([{ name: "mock-screening-release", value: version, url: APP_ORIGIN }]);
}

/** Every screening read the page asks the API for by a version's name, as "path version". */
function namedReads(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/v1/screening/") && url.searchParams.has("input_version"))
      asked.push(`${url.pathname} ${url.searchParams.get("input_version")}`);
  });
  return asked;
}

/** Picks one of Other rules, as a reader does. */
async function pickOtherRule(page: Page, label: string) {
  await openRules(page);
  await otherRules(page).click();
  await page
    .locator("#screening-other-rules")
    .getByRole("button", { name: new RegExp(`^${label}`) })
    .click();
}

/** The list of `rule` is on screen in its own order, under a data version line. */
async function listShows(page: Page, rule: string) {
  const keys = orderedNames(rule).map((name) => keyOf(rule, name));
  await expect
    .poll(() =>
      page
        .locator(`${ORDERED} button[data-school-key]`)
        .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-school-key")))
    )
    .toEqual(keys);
  await expect(versionLine(page)).toBeVisible();
}

test("a list read after a release shows on the new version, keeps the reader's place, and follows the next release", async ({
  page,
  context,
}) => {
  const named = namedReads(page);
  await openWorkspace(page);
  await expect(versionLine(page)).toContainText(`Data version ${LATEST}`);
  expect(named).toEqual([]);

  await release(context, NEXT);
  // A rule whose list the screen has not read yet, so its list comes from the new version.
  await pickOtherRule(page, RULE.needFirst);
  await expect(versionLine(page)).toContainText(`Data version ${NEXT}`);
  await listShows(page, "need_first_u");
  // The inputs were read again by the new version's name, not joined from the old.
  expect(named).toContain(`/api/v1/screening/inputs ${NEXT}`);
  await expect(otherRules(page)).toBeFocused();

  // The main rule's list was read before the release. Going back shows it on the latest data, not the old version.
  await mainRule(page, RULE.main).click();
  await listShows(page, "additive_no_u");
  await expect(versionLine(page)).toContainText(`Data version ${NEXT}`);

  await release(context, LATER);
  await pickOtherRule(page, "Largest-factor rule, with urgency");
  await expect(versionLine(page)).toContainText(`Data version ${LATER}`);
  await listShows(page, "bottleneck_u");
  expect(named).toContain(`/api/v1/screening/inputs ${LATER}`);
});

test("with the API's cache headers, a release and a rollback never leave the screen loading", async ({
  page,
  context,
}) => {
  await context.addCookies([{ name: "mock-screening-cache", value: "api", url: APP_ORIGIN }]);
  await openWorkspace(page);

  // Answers from before the release stay in the browser for a minute: opened again inside it, the page is served
  // the old version from the browser's copy, though the API's default has moved.
  await release(context, NEXT);
  await openWorkspace(page);
  await expect(versionLine(page)).toContainText(`Data version ${LATEST}`);
  await pickOtherRule(page, RULE.needFirst);
  await expect(versionLine(page)).toContainText(`Data version ${NEXT}`);
  await listShows(page, "need_first_u");

  // A rollback: the old version is the default again, while the new one's answers are cached.
  await release(context, LATEST);
  await pickOtherRule(page, "Largest-factor rule, with urgency");
  await listShows(page, "bottleneck_u");
  await expect(versionLine(page)).toContainText(`Data version ${LATEST}`);

  // Forward again, then back to lists read under each version.
  await release(context, NEXT);
  await pickOtherRule(page, "Need-first rule, without urgency");
  await listShows(page, "need_first_no_u");
  await expect(versionLine(page)).toContainText(`Data version ${NEXT}`);
  for (const [label, rule] of [
    ["Largest-factor rule, with urgency", "bottleneck_u"],
    [RULE.needFirst, "need_first_u"],
  ]) {
    await pickOtherRule(page, label);
    await listShows(page, rule);
  }
  await mainRule(page, RULE.main).click();
  await listShows(page, "additive_no_u");
});

test("the research file read before a release is not shown beside the new version's list", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const copiedRecord = async () => {
    await page.getByRole("dialog").getByRole("button", { name: "Copy the method record" }).click();
    return page.evaluate(() => navigator.clipboard.readText());
  };
  await page.clock.install();
  await openWorkspace(page, "?analyst=1&panel=export");
  expect(await copiedRecord()).toContain(`input_version: ${LATEST}`);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await release(context, NEXT);
  // A file asked for now, beside the list read before the release, is of that list's version, not the API's latest.
  await page.getByRole("button", { name: "Download or print the list" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "10", exact: true }).click();
  expect(await copiedRecord()).toContain(`input_version: ${LATEST}`);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The screen keeps a list it has read for five minutes; after that it reads the list again, now of the new version.
  await page.clock.fastForward("06:00");
  // The method details lay the rules out as their own tiles, so the rule is set as a link would set it.
  const setRule = (rule: string) =>
    page.evaluate((r) => window.__screeningWorkspace!.setState({ rule: r }), rule);
  await setRule("need_first_u");
  await listShows(page, "need_first_u");
  await setRule("additive_no_u");
  await listShows(page, "additive_no_u");
  await expect(versionLine(page)).toContainText(`Data version ${NEXT}`);
  await page.getByRole("button", { name: "Download or print the list" }).click();
  expect(await copiedRecord()).toContain(`input_version: ${NEXT}`);
});

test("a read that answers from a release before the list does keeps the card and the list on screen", async ({
  page,
  context,
}) => {
  const named = namedReads(page);
  await page.clock.install();
  await openWorkspace(page);
  await orderedRow(page, orderedNames("additive_no_u")[0]).click();
  const card = page.locator("[data-slot=school-card]");
  await expect(card).toBeVisible();
  // Notes whether the card or the list ever leaves the page from here on.
  await page.evaluate((list) => {
    const w = window as unknown as { gone: boolean };
    w.gone = false;
    new MutationObserver(() => {
      if (!document.querySelector("[data-slot=school-card]") || !document.querySelector(list)) w.gone = true;
    }).observe(document.body, { subtree: true, childList: true });
  }, ORDERED);

  await release(context, NEXT);
  // Five minutes on, the stored inputs are stale. The guides read them again, and they answer from the new version
  // while the list on screen is still of the old one, so the old version's inputs are read by name.
  await page.clock.fastForward("06:00");
  await (await helpItem(page, "Guides")).click();
  await expect.poll(() => named).toContain(`/api/v1/screening/inputs ${LATEST}`);
  await expect(versionLine(page)).toContainText(`Data version ${LATEST}`);
  await listShows(page, "additive_no_u");
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { gone: boolean }).gone)).toBe(false);
});

test("a card on a version the release deleted reads the list again on Retry, and follows it to the latest data", async ({
  page,
  context,
  problems,
}) => {
  await openWorkspace(page);
  await expect(versionLine(page)).toContainText(`Data version ${LATEST}`);

  // The release makes NEXT the default and deletes the version the list on screen was read from.
  await release(context, NEXT);
  await context.addCookies([{ name: "mock-screening-deleted", value: LATEST, url: APP_ORIGIN }]);
  await orderedRow(page, orderedNames("additive_no_u")[0]).click();
  const card = page.locator("[data-slot=school-card]");
  const retry = card.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();

  await retry.click();
  await expect(versionLine(page)).toContainText(`Data version ${NEXT}`);
  await expect(card.locator("[data-region=inspector-why]")).toBeVisible();
  await expect(retry).toHaveCount(0);

  // The one failed read is the record of the deleted version, asked for once, before Retry: not again after it.
  const deletedReads = problems.filter((p) => p.startsWith("404:") && p.includes(`input_version=${LATEST}`));
  expect(deletedReads).toHaveLength(1);
  expect(problems.filter((p) => !p.includes(`input_version=${LATEST}`) && !p.includes("404"))).toEqual([]);
  problems.length = 0;
});
