/**
 * "Add or complete a school" on the map screen: a panel in the school card's slot. The ranks themselves are held to the
 * scoring engine in tests/your-schools/parity.test.ts; this file checks that the panel shows them, and what a reader can
 * do. Failure modes, each with the test that catches it:
 *  1. The button on the map is missing, cut off, or covers or is covered by something at some width, guides open or
 *     closed, or needs the menu on a phone                  -> "the button is in view and covers nothing..."
 *  2. A completed school shows another rank than the engine gives, or the wrong neighbours; or the form hides what the
 *     record lacks                                          -> "completes a school chosen on the first view..."
 *  3. A waiting school's card leads nowhere, or a school with nothing to fill in offers it; its mark loses the ring, the
 *     card and the panel show together                      -> "a waiting school's card leads to its form..."
 *  4. On the first view, a hollow mark or a waiting row does not pick its school; with a form open, choosing another
 *     school loses what was typed, or says nothing          -> "the map and the list pick the school..."
 *  5. A record that gives 0 classrooms opens with a 0 the reader can leave -> "a record with 0 classrooms..."
 *  6. A new school shows one rank though parts are unknown, hides which, or does not take its district's figure; a
 *     district no box shows still counts                    -> "adds a school from outside the study..." and "a district..."
 *  7. Bad input gives a rank, or the reader is not taken to it, or a choice does not tell a screen reader it is needed
 *                                                           -> "lists what is wrong..."
 *  8. Back leaves the screen instead of closing what is open, or a close leaves an entry behind -> "Back closes..."
 *  9. A reload loses what was typed, or brings it back unasked -> "what was typed survives a reload..."
 * 10. A read that does not work, or brings a new data version, takes the form away -> "a reconnect..."
 * 11. An edit adds a second school; a removal has no way back; a reload loses the schools -> "keeps, edits, removes..."
 * 12. The file misses a field or runs a name as a formula; the email goes elsewhere or misses a detail; something is sent
 *                                                           -> "downloads..." and "asks who is sending..."
 *     A press sends twice, a retry stores twice, a Send that did not work loses what was typed or leaves no way round, a
 *     change after sending looks sent, a removal looks like a deletion, or a long email arrives cut
 *             -> "pressing Send again...", "not sent...", "offline...", "a detail...", "a school changed..." and "details too long..."
 *     A reader is asked who they are to see a rank, or can send without saying; what they say is kept past the tab, in the
 *     address or after Remove all, or asked again for the next school; the step traps or drops the keyboard
 *                                     -> "asks who is sending...", "who is sending stays..." and "Back, Escape..."
 * 13. The study's list, counts, marks, printout or file change once a reader has schools of their own, or the address
 *     carries what they typed                               -> "the study's list, counts..." and "a link carries..."
 * 14. A keyboard cannot finish the task, or is dropped when the panel opens or closes -> "a keyboard alone..."
 * 15. A browser that blocks storage shows a broken panel, or says the schools are kept -> "with storage blocked..."
 * 16. On a phone the panel scrolls sideways with the longest names; forced colours hide a button; a corner is round
 *                                                           -> "fits a 360 px phone..." and "forced colours..."
 * 17. A guide, another rule, compare mode or a saved view stops working with the panel open
 *                                                           -> "a guide, another rule..." and "a view saved..."
 * 18. Scripts that are slow or do not arrive leave a blank printout, or an empty place where the panel or its button
 *     should be, even once the connection is back          -> "with later scripts..." and "with the card's actions..."
 * 19. Another tab's removal hides what this one is typing   -> "a school one tab removes..."
 * 20. On a phone the panel points at a map or list that cannot be seen, or Back skips its first view; at 200 percent
 *     zoom the guides leave the form no room                -> "the first view points..." and "the guides fold..."
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import type { Locator, Page } from "@playwright/test";

import { RECORD_CHECK_TO } from "../lib/screening/copy/card-actions";
import { FILL_LABELS } from "../lib/screening/copy/fill-labels";
import { LAYOUT } from "../lib/screening/copy/words";
import { YOUR_SCHOOLS } from "../lib/screening/copy/your-schools";
import { SHEET } from "../lib/screening/copy/sheet-words";
import { csvRows } from "../lib/screening/method/top-csv";

import {
  APP_ORIGIN,
  INCOMPLETE,
  MAIN_RULE,
  expect,
  keyOf,
  listCount,
  listNames,
  mapLocator,
  markAt,
  openWorkspace,
  orderedRow,
  queuedRow,
  settledMark,
  test,
  useMockDataset,
  waitForMap,
} from "./screening-helpers";

test.describe.configure({ timeout: 60_000 });

const { start: START, form: FORM, result: RESULT, kept: KEPT, sender: SENDER } = YOUR_SCHOOLS;
/** What the engine gives, from the same file the unit test reads. */
const ENGINE = JSON.parse(readFileSync(path.resolve(__dirname, "fixtures/your-schools.json"), "utf8")) as {
  cases: {
    name: string;
    own: { expected: { rank: Record<string, number>; byNeed: Record<string, number> } }[];
  }[];
};
const engine = (name: string) => ENGINE.cases.find((c) => c.name === name)!.own[0].expected;

const K21 = keyOf(MAIN_RULE, "Sample School 21");
const K22 = keyOf(MAIN_RULE, "Sample School 22");
const panel = (page: Page) => page.locator("[data-slot=fill-panel]");
const card = (page: Page) => page.locator("[data-slot=school-card]");
const start = (page: Page) => page.locator("[data-region=fill-start]");
const form = (page: Page) => page.locator("[data-region=school-form]");
const opener = (page: Page) => page.locator("[data-region=fill-open]");
const box = (page: Page, field: keyof typeof FORM.labels) => page.locator(`#own-${field}`);
const result = (page: Page, name: string) => panel(page).getByRole("article", { name });
const mainRank = (page: Page) => panel(page).locator("[data-region=main-rank]");
const needRank = (page: Page) => panel(page).locator("[data-region=need-rank]");
const ownRows = (page: Page) => panel(page).locator("[data-region=own-schools] li");
const submit = (page: Page) => page.getByRole("button", { name: FORM.submit }).click();
const toStart = (page: Page) => page.locator("[data-region=fill-back]").click();
const search = (page: Page) => new URL(page.url()).search;

async function openStart(page: Page) {
  await openWorkspace(page);
  await opener(page).click();
  await expect(start(page)).toBeVisible();
}
async function choose(page: Page, school: string) {
  await start(page).getByLabel(START.school, { exact: true }).selectOption({ label: school });
  await page.getByRole("button", { name: START.open }).click();
  await expect(form(page).getByRole("heading", { name: school })).toBeFocused();
}
async function complete21(page: Page, teachers = "10") {
  await choose(page, "Sample School 21");
  await box(page, "teachers").fill(teachers);
  await submit(page);
  await expect(result(page, "Sample School 21")).toBeVisible();
}
/** The details of the engine's own cases for a new school: 1 of 8 classrooms permanent. */
async function fillDetails(page: Page) {
  const counts = {
    total_classrooms: 8,
    permanent_classrooms: 1,
    teachers: 10,
    teacher_houses: 5,
    libraries: 1,
    workshops: 0,
    practical_skills_buildings: 0,
    home_economics_buildings: 0,
    computer_labs: 1,
    specialized_classrooms: 1,
  } as const;
  for (const [field, count] of Object.entries(counts))
    await box(page, field as keyof typeof counts).fill(String(count));
  for (const [field, key] of [
    ["power_source", "generator"],
    ["water_source", "tank"],
    ["locality", "remote"],
  ] as const)
    await panel(page)
      .getByRole("radio", { name: FORM.choice(field, key), exact: true })
      .check();
}

for (const [width, height] of [
  [360, 740],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1280, 800],
  [1440, 900],
] as const)
  for (const guides of ["open", "closed"] as const)
    test.describe(`at ${width} px, guides ${guides}`, () => {
      test.use({ viewport: { width, height }, firstVisit: guides === "open" });
      test("the button is in view and covers nothing, and nothing covers it", async ({ page }) => {
        await page.goto("/screening");
        await expect(listCount(page)).not.toBeEmpty();
        await expect(page.getByTestId("guide-rail")).toHaveCount(guides === "open" ? 1 : 0);
        const check = async (where: string) => {
          await expect(opener(page)).toBeInViewport({ ratio: 1 });
          await expect(opener(page)).toHaveText(FILL_LABELS.open);
          const found = await opener(page).evaluate((button) => {
            const a = button.getBoundingClientRect();
            const hits = [
              [a.left + 2, a.top + 2],
              [a.right - 2, a.top + 2],
              [a.left + 2, a.bottom - 2],
              [a.right - 2, a.bottom - 2],
            ].filter(([x, y]) => !button.contains(document.elementFromPoint(x, y)));
            const others =
              '[data-region="actions"], [data-region="slot-hint"], [data-slot="legend"], [data-region="caveat"], ' +
              '[data-testid="guide-rail"], [data-slot="column"], [data-region="pane-switch"] button, ' +
              ".maplibregl-ctrl-group, [data-testid=attribution]";
            const over = [...document.querySelectorAll(others)]
              .filter((el) => getComputedStyle(el).visibility !== "hidden")
              .filter((el) => {
                const b = el.getBoundingClientRect();
                return (
                  b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
                );
              })
              .map((el) => el.className || el.tagName);
            // Linux sets the text about 20 px wider than a Mac, so the words need that much to spare.
            const words = document.createRange();
            words.selectNodeContents(button);
            const spare = a.width - words.getBoundingClientRect().width;
            return { hits, over, spare };
          });
          expect(found.hits, `${where}: covered at`).toEqual([]);
          expect(found.over, `${where}: meets`).toEqual([]);
          if (width < 1024) expect(found.spare, `${where}: room to spare`).toBeGreaterThanOrEqual(20);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
            where
          ).toBe(true);
        };
        if (width >= 1024) {
          await waitForMap(page);
          await expect(page.locator("[data-slot=legend]")).toBeVisible();
          await check("map");
          // No school's mark is under it: the map keeps its marks above the foot.
          const b = (await opener(page).boundingBox())!;
          for (const name of await listNames(page)) {
            const at = await markAt(page, keyOf(MAIN_RULE, name));
            if (at) expect(at.y < b.y || at.x > b.x + b.width || at.x < b.x, name).toBe(true);
          }
          // The whole key, opened above the button, stays clear of the actions, the zoom buttons and the hint.
          await page.getByRole("button", { name: LAYOUT.keyMore }).click();
          const key = (await page.locator("[data-slot=legend]").boundingBox())!;
          const actions = (await page.locator("[data-region=actions]").boundingBox())!;
          expect(key.y).toBeGreaterThanOrEqual(actions.y + actions.height);
          for (const under of [".maplibregl-ctrl-group", "[data-region=slot-hint]"]) {
            const b = (await page.locator(under).boundingBox())!;
            const meets =
              key.x < b.x + b.width &&
              b.x < key.x + key.width &&
              key.y < b.y + b.height &&
              b.y < key.y + key.height;
            expect(meets, `the open key meets ${under}`).toBe(false);
          }
          await check("the key open");
          return;
        }
        await check("List");
        await page
          .locator("[data-region=pane-switch]")
          .getByRole("button", { name: "Map", exact: true })
          .click();
        await waitForMap(page);
        await check("Map");
      });
    });

test("completes a school chosen on the first view, and shows the rank a real run would give it", async ({
  page,
}) => {
  await openStart(page);
  // Choosing a province leaves its schools alone; the button without a school says what to do.
  await start(page).getByLabel(START.province, { exact: true }).selectOption("South Province");
  await expect(start(page).locator("option", { hasText: "Sample School" })).toHaveText(["Sample School 24"]);
  await page.getByRole("button", { name: START.open }).click();
  await expect(start(page).getByLabel(START.school, { exact: true })).toBeFocused();
  await expect(page.getByText(START.chooseFirst)).toBeVisible();
  await start(page).getByLabel(START.province, { exact: true }).selectOption("");

  await choose(page, "Sample School 21");
  await expect(form(page)).toContainText(FORM.lead(1, 0, 13));
  await expect(panel(page).getByText(FORM.missing)).toHaveCount(1);
  await expect(box(page, "teachers")).toHaveAccessibleDescription(FORM.missing);
  await expect(box(page, "teachers")).toHaveValue("");
  await expect(box(page, "total_classrooms")).toHaveValue("8");
  await expect(
    panel(page).getByRole("radio", { name: FORM.choice("power_source", "generator") })
  ).toBeChecked();
  await box(page, "teachers").fill("10");
  await submit(page);

  const { rank, byNeed } = engine("one completed school");
  const got = result(page, "Sample School 21");
  await expect(got.getByRole("heading", { name: "Sample School 21" })).toBeFocused();
  await expect(panel(page).getByRole("status")).toHaveText(
    RESULT.said("Sample School 21", {
      kind: "one",
      rank: rank.rank,
      of: rank.of,
      ranges: 0,
      above: null,
      below: null,
    })
  );
  await expect(mainRank(page)).toContainText(`${rank.rank}th of ${rank.of} schools`);
  await expect(mainRank(page)).toContainText(RESULT.ranges(5));
  await expect(needRank(page)).toContainText(`Equal ${byNeed.rank}th of ${byNeed.of} schools`);
  await expect(got).toContainText(RESULT.own);
  await got.getByText(RESULT.parts).click();
  await expect(got.getByRole("row", { name: /3 of 6|5 houses for 10 teachers/ })).toHaveCount(2);

  // A neighbour opens as its card, and the study's own rank is there.
  await expect(got.locator("[data-region=neighbours] button")).toHaveText([
    "16th, Sample School 04",
    "18th, Sample School 23",
  ]);
  await got.getByRole("button", { name: "18th, Sample School 23" }).click();
  await expect(card(page)).toContainText("Sample School 23");
  await expect(card(page).getByTestId("card-place")).toHaveText("17th");
  await expect(panel(page)).toHaveCount(0);
});

test("a waiting school's card leads to its form, with the ring on its mark, and closing it returns to the card", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWorkspace(page);
  await queuedRow(page, "Sample School 21").click();
  const fill = card(page).locator("[data-region=fill-record]");
  await expect(fill).toHaveText(FILL_LABELS.record);
  await fill.click();
  await expect(form(page).getByRole("heading", { name: "Sample School 21" })).toBeFocused();
  await expect(card(page)).toHaveCount(0);
  await expect(mapLocator(page)).toHaveAttribute("data-selected-key", K21);
  await expect(orderedRow(page, "Sample School 08")).toBeVisible();
  // The panel takes the card's own slot.
  const slot = (await panel(page).boundingBox())!;
  expect(slot.width).toBe(392);

  await page.getByTestId("close-fill").click();
  await expect(card(page)).toContainText("Sample School 21");
  await expect(fill).toBeFocused();

  // A school in order has nothing to fill in. Nor has one that only the map's data holds back.
  await orderedRow(page, "Sample School 08").click();
  await expect(card(page).getByTestId("print-school")).toBeEnabled();
  await expect(fill).toHaveCount(0);
});

test("a school held back by something other than its own details has no button to fill them in", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await useMockDataset(context, "ties-and-ranges");
  await page.goto("/screening");
  for (const [name, count] of [
    ["Queue Reach", 0],
    ["Queue Area Context", 0],
    ["Queue Negative Stock", 1],
    ["Queue Zero Denominator", 1],
  ] as const) {
    await page.locator(`${INCOMPLETE} button`, { hasText: name }).click();
    await expect(card(page)).toContainText(name);
    await expect(card(page).getByTestId("print-school")).toBeEnabled();
    await expect(card(page).locator("[data-region=fill-record]"), name).toHaveCount(count);
  }
});

test("the map and the list pick the school, and another choice keeps what was typed", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStart(page);
  const at = await settledMark(page, K21);
  await page.mouse.click(at.x, at.y);
  await expect(form(page).getByRole("heading", { name: "Sample School 21" })).toBeVisible();
  await box(page, "teachers").fill("37");

  // Another waiting school: its own form, and a line that says the first is kept.
  await queuedRow(page, "Sample School 22").click();
  await expect(form(page).getByRole("heading", { name: "Sample School 22" })).toBeVisible();
  await expect(page.getByText(KEPT.toast("Sample School 21"))).toBeVisible();
  // A school in order: its card, as ever.
  await orderedRow(page, "Sample School 08").click();
  await expect(card(page)).toContainText("Sample School 08");
  await expect(panel(page)).toHaveCount(0);

  await opener(page).click();
  await expect(panel(page).locator("[data-region=unfinished] li")).toHaveCount(1);
  await panel(page)
    .getByRole("button", { name: RESULT.forSchool(KEPT.go, "Sample School 21") })
    .click();
  await panel(page).getByRole("button", { name: KEPT.go }).click();
  await expect(box(page, "teachers")).toHaveValue("37");
});

test("a record with 0 classrooms opens with both classroom boxes empty and says what it gives", async ({
  page,
  context,
}) => {
  await useMockDataset(context, "provinces");
  await page.goto("/screening");
  await opener(page).click();
  await choose(page, "South Zero Classrooms");
  await expect(form(page)).toContainText(FORM.lead(0, 2, 13));
  for (const field of ["total_classrooms", "permanent_classrooms"] as const) {
    await expect(box(page, field)).toHaveValue("");
    await expect(box(page, field)).toHaveAccessibleDescription(/The record gives \d+\. Check it\./);
  }
  await box(page, "total_classrooms").fill("0");
  await submit(page);
  await expect(box(page, "total_classrooms")).toBeFocused();
  await expect(box(page, "total_classrooms")).toHaveAccessibleDescription(/enter at least 1/);
  await expect(box(page, "permanent_classrooms")).toHaveAttribute("aria-invalid", "true");
});

test("adds a school from outside the study, with a range for what is unknown and one rank by need", async ({
  page,
  context,
}) => {
  await useMockDataset(context, "province-map");
  await page.goto("/screening");
  await opener(page).click();
  await page.getByRole("button", { name: START.add }).click();
  await box(page, "name").fill("New School");
  await box(page, "province").selectOption("Milne Bay");
  await box(page, "district").selectOption("Milne Bay Sample District");
  await fillDetails(page);
  await submit(page);

  const known = engine("a school outside the study, in a district of the study");
  await expect(result(page, "New School")).toBeVisible();
  await expect(mainRank(page)).toContainText(
    `${known.rank.first}nd to ${known.rank.last}th of ${known.rank.of} schools`
  );
  await expect(mainRank(page)).toContainText(RESULT.unknown(["R", "Q", "E", "L"]));
  await expect(mainRank(page)).toContainText(RESULT.district("Milne Bay Sample District"));
  await expect(needRank(page)).toContainText(`${known.byNeed.rank}th of ${known.byNeed.of} schools`);
  await expect(panel(page).locator("[data-region=neighbours]")).toHaveCount(0);

  // The same school in a district the study does not have: its district context is unknown too.
  await panel(page).getByRole("button", { name: RESULT.edit }).click();
  await box(page, "province").selectOption({ label: FORM.otherProvince });
  await expect(page.getByText(FORM.unlisted)).toBeVisible();
  await panel(page).getByLabel(FORM.typeProvince).fill("Oro");
  await panel(page).getByLabel(FORM.typeDistrict).fill("Elsewhere");
  await submit(page);
  const unlisted = engine("a school outside the study, in no district of the study");
  await expect(mainRank(page)).toContainText(
    `${unlisted.rank.first}st to ${unlisted.rank.last}th of ${unlisted.rank.of} schools`
  );
  await expect(mainRank(page)).toContainText(RESULT.unknown(["A", "R", "Q", "E", "L"]));
  await toStart(page);
  await expect(ownRows(page)).toHaveCount(1);
});

test("a district picked under a typed province does not stay when the province changes", async ({ page }) => {
  await openStart(page);
  await page.getByRole("button", { name: START.add }).click();
  await box(page, "name").fill("Example Hill");
  await box(page, "province").selectOption({ label: FORM.otherProvince });
  await panel(page).getByLabel(FORM.typeProvince).fill("North Province");
  await page.locator("#own-district-list").selectOption("North One");
  await panel(page).getByLabel(FORM.typeProvince).fill("Elsewhere");
  await expect(panel(page).getByLabel(FORM.typeDistrict)).toHaveValue("");
  await fillDetails(page);
  await submit(page);
  await expect(page.locator("[data-region=errors]").getByRole("link")).toHaveText([/district/]);
});

test("lists what is wrong, goes to the first box, and gives no rank until it is right", async ({ page }) => {
  await openStart(page);
  await page.getByRole("button", { name: START.add }).click();
  await submit(page);
  const errors = page.locator("[data-region=errors]");
  await expect(errors).toContainText(FORM.errors(15));
  await expect(box(page, "name")).toBeFocused();
  await expect(box(page, "name")).toHaveAttribute("aria-invalid", "true");
  const power = panel(page).getByRole("radiogroup", { name: FORM.labels.power_source });
  await expect(power).toHaveAttribute("aria-required", "true");
  await expect(power).toHaveAttribute("aria-invalid", "true");

  // A line of the summary leads to its box, and a box that changes leaves the summary.
  await errors.getByRole("link", { name: /^Teachers/ }).click();
  await expect(box(page, "teachers")).toBeFocused();
  await page.keyboard.type("12");
  await expect(errors).toContainText(FORM.errors(14));

  await box(page, "name").fill("Sample School 08");
  await box(page, "province").selectOption("North Province");
  await box(page, "district").selectOption("North One");
  await fillDetails(page);
  await box(page, "permanent_classrooms").fill("9");
  await submit(page);
  await expect(errors.getByRole("link")).toHaveText([
    /already in the study's list/,
    /9 permanent classrooms but 8 classrooms in all/,
  ]);
  await box(page, "name").fill("Example Hill");
  // Either classroom count can be the wrong one, so changing the total answers for both.
  await box(page, "total_classrooms").fill("10");
  await expect(errors).toHaveCount(0);
  await submit(page);
  await expect(result(page, "Example Hill")).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

  test("Back closes what is open, one thing at a time, and leaves nothing behind", async ({ page }) => {
    await page.route("**/the-page-before", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><title>The page before</title><link rel="icon" href="data:,">',
      })
    );
    await page.goto("/the-page-before");
    await page.goto("/screening");
    await opener(page).tap();
    await expect(start(page)).toBeVisible();
    expect(search(page)).toBe("?fill=open");
    await choose(page, "Sample School 21");
    await expect.poll(() => search(page)).toBe(`?view=queue&school=${K21}&fill=open`);
    await page.goBack();
    await expect(start(page)).toBeVisible();
    await page.getByRole("button", { name: START.add }).tap();
    await expect(form(page)).toBeVisible();
    await page.goBack();
    await expect(start(page)).toBeVisible();
    await page.goBack();
    await expect(panel(page)).toHaveCount(0);
    await expect(orderedRow(page, "Sample School 08")).toBeVisible();

    // From a card: Back from the form is the card, then the list.
    await queuedRow(page, "Sample School 21").tap();
    await card(page).locator("[data-region=fill-record]").tap();
    await expect(form(page)).toBeVisible();
    await page.goBack();
    await expect(card(page)).toContainText("Sample School 21");
    await page.goBack();
    await expect(card(page)).toHaveCount(0);

    // Closed from two deep, by its own button, both entries go: the next Back leaves the tool.
    await opener(page).tap();
    await page.getByRole("button", { name: START.add }).tap();
    await page.getByTestId("close-fill").tap();
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).searchParams.has("fill")).toBe(false);
    await page.goBack();
    await expect(page).toHaveURL(/\/the-page-before$/);
  });

  test("the first view points only at what can be seen, and Back keeps its order when List and Map switch", async ({
    page,
  }) => {
    const pane = (name: string) =>
      page.locator("[data-region=pane-switch]").getByRole("button", { name, exact: true });
    await page.goto("/screening");
    await opener(page).tap();
    await expect(start(page)).toContainText(START.queue(3, "here"));
    await pane("Map").tap();
    await expect(start(page)).toContainText(START.queue(3, "map"));
    await page.goBack();
    await expect(start(page)).toContainText(START.queue(3, "here"));
    await page.goBack();
    await expect(panel(page)).toHaveCount(0);

    // Opened from the map, then the list chosen over the form: Back is the first view, then the map, then the list.
    await pane("Map").tap();
    await opener(page).tap();
    await choose(page, "Sample School 21");
    await pane("List").tap();
    await page.goBack();
    await expect(start(page)).toBeVisible();
    await page.goBack();
    await expect(panel(page)).toHaveCount(0);
    await expect(pane("Map")).toHaveAttribute("aria-pressed", "true");
    await page.goBack();
    await expect(pane("List")).toHaveAttribute("aria-pressed", "true");
    expect(search(page).replace("?view=queue", "")).toBe("");
  });

  test("Back from Map on a link returns to what the link opened", async ({ page }) => {
    for (const [link, view] of [
      [`?school=${keyOf(MAIN_RULE, "Sample School 08")}`, card(page)],
      ["?fill=open", start(page)],
    ] as const) {
      await page.goto("/about");
      await page.goto(`/screening${link}`);
      await expect(view).toBeVisible();
      const pane = (name: string) =>
        page.locator("[data-region=pane-switch]").getByRole("button", { name, exact: true });
      await pane("Map").tap();
      await page.goBack();
      await expect(pane("List")).toHaveAttribute("aria-pressed", "true");
      await expect(view).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(/\/about$/);
    }
  });

  test("Guides under Help closes the panel and shows them, and what was typed stays", async ({ page }) => {
    await page.goto(`/screening?school=${K21}&fill=open`);
    await box(page, "teachers").fill("12");
    await page.locator("[data-region=help-button]:visible").tap();
    const guides = page.locator("[data-region=guides]:visible");
    await expect(guides).toHaveAttribute("aria-pressed", "false");
    await guides.tap();
    await expect(page.getByTestId("guide-rail")).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    await card(page).locator("[data-region=fill-record]").tap();
    await panel(page).getByRole("button", { name: KEPT.go }).tap();
    await expect(box(page, "teachers")).toHaveValue("12");
  });

  test("fits a 360 px phone at every step, with the longest names", async ({ page, context, problems }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await useMockDataset(context, "worst-names");
    await page.goto("/screening");
    const fits = async (step: string) => {
      const wide = await panel(page).evaluate((root) => {
        const scroll = [...root.children].find((el) => getComputedStyle(el).overflowY === "auto")!;
        return [
          scroll.scrollWidth - scroll.clientWidth,
          document.documentElement.scrollWidth - window.innerWidth,
        ];
      });
      expect(wide, step).toEqual([0, 0]);
    };
    await opener(page).tap();
    await expect(start(page)).toContainText(START.none);
    await fits("first view");
    await page.getByRole("button", { name: START.add }).tap();
    await submit(page);
    await fits("form with every problem");
    await box(page, "name").fill("W".repeat(120));
    await box(page, "province").selectOption("Province of the Far Eastern Isles");
    await box(page, "district").selectOption({ index: 1 });
    await fillDetails(page);
    await fits("form filled in");
    await submit(page);
    await expect(panel(page).getByRole("article")).toBeVisible();
    await panel(page).getByText(RESULT.parts).click();
    await fits("result");
    await sendButton(page).click();
    await pressSend(page);
    await fits("who is sending, with every problem");
    await typeSender(page, { ...ANNA, name: "W".repeat(100), organisation: "W".repeat(120) });
    await answerWith(page, "off");
    await pressSend(page);
    await expect(notSent(page)).toBeVisible();
    await page.getByRole("button", { name: SENDER.byEmail }).click();
    await fits("not sent, by email");
    await page.goBack();
    await toStart(page);
    await expect(ownRows(page)).toHaveCount(1);
    await fits("own schools");
    await ownRows(page).getByRole("button").first().click();
    await panel(page).getByRole("button", { name: RESULT.remove, exact: true }).click();
    await expect(page.getByRole("button", { name: RESULT.undo })).toBeVisible();
    await fits("removed");
    problems.length = 0;
  });
});

test.describe("at 200 percent zoom on a small laptop, on a first visit", () => {
  test.use({ viewport: { width: 640, height: 400 }, firstVisit: true });
  test("the guides fold away while the form is open, and come back after it", async ({ page }) => {
    await page.goto(`/screening?school=${K21}`);
    const rail = page.getByTestId("guide-rail");
    await expect(rail).toBeVisible();
    await card(page).locator("[data-region=fill-record]").click();
    await expect(form(page)).toBeVisible();
    await expect(rail).toHaveCount(0);
    const room = await form(page).evaluate((el) => el.closest("aside")!.children[1].clientHeight);
    expect(room).toBeGreaterThanOrEqual(180);
    await page.getByTestId("close-fill").click();
    await expect(card(page)).toBeVisible();
    await expect(rail).toBeVisible();
  });
});

test("what was typed survives a reload and a closed panel, and is offered, not forced", async ({ page }) => {
  await openStart(page);
  await choose(page, "Sample School 21");
  await box(page, "teachers").fill("37");
  await page.reload();
  const offer = page.locator("[data-region=draft-offer]");
  await expect(offer).toContainText(KEPT.ask);
  await offer.getByRole("button", { name: KEPT.go }).click();
  await expect(box(page, "teachers")).toHaveValue("37");

  await page.getByTestId("close-fill").click();
  await expect(page.getByText(KEPT.toast("Sample School 21"))).toBeVisible();
  await card(page).locator("[data-region=fill-record]").click();
  await offer.getByRole("button", { name: KEPT.again }).click();
  await expect(box(page, "teachers")).toHaveValue("");
  await toStart(page);
  await expect(panel(page).locator("[data-region=unfinished]")).toHaveCount(0);

  // A new school's draft too, and a saved one leaves no draft behind.
  await page.getByRole("button", { name: START.add }).click();
  await box(page, "name").fill("Example Hill");
  await page.reload();
  await offer.getByRole("button", { name: KEPT.go }).click();
  await expect(box(page, "name")).toHaveValue("Example Hill");
  await box(page, "province").selectOption("North Province");
  await box(page, "district").selectOption("North One");
  await fillDetails(page);
  await submit(page);
  await expect(result(page, "Example Hill")).toBeVisible();
  await page.reload();
  await expect(result(page, "Example Hill")).toBeVisible();
  await toStart(page);
  await expect(panel(page).locator("[data-region=unfinished]")).toHaveCount(0);
});

for (const [what, cookie] of [
  ["reads that do not work", ["mock-screening-fail", encodeURIComponent("rules:503|results:503|inputs:503")]],
  ["a new data version", ["mock-screening-release", "synthetic-fixture-v2"]],
] as const)
  test(`a reconnect that brings ${what} leaves the open form and what was typed`, async ({
    page,
    context,
    problems,
  }) => {
    await page.clock.install();
    await openStart(page);
    await choose(page, "Sample School 21");
    await box(page, "teachers").fill("37");
    await context.addCookies([{ name: cookie[0], value: cookie[1], url: APP_ORIGIN }]);
    const asked: number[] = [];
    page.on("response", (r) => {
      if (r.url().includes("/screening/results")) asked.push(r.status());
    });
    // Past the time the reads count as fresh, a connection that comes back asks for them again.
    await page.clock.fastForward(6 * 60 * 1000);
    await context.setOffline(true);
    await context.setOffline(false);
    await expect
      .poll(async () => {
        await page.clock.runFor(500);
        return asked.length;
      })
      .toBeGreaterThan(1);
    await page.clock.runFor(3000);
    await expect(box(page, "teachers")).toHaveValue("37");
    await expect(page.locator("[data-region=draft-offer]")).toHaveCount(0);
    await submit(page);
    await expect(result(page, "Sample School 21")).toBeVisible();
    problems.length = 0;
  });

test("keeps, edits, removes and puts back the reader's schools", async ({ page }) => {
  await openStart(page);
  await complete21(page);
  await page.reload();
  await expect(mainRank(page)).toContainText("17th of 18 schools");
  await panel(page).getByRole("button", { name: RESULT.edit }).click();
  await expect(box(page, "teachers")).toHaveValue("10");
  await box(page, "teacher_houses").fill("0");
  await submit(page);
  await expect(result(page, "Sample School 21")).toContainText("0 houses for 10 teachers");
  await toStart(page);
  await choose(page, "Sample School 22");
  await panel(page)
    .getByRole("radio", { name: FORM.choice("locality", "remote"), exact: true })
    .check();
  await submit(page);
  await toStart(page);
  await expect(ownRows(page)).toHaveCount(2);

  await ownRows(page).filter({ hasText: "Sample School 22" }).getByRole("button").click();
  await panel(page).getByRole("button", { name: RESULT.remove, exact: true }).click();
  await expect(ownRows(page)).toHaveCount(1);
  await expect(panel(page).getByRole("status")).toHaveText(RESULT.removed("Sample School 22", "no"));
  await expect(page.getByRole("button", { name: RESULT.undo })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(ownRows(page)).toHaveCount(2);
  await expect(start(page).getByRole("heading", { name: YOUR_SCHOOLS.title })).toBeFocused();
  await page.getByRole("button", { name: RESULT.removeAll }).click();
  await expect(ownRows(page)).toHaveCount(0);
  await page.reload();
  await expect(start(page)).toBeVisible();
  await expect(ownRows(page)).toHaveCount(0);
});

test("downloads the reader's schools, with every detail and no name a spreadsheet would run", async ({
  page,
}) => {
  await openStart(page);
  await page.getByRole("button", { name: START.add }).click();
  await box(page, "name").fill("=SUM(1,2) School");
  await box(page, "province").selectOption("North Province");
  await box(page, "district").selectOption({ label: FORM.otherDistrict });
  await panel(page).getByLabel(FORM.typeDistrict).fill("@Elsewhere");
  await fillDetails(page);
  await submit(page);
  await toStart(page);
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: RESULT.download }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toMatch(/^rise-png-your-schools-\d{4}-\d\d-\d\d\.csv$/);
  const rows = csvRows(readFileSync(await download.path(), "utf8"));
  expect(rows[1]).toEqual([YOUR_SCHOOLS.file.own]);
  const [head, school] = rows.slice(2);
  const cells = Object.fromEntries(head.map((name, i) => [name, school[i]]));
  expect(cells).toMatchObject({
    School: "'=SUM(1,2) School",
    "School ID": "",
    Province: "North Province",
    District: "'@Elsewhere",
    "How it was entered": YOUR_SCHOOLS.file.added,
    "All classrooms": "8",
    "Permanent classrooms": "1",
    Teachers: "10",
    "Houses for teachers": "5",
    Libraries: "1",
    Workshops: "0",
    "Practical-skills rooms": "0",
    "Home-economics rooms": "0",
    "Computer laboratories": "1",
    "Special classrooms": "1",
    "Power source": "A generator",
    "Water source": "A tank, rainwater, a well or a bore",
    Remoteness: "Remote",
    "Schools counted": "23",
  });
  expect(cells["Rank under the main method"]).toMatch(/^\d+\w\w to \d+\w\w$/);
  expect(rows).toHaveLength(4);
});

/** An invented person. */
const ANNA = { name: "Anna Example", email: "anna@example.org", organisation: "Example Education Office" };
const senderBox = (page: Page, field: keyof typeof ANNA) => page.locator(`#own-sender-${field}`);
const senderStep = (page: Page) => panel(page).locator("[data-region=sender]");
const sendButton = (page: Page) => panel(page).getByRole("button", { name: RESULT.send });
async function typeSender(page: Page, who = ANNA) {
  for (const field of ["name", "email", "organisation"] as const)
    await senderBox(page, field).fill(who[field]);
}
/** The mail links the page opens, instead of the computer's email. */
async function catchMail(page: Page) {
  const opened: string[] = [];
  await page.exposeFunction("__mailOpened", (href: string) => void opened.push(href));
  await page.addInitScript(() =>
    window.addEventListener(
      "click",
      (event) => {
        const link = (event.target as Element).closest?.<HTMLAnchorElement>('a[href^="mailto:"]');
        if (!link) return;
        event.preventDefault();
        void (window as unknown as { __mailOpened: (href: string) => void }).__mailOpened(link.href);
      },
      true
    )
  );
  return opened;
}
/** A mail link's parts, read as RFC 6068 says, where a plus sign is a plus sign. */
function mailOf(href: string) {
  const [to, query] = href.replace("mailto:", "").split("?");
  const parts = Object.fromEntries(query.split("&").map((p) => p.split("=").map(decodeURIComponent)));
  return { to, subject: parts.subject, lines: parts.body.split("\r\n") };
}

/** What the API is asked to answer a Send with; null for storing it, as it does unasked. */
async function answerWith(page: Page, answer: string | null) {
  await page.context().clearCookies({ name: "mock-submissions" });
  if (answer) await page.context().addCookies([{ name: "mock-submissions", value: answer, url: APP_ORIGIN }]);
}
/** Every body the page has sent, and every address it wrote to. */
function watchSends(page: Page) {
  const bodies: Record<string, unknown>[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET") return;
    expect(`${request.method()} ${request.url()}`).toBe(`POST ${APP_ORIGIN}/api/v1/submissions`);
    bodies.push(request.postDataJSON());
  });
  return bodies;
}
const notSent = (page: Page) => senderStep(page).locator("[data-region=not-sent]");
const sentNote = (page: Page) => panel(page).locator("[data-region=sent]");
const pressSend = (page: Page, name: string = SENDER.send) =>
  page.getByRole("button", { name, exact: true }).click();
async function toSender(page: Page) {
  await openStart(page);
  await complete21(page, "12");
  await sendButton(page).click();
  await typeSender(page);
}

test("asks who is sending only when a reader sends, and sends nothing until the three are right", async ({
  page,
}) => {
  const bodies = watchSends(page);
  await openStart(page);
  // The rank comes first, with no question about the reader.
  await complete21(page, "12");
  await expect(mainRank(page)).toContainText("of 18 schools");
  await sendButton(page).click();
  await expect(senderStep(page).getByRole("heading", { name: SENDER.title })).toBeFocused();
  await expect(senderStep(page)).toContainText(SENDER.what);
  await expect(senderStep(page).getByRole("link", { name: SENDER.privacy })).toHaveAttribute(
    "href",
    "/privacy#submissions"
  );
  await pressSend(page);
  const errors = senderStep(page).locator("[data-region=errors]");
  await expect(errors).toContainText(SENDER.errors(3));
  await expect(senderBox(page, "name")).toBeFocused();
  await expect(senderBox(page, "name")).toHaveAttribute("aria-invalid", "true");
  await expect(senderBox(page, "name")).toHaveAccessibleDescription(SENDER.problem("name", "missing"));
  await typeSender(page, { ...ANNA, email: "anna.example.org" });
  await expect(errors).toHaveCount(0);
  await pressSend(page);
  await expect(senderBox(page, "email")).toBeFocused();
  await expect(errors.getByRole("link")).toHaveText([SENDER.problem("email", "email")]);
  expect(bodies).toEqual([]);

  await senderBox(page, "email").fill(ANNA.email);
  await page.keyboard.press("Enter");
  await expect(sentNote(page)).toHaveText(RESULT.sentOn("8 December 2026"));
  await expect(panel(page).getByRole("status")).toHaveText(RESULT.sentOn("8 December 2026"));
  await expect(result(page, "Sample School 21").getByRole("heading").first()).toBeFocused();
  await expect(sendButton(page)).toHaveCount(0);
  expect(bodies).toEqual([
    {
      id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
      kind: "study",
      school_id: K21,
      input_version: "synthetic-fixture-v1",
      details: {
        total_classrooms: 8,
        permanent_classrooms: 6,
        teachers: 12,
        teacher_houses: 5,
        libraries: 1,
        workshops: 0,
        practical_skills_buildings: 0,
        home_economics_buildings: 0,
        computer_labs: 1,
        specialized_classrooms: 1,
        power_source: "generator",
        water_source: "tank",
        locality: "remote",
      },
      contributor: ANNA,
    },
  ]);
  // The mark stays with the school, and holds nothing about the sender.
  await page.reload();
  await expect(sentNote(page)).toHaveText(RESULT.sentOn("8 December 2026"));
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/anna/i);
});

test("pressing Send again while it is on its way sends once, and closing the panel does not stop it", async ({
  page,
}) => {
  const bodies = watchSends(page);
  let answer = () => {};
  await page.route("**/api/v1/submissions", async (route) => {
    await new Promise<void>((resolve) => (answer = resolve));
    await route.continue();
  });
  await toSender(page);
  await page.getByRole("button", { name: SENDER.send, exact: true }).dblclick();
  const button = page.getByRole("button", { name: SENDER.sending });
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await button.click({ force: true });
  await page.keyboard.press("Enter");
  await page.getByTestId("close-fill").click();
  await expect(panel(page)).toHaveCount(0);
  answer();
  await card(page).locator("[data-region=fill-record]").click();
  await expect(sentNote(page)).toHaveText(RESULT.sentOn("8 December 2026"));
  expect(bodies).toHaveLength(1);
});

for (const [answer, why] of [
  ["404", "down"],
  ["405", "down"],
  ["off", "down"],
  ["limit", "full"],
  ["version_gone", "moved"],
] as const)
  test(`not sent (${answer}) says why, keeps everything typed, and the retry that works uses the same id`, async ({
    page,
    problems,
  }) => {
    const bodies = watchSends(page);
    const opened = await catchMail(page);
    await toSender(page);
    await answerWith(page, answer);
    await pressSend(page);
    await expect(notSent(page)).toContainText(SENDER.why({ why }));
    for (const field of ["name", "email", "organisation"] as const)
      await expect(senderBox(page, field)).toHaveValue(ANNA[field]);
    // The email is the way round it, with every detail.
    await page.getByRole("button", { name: SENDER.byEmail }).click();
    await expect.poll(() => opened.length).toBe(1);
    const mail = mailOf(opened[0]);
    expect(mail.to).toBe(RECORD_CHECK_TO);
    expect(mail.subject).toBe(`Missing details: Sample School 21 (${K21})`);
    expect(mail.lines).toEqual(
      expect.arrayContaining([
        `School ID: ${K21}`,
        "Teachers: 12 (record: blank)",
        "Remoteness: Remote",
        "Sender's name: Anna Example",
        "Sender's email: anna@example.org",
        "Sender's organisation: Example Education Office",
      ])
    );
    await answerWith(page, null);
    await page.reload();
    await pressSend(page);
    await expect(sentNote(page)).toBeVisible();
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(problems.length).toBeGreaterThan(0);
    problems.length = 0;
  });

test("offline, no answer in time, and a changed sender after either", async ({ page, context, problems }) => {
  await page.clock.install();
  const bodies = watchSends(page);
  await toSender(page);
  await context.setOffline(true);
  await pressSend(page);
  await expect(notSent(page)).toContainText(SENDER.why({ why: "offline" }));
  await context.setOffline(false);
  await answerWith(page, "hang");
  await pressSend(page, SENDER.again);
  await expect(page.getByRole("button", { name: SENDER.sending })).toBeVisible();
  await page.clock.fastForward(31_000);
  await expect(notSent(page)).toContainText(SENDER.why({ why: "unsure" }));
  // It may have arrived. With another name on it, it is another submission.
  await answerWith(page, null);
  await senderBox(page, "name").fill("Anna B. Example");
  await pressSend(page, SENDER.again);
  await expect(sentNote(page)).toBeVisible();
  // Offline, nothing left the browser.
  expect(bodies).toHaveLength(2);
  expect(bodies[1].id).not.toBe(bodies[0].id);
  problems.length = 0;
});

test("an answer lost on the way says it may have arrived, and whatever the reader does next stores it once", async ({
  page,
  problems,
}) => {
  const bodies = watchSends(page);
  await toSender(page);
  // It arrives, and the answer does not.
  await page.route(
    "**/api/v1/submissions",
    async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    },
    { times: 1 }
  );
  await pressSend(page);
  await expect(notSent(page)).toContainText(SENDER.notSent({ why: "unsure" }));
  await expect(notSent(page)).toContainText(SENDER.why({ why: "unsure" }));
  // The browser keeps nothing of the sender once the boxes are empty.
  const holds = () =>
    page.evaluate(() =>
      [sessionStorage, localStorage].flatMap((s) =>
        Object.keys(s).filter((key) => /anna|Example Education/i.test(s.getItem(key)!))
      )
    );
  expect(await holds()).toEqual(["rise-your-schools-sender-v1"]);
  for (const field of ["name", "email", "organisation"] as const) await senderBox(page, field).fill("");
  expect(await holds()).toEqual([]);

  // The rank view says it may have arrived, and so do both views after a reload.
  await toStart(page);
  const maybe = panel(page).locator("[data-region=maybe-sent]");
  await expect(maybe).toHaveText(RESULT.maybeSent);
  await page.reload();
  await expect(maybe).toHaveText(RESULT.maybeSent);
  await sendButton(page).click();
  await expect(notSent(page)).toContainText(SENDER.why({ why: "unsure" }));

  // Removing it says it may have arrived; the way back, then the form saved as it was, is still the same submission.
  await toStart(page);
  await panel(page).getByRole("button", { name: RESULT.remove, exact: true }).click();
  await expect(panel(page).getByRole("status")).toHaveText(RESULT.removed("Sample School 21", "maybe"));
  await page.getByRole("button", { name: RESULT.undo }).click();
  await ownRows(page).getByRole("button").first().click();
  await panel(page).getByRole("button", { name: RESULT.edit }).click();
  await submit(page);
  await sendButton(page).click();
  await typeSender(page);
  await pressSend(page);
  await expect(sentNote(page)).toBeVisible();
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toEqual(bodies[0]);
  problems.length = 0;
});

test("sent by one person, then another, then the first again, with no answers, it is stored once for each", async ({
  page,
  problems,
}) => {
  const bodies = watchSends(page);
  await toSender(page);
  await page.route("**/api/v1/submissions", (route) => route.abort("connectionreset"), { times: 2 });
  await pressSend(page);
  await expect(notSent(page)).toBeVisible();
  await senderBox(page, "name").fill("Bela Example");
  await pressSend(page, SENDER.again);
  await expect.poll(() => bodies.length).toBe(2);
  await expect(notSent(page)).toBeVisible();
  await senderBox(page, "name").fill(ANNA.name);
  await pressSend(page, SENDER.again);
  await expect(sentNote(page)).toBeVisible();
  await expect(panel(page).locator("[data-region=maybe-sent]")).toHaveCount(0);
  expect(bodies[1].id).not.toBe(bodies[0].id);
  expect(bodies[2]).toEqual(bodies[0]);
  problems.length = 0;
});

test("with sign-in on, a Send carries the reader's token, and an ended session says to sign in again", async ({
  page,
  problems,
}) => {
  // As on a server with sign-in required, whose proxy clears the cookie before the page's script reads it. The refusal
  // of a signed-out Send by that proxy itself is in auth-gate.spec.ts.
  await page.addInitScript(() => {
    document.cookie = "rise-sign-in=; path=/; max-age=0";
  });
  let ended = false;
  await page.route("**/auth/user", (route) => route.fulfill({ json: { required: true, email: null } }));
  await page.route("**/auth/token", (route) =>
    ended
      ? route.fulfill({ status: 401, json: {} })
      : route.fulfill({
          json: { required: true, accessToken: "invented-token", expiresAt: Date.now() / 1000 + 5 },
        })
  );
  await toSender(page);
  ended = true;
  await pressSend(page);
  await expect(notSent(page)).toContainText(SENDER.why({ why: "session" }));
  ended = false;
  const asked = page.waitForRequest((request) => request.method() === "POST");
  await pressSend(page, SENDER.again);
  expect((await asked).headers()["authorization"]).toBe("Bearer invented-token");
  await expect(sentNote(page)).toBeVisible();
  problems.length = 0;
});

test("a detail the API refuses is named, and a school that has joined the list has nothing to send", async ({
  page,
  problems,
}) => {
  await toSender(page);
  await answerWith(page, "invalid");
  await pressSend(page);
  await expect(notSent(page)).toContainText("The site did not accept this: Teachers.");
  await answerWith(page, "in_list");
  await pressSend(page, SENDER.again);
  await expect(notSent(page)).toContainText(SENDER.why({ why: "listed" }));
  await expect(page.getByRole("button", { name: SENDER.byEmail })).toHaveCount(0);
  problems.length = 0;
});

test("a school changed after it was sent says so, and sends as a new one; removing it says what stays", async ({
  page,
}) => {
  const bodies = watchSends(page);
  await toSender(page);
  await pressSend(page);
  await expect(sentNote(page)).toBeVisible();
  await panel(page).getByRole("button", { name: RESULT.edit }).click();
  await box(page, "teachers").fill("14");
  await submit(page);
  await expect(sentNote(page)).toHaveText(RESULT.changed("8 December 2026"));
  await page.getByRole("button", { name: RESULT.sendChanges }).click();
  await pressSend(page);
  await expect(sentNote(page)).toHaveText(RESULT.sentOn("8 December 2026"));
  expect(bodies).toHaveLength(2);
  expect(bodies[1].id).not.toBe(bodies[0].id);
  expect(bodies[1].details).toMatchObject({ teachers: 14 });

  await panel(page).getByRole("button", { name: RESULT.remove, exact: true }).click();
  await expect(panel(page).getByRole("status")).toHaveText(RESULT.removed("Sample School 21", "yes"));
  await expect(panel(page).getByRole("status")).toContainText(RECORD_CHECK_TO);
  expect(bodies).toHaveLength(2);
});

test("details too long for an email link are copied whole and pasted into a short email", async ({
  page,
  context,
  problems,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: APP_ORIGIN });
  const opened = await catchMail(page);
  await toSender(page);
  await answerWith(page, "off");
  const long = "\u00e9".repeat(120);
  await senderBox(page, "organisation").fill(long);
  await senderBox(page, "name").fill(long.slice(0, 100));
  await pressSend(page);
  await expect(notSent(page)).toBeVisible();
  await page.getByRole("button", { name: SENDER.byEmail }).click();
  await expect(page.getByText(SENDER.copyFirst)).toBeVisible();
  expect(opened).toEqual([]);
  await page.getByRole("button", { name: SENDER.copy }).click();
  await expect(page.getByText(SENDER.copied, { exact: true })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(`Sender's organisation: ${long}`);
  expect(copied).toContain("Teachers: 12 (record: blank)");
  await page.getByRole("button", { name: SENDER.openEmail }).click();
  await expect.poll(() => opened.length).toBe(1);
  expect(opened[0].length).toBeLessThan(2000);
  expect(mailOf(opened[0]).lines).toEqual([YOUR_SCHOOLS.mail.paste]);
  problems.length = 0;
});

test("who is sending stays in this tab, is there for the next school, and goes with Remove all", async ({
  page,
}) => {
  await openStart(page);
  await complete21(page);
  await sendButton(page).click();
  await typeSender(page);
  const holds = () =>
    page.evaluate(() => {
      const all = (s: Storage) =>
        Object.keys(s).filter((key) => /anna|Example Education/i.test(s.getItem(key)!));
      return { session: all(sessionStorage), local: all(localStorage), address: location.href };
    });
  expect(await holds()).toMatchObject({ session: ["rise-your-schools-sender-v1"], local: [] });
  expect((await holds()).address).not.toMatch(/anna/i);
  await page.reload();
  await expect(senderBox(page, "name")).toHaveValue(ANNA.name);

  // Another school, added from outside the study, does not ask again.
  await page.locator("[data-region=fill-back]").click();
  await toStart(page);
  await page.getByRole("button", { name: START.add }).click();
  await box(page, "name").fill("Example Hill");
  await box(page, "province").selectOption("North Province");
  await box(page, "district").selectOption("North One");
  await fillDetails(page);
  await submit(page);
  await sendButton(page).click();
  for (const field of ["name", "email", "organisation"] as const)
    await expect(senderBox(page, field)).toHaveValue(ANNA[field]);

  await page.locator("[data-region=fill-back]").click();
  await toStart(page);
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: RESULT.download }).click();
  const rows = csvRows(readFileSync(await (await waiting).path(), "utf8"));
  expect(rows[3].slice(-3)).toEqual(Object.values(ANNA));
  await page.getByRole("button", { name: RESULT.removeAll }).click();
  await expect(ownRows(page)).toHaveCount(0);
  expect(await holds()).toMatchObject({ session: [], local: [] });
});

test("Back, Escape and the panel's own link each return from who is sending to the rank, on its button", async ({
  page,
}) => {
  await openStart(page);
  await complete21(page);
  for (const leave of [
    () => page.goBack(),
    () => page.keyboard.press("Escape"),
    () => page.locator("[data-region=fill-back]").click(),
  ]) {
    await sendButton(page).focus();
    await page.keyboard.press("Enter");
    await expect(senderStep(page).getByRole("heading", { name: SENDER.title })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(senderBox(page, "name")).toBeFocused();
    await expect.poll(() => new URL(page.url()).searchParams.get("fill")).toBe("send");
    await leave();
    await expect(senderStep(page)).toHaveCount(0);
    await expect(result(page, "Sample School 21")).toBeVisible();
    await expect(sendButton(page)).toBeFocused();
    await expect.poll(() => new URL(page.url()).searchParams.get("fill")).toBe("open");
  }
  // A link to the step, opened where the school has no rank, is the school's form.
  await page.goto(`/screening?school=${K22}&fill=send`);
  await expect(form(page).getByRole("heading", { name: "Sample School 22" })).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get("fill")).toBe("open");
});

/** Everything the study shows and gives away: the list, the key, the printout, the marks as drawn and the file. */
async function studyOnScreen(page: Page) {
  await openWorkspace(page);
  await expect(page.locator("[data-region=print]")).toHaveCount(2);
  await expect(opener(page)).toBeEnabled();
  // The map's first view is set once, now and then before the key under it has its height. Another layout and back
  // frames the schools again in the room there is, so two visits can be compared.
  const size = page.viewportSize()!;
  await page.setViewportSize({ ...size, width: 1100 });
  await settledMark(page, K21);
  await page.setViewportSize(size);
  await settledMark(page, K21);
  const keys = await page
    .locator("#screening-list [data-school-key]")
    .evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.schoolKey!));
  const marks: Record<string, unknown> = {};
  // To a thousandth of a pixel: framing the map again leaves rounding noise far below that.
  for (const key of keys) {
    const at = await markAt(page, key);
    marks[key] = at && [at.x.toFixed(3), at.y.toFixed(3)];
  }
  // The map's own pixels, so a mark added, moved, recoloured or ringed shows. The panel is closed, and nothing hovers.
  await page.mouse.move(5, 5);
  const picture = (await mapLocator(page).screenshot()).toString("base64");
  await page.getByRole("button", { name: "Download or print the list" }).click();
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: SHEET.downloadList }).click();
  const file = readFileSync(await (await waiting).path(), "utf8");
  await page.keyboard.press("Escape");
  return {
    rows: await page.locator("#screening-list [data-school-key]").allInnerTexts(),
    count: await listCount(page).textContent(),
    key: await page.locator("[data-slot=legend]").innerText(),
    print: await page.locator("[data-region=print]").evaluateAll((parts) => parts.map((p) => p.textContent)),
    marks,
    picture,
    file,
  };
}

test("the study's list, counts, key, marks, printout and file are the same once a reader has schools of their own", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const before = await studyOnScreen(page);
  expect(Object.values(before.marks).filter(Boolean).length).toBeGreaterThan(20);
  await opener(page).click();
  await complete21(page);
  await sendButton(page).click();
  await typeSender(page);
  await pressSend(page);
  await expect(sentNote(page)).toBeVisible();
  await toStart(page);
  await page.getByRole("button", { name: START.add }).click();
  await box(page, "name").fill("Example Hill");
  await box(page, "province").selectOption("North Province");
  await box(page, "district").selectOption("North One");
  await fillDetails(page);
  await submit(page);
  await expect(result(page, "Example Hill")).toBeVisible();
  // Beside the open panel the list and the printout are the same too.
  expect(await page.locator("#screening-list [data-school-key]").allInnerTexts()).toEqual(before.rows);
  expect(
    await page.locator("[data-region=print]").evaluateAll((parts) => parts.map((p) => p.textContent))
  ).toEqual(before.print);
  expect(await studyOnScreen(page)).toEqual(before);
  // The completed school's own card still says what the study says.
  await queuedRow(page, "Sample School 21").click();
  await expect(card(page).getByTestId("card-place")).toHaveText("Cannot be put in order yet");
});

test("sending a school changes nothing in the list, the ranks or the marks, for the sender or anyone else", async ({
  page,
  browser,
}) => {
  const screen = { width: 1440, height: 900 };
  await page.setViewportSize(screen);
  // Another reader, in a browser of their own that has been here before.
  const elsewhere = await browser.newContext({ viewport: screen });
  await elsewhere.addInitScript(() =>
    localStorage.setItem("rise-screening-guides-v1", JSON.stringify({ seen: true, done: [], last: null }))
  );
  const other = await elsewhere.newPage();
  const before = { sender: await studyOnScreen(page), other: await studyOnScreen(other) };
  expect(before.other.rows).toEqual(before.sender.rows);

  const bodies = watchSends(page);
  await opener(page).click();
  await complete21(page, "12");
  await sendButton(page).click();
  await typeSender(page);
  await pressSend(page);
  await expect(sentNote(page)).toHaveText(RESULT.sentOn("8 December 2026"));
  expect(bodies).toHaveLength(1);

  // Each opens the page again, so what they see is what the API gives after the school was stored.
  expect(await studyOnScreen(page)).toEqual(before.sender);
  expect(await studyOnScreen(other)).toEqual(before.other);
  await elsewhere.close();
});

test("a link carries none of what was typed", async ({ page, browser }) => {
  await openWorkspace(page, `?school=${K22}&fill=open`);
  await expect(form(page).getByRole("heading", { name: "Sample School 22" })).toBeVisible();
  await expect(page.getByText(FORM.check("Nowhere"))).toBeVisible();
  await box(page, "teachers").fill("41");
  const href = page.url();
  expect(new URL(href).searchParams.toString()).toBe(`view=queue&school=${K22}&fill=open`);
  const other = await (await browser.newContext()).newPage();
  await other.goto(href);
  await expect(box(other, "teachers")).toHaveValue("10");
  // A link to a school in order opens its card, with nothing to fill in.
  await other.goto(`/screening?school=${keyOf(MAIN_RULE, "Sample School 08")}&fill=open`);
  await expect(card(other)).toContainText("Sample School 08");
  await expect(panel(other)).toHaveCount(0);
  await expect.poll(() => new URL(other.url()).searchParams.has("fill")).toBe(false);
  await other.context().close();
});

test("a keyboard alone completes a school, and each close hands it back to what opened the panel", async ({
  page,
}) => {
  await openWorkspace(page);
  await opener(page).focus();
  await page.keyboard.press("Enter");
  await expect(start(page).getByRole("heading", { name: YOUR_SCHOOLS.title })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(opener(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(start(page).getByRole("heading", { name: YOUR_SCHOOLS.title })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(start(page).getByLabel(START.school, { exact: true })).toBeFocused();
  await page.keyboard.type("Sample School 21");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(form(page).getByRole("heading", { name: "Sample School 21" })).toBeFocused();
  for (const field of ["total_classrooms", "permanent_classrooms", "teachers"] as const) {
    await page.keyboard.press("Tab");
    await expect(box(page, field)).toBeFocused();
  }
  await page.keyboard.type("10");
  await page.keyboard.press("Enter");
  await expect(result(page, "Sample School 21").getByRole("heading").first()).toBeFocused();
  // Escape goes back to the school's card, opened here for the first time: on the button that opens the panel again, or
  // on the school's name when that button's script is still on its way.
  await page.keyboard.press("Escape");
  await expect(card(page).locator("h2:focus, [data-region=fill-record]:focus")).toHaveCount(1);

  // The link in the head of the schools not in the list yet.
  await page.keyboard.press("Escape");
  const link = page.locator("[data-region=fill-queue]");
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(start(page)).toBeVisible();
  await page.getByTestId("close-fill").press("Enter");
  await expect(link).toBeFocused();
});

test("with storage blocked, the panel still gives a rank and says it is not kept", async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ["localStorage", "sessionStorage"])
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException("blocked", "SecurityError");
        },
      });
  });
  await page.goto("/screening");
  await opener(page).click();
  await expect(page.getByText(RESULT.notKept)).toBeVisible();
  await complete21(page);
  await expect(mainRank(page)).toContainText("17th of 18 schools");
  // Who is sending is remembered all the same, while the page is open.
  await sendButton(page).click();
  await typeSender(page);
  await page.locator("[data-region=fill-back]").click();
  await sendButton(page).click();
  await expect(senderBox(page, "email")).toHaveValue(ANNA.email);
});

test("forced colours keep every button's edge, and nothing in the panel is rounded", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await openStart(page);
  const edge = (button: Locator) => button.evaluate((el) => parseFloat(getComputedStyle(el).borderTopWidth));
  for (const button of [opener(page), page.getByRole("button", { name: START.open })])
    expect(await edge(button)).toBeGreaterThan(0);
  await complete21(page);
  expect(await edge(sendButton(page))).toBeGreaterThan(0);
  const round = await panel(page).evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>("*")]
      .filter((el) => el.tagName !== "INPUT" && parseFloat(getComputedStyle(el).borderTopLeftRadius) > 0)
      .map((el) => el.className)
  );
  expect(round).toEqual([]);
});

test("a guide, another rule and compare mode work from an open panel", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStart(page);
  await complete21(page);
  // Another rule: the panel stays, and its figure is still the main method's.
  await page.evaluate(() => window.__screeningWorkspace!.setState({ rule: "additive_u" }));
  await expect(mapLocator(page)).toHaveAttribute("data-stale", "false");
  await expect(mainRank(page)).toContainText("17th of 18 schools");
  await page.evaluate(() => window.__screeningWorkspace!.setState({ mode: "compare" }));
  await expect(mainRank(page)).toContainText("17th of 18 schools");
  // A guide's step names its own screen, so it closes the panel.
  await openStart(page);
  await page.locator("[data-region=guides-toggle]").click();
  await page.getByTestId("guide-rail").locator("button[data-guide]").first().click();
  await expect(panel(page)).toHaveCount(0);
});

test("a view saved with the panel open opens, from the rail, on the school's card with nothing typed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWorkspace(page, `?school=${K21}&fill=open`);
  await box(page, "teachers").fill("41");
  await page.locator("[data-region=guides-toggle]").click();
  const views = page.locator("[data-region=saved-views]");
  await views.getByRole("button", { name: SHEET.saveView }).click();
  await views.getByRole("textbox").fill("Board meeting");
  await page.keyboard.press("Enter");
  const mine = views.locator("button[data-view]").filter({ hasText: "Board meeting" });
  await expect(mine).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("rise-screening-saved-views-v1"))).not.toMatch(
    /fill|41/
  );
  await mine.click();
  await expect(page.getByTestId("view-counter")).toBeVisible();
  await expect(card(page)).toContainText("Sample School 21");
  await expect(panel(page)).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).searchParams.has("fill")).toBe(false);
});

/**
 * Holds back every script the first load does not name, as a slow connection does (`slow`), or loses the panel's and the
 * card's, as one that drops does (`dropped`), until `arrive` lets them through.
 */
async function holdLaterScripts(page: Page, how: "slow" | "dropped") {
  const html = await (await page.request.get("/screening")).text();
  let holding = true;
  const waiting: (() => void)[] = [];
  await page.route("**/_next/static/chunks/*.js", async (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop()!;
    if (!holding || html.includes(name)) return route.continue();
    if (how === "dropped") {
      // The row with the panel's button, the panel, the card's actions, and the printout if it ever loads later. Not the
      // map's: without its script the whole screen says it did not load, as it did before there was a panel.
      const script = await route.fetch();
      return /guides-toggle|draft-offer|record-wrong|"data-region":"print"/.test(await script.text())
        ? route.abort()
        : route.fulfill({ response: script });
    }
    await new Promise<void>((resolve) => waiting.push(resolve));
    return route.continue();
  });
  return async () => {
    holding = false;
    waiting.forEach((go) => go());
    // A connection that dropped comes back.
    await page.context().setOffline(true);
    await page.context().setOffline(false);
  };
}

for (const how of ["slow", "dropped"] as const) {
  test(`with later scripts ${how}, the whole list prints`, async ({ page, problems }) => {
    const arrive = await holdLaterScripts(page, how);
    await page.goto("/screening", { waitUntil: "commit" });
    await expect(page.locator(`${INCOMPLETE} button`)).toHaveCount(3);
    const prints = async () => {
      await page.emulateMedia({ media: "print" });
      await expect(page.locator("[data-region=print][data-kind=list] tbody tr:visible")).toHaveCount(22);
      await expect(page.locator("[data-region=print][data-kind=queue] tbody tr:visible")).toHaveCount(3);
      await page.emulateMedia({ media: "screen" });
    };
    await prints();
    await arrive();
    await expect(opener(page)).toBeVisible();
    await prints();
    problems.length = 0;
  });

  test(`with later scripts ${how}, a link to the panel shows its frame and a way out, then the form`, async ({
    page,
    problems,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const arrive = await holdLaterScripts(page, how);
    await page.goto(`/screening?school=${K21}&fill=open`, { waitUntil: "commit" });
    if (how === "slow") await expect(panel(page).getByRole("status")).toHaveText(LAYOUT.loading);
    else await expect(panel(page).getByRole("button", { name: LAYOUT.retry })).toBeVisible();
    await page.getByTestId("close-fill").click();
    await expect(card(page)).toContainText("Sample School 21");
    await page.goto(`/screening?school=${K21}&fill=open`, { waitUntil: "commit" });
    await expect(panel(page)).toBeVisible();
    await arrive();
    await expect(form(page).getByRole("heading", { name: "Sample School 21" })).toBeVisible();
    problems.length = 0;
  });

  test(`with the card's actions ${how}, the button to fill in the details comes with the connection`, async ({
    page,
    problems,
  }) => {
    const arrive = await holdLaterScripts(page, how);
    await page.goto(`/screening?school=${K21}`, { waitUntil: "commit" });
    await expect(card(page)).toContainText("Cannot be put in order yet");
    await arrive();
    await card(page).locator("[data-region=fill-record]").click();
    await expect(form(page)).toBeVisible();
    problems.length = 0;
  });
}

test("the button that did not load comes by itself, though the browser never went offline", async ({
  page,
  problems,
}) => {
  let lost = 0;
  await page.route("**/_next/static/chunks/*.js", async (route) => {
    const script = await route.fetch();
    if (lost > 1 || !(await script.text()).includes("guides-toggle"))
      return route.fulfill({ response: script });
    lost += 1;
    return route.abort();
  });
  await page.goto("/screening");
  await expect.poll(() => lost).toBe(1);
  await expect(opener(page)).toHaveCount(0);
  await expect(opener(page)).toBeVisible({ timeout: 15_000 });
  expect(lost).toBe(2);
  problems.length = 0;
});

test("closing what was opened over a link's card leaves one Back to the page before", async ({ page }) => {
  for (const [school, open, close] of [
    [
      keyOf(MAIN_RULE, "Sample School 08"),
      () => page.getByRole("button", { name: "Download or print the list" }).click(),
      () => page.keyboard.press("Escape"),
    ],
    [
      K21,
      () => card(page).locator("[data-region=fill-record]").click(),
      () => page.getByTestId("close-fill").click(),
    ],
  ] as const) {
    await page.goto("/about");
    await openWorkspace(page, `?school=${school}`);
    await open();
    await expect(page.locator("[data-region=export-sheet]").or(form(page))).toBeVisible();
    await close();
    await expect.poll(() => search(page)).not.toMatch(/panel=export|fill=open/);
    await expect(card(page)).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/about$/);
  }
});

test("a school one tab removes while another is changing it keeps what was typed, and can be saved", async ({
  page,
  context,
}) => {
  await openStart(page);
  await page.getByRole("button", { name: START.add }).click();
  await box(page, "name").fill("Example Hill");
  await box(page, "province").selectOption("North Province");
  await box(page, "district").selectOption("North One");
  await fillDetails(page);
  await submit(page);
  await panel(page).getByRole("button", { name: RESULT.edit }).click();
  await box(page, "teachers").fill("37");

  const other = await context.newPage();
  await other.goto("/screening?fill=open");
  await ownRows(other).getByRole("button").first().click();
  await panel(other).getByRole("button", { name: RESULT.remove, exact: true }).click();
  await expect(ownRows(other)).toHaveCount(0);

  await expect(box(page, "teachers")).toHaveValue("37");
  await toStart(page);
  await panel(page)
    .getByRole("button", { name: RESULT.forSchool(KEPT.go, "Example Hill") })
    .click();
  await panel(page).getByRole("button", { name: KEPT.go }).click();
  await expect(box(page, "teachers")).toHaveValue("37");
  await submit(page);
  await expect(result(page, "Example Hill")).toContainText("5 houses for 37 teachers");
  // With nothing typed, a school another tab removes leaves the reader at the panel's first view.
  await other.reload();
  await ownRows(other).getByRole("button").first().click();
  await panel(other).getByRole("button", { name: RESULT.remove, exact: true }).click();
  await expect(start(page)).toBeVisible();
  await expect(ownRows(page)).toHaveCount(0);
});
