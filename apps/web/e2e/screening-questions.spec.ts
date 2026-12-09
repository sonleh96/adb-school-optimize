/**
 * "Questions people ask", the first section of Help, on the fixture data. Failure modes and the test for each:
 *  1. The questions are missing from Help, or come after its choices                  -> "Help opens on ..."
 *  2. More than one answer shows, or none does, when Help opens                        -> "Help opens on ..."
 *  3. Opening a second answer leaves the first open, so Help grows into a long page   -> "one answer shows ..."
 *  4. An answer's way on goes nowhere (How this works, the records to verify), or an answer points to a page the
 *     site no longer has                                                              -> "each way on ..."
 *  5. On a phone the section pushes Help past the window or past its right edge        -> "on a phone ..."
 *  6. The keyboard cannot reach a question, or Help's own choices, past the section   -> "the keyboard ..."
 *  7. On a short window Help runs off the bottom, so its last choices cannot be reached -> "on a short window ..."
 *  8. With no records to verify, the way to them closes Help and shows nothing        -> "with no records ..."
 */
import type { Page } from "@playwright/test";

import { ASKED } from "@/lib/screening/copy/asked";

import {
  atPanelTop,
  expect,
  helpButton,
  openWorkspace,
  test,
  useMockDataset,
  waitForMap,
} from "./screening-helpers";

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ timeout: 60_000 });

const menu = (page: Page) => page.locator("#screening-help-menu");
const section = (page: Page) => menu(page).locator("[data-region=questions]");
const questions = (page: Page) => section(page).locator("[aria-expanded]");
const QUESTIONS = ASKED.questions.map((q) => q.question);
const go = (id: string) => ASKED.questions.find((q) => q.id === id)!.go!;

async function openHelp(page: Page) {
  await helpButton(page).click();
  await expect(menu(page)).toBeVisible();
}

test("Help opens on the questions, with only the first answer showing, above Help's own choices", async ({
  page,
}) => {
  await openWorkspace(page);
  await openHelp(page);
  await expect(section(page).getByRole("heading", { name: ASKED.heading })).toBeVisible();
  await expect(questions(page)).toHaveText(QUESTIONS);
  for (const [i, question] of (await questions(page).all()).entries())
    await expect(question).toHaveAttribute("aria-expanded", i === 0 ? "true" : "false");
  await expect(section(page)).toContainText(ASKED.questions[0].answer.join(" "));
  // The section comes first; Help's choices follow it.
  const first = await menu(page).locator(":scope > *").first().getAttribute("data-region");
  expect(first).toBe("questions");
  await expect(menu(page).locator(":scope > button").first()).toHaveText(/Guides/);

  // Closed and opened again, Help starts over on the first answer.
  await questions(page).nth(2).click();
  await page.keyboard.press("Escape");
  await openHelp(page);
  await expect(questions(page).first()).toHaveAttribute("aria-expanded", "true");
  await expect(questions(page).nth(2)).toHaveAttribute("aria-expanded", "false");
});

test("one answer shows at a time, and a question closes its own answer", async ({ page }) => {
  await openWorkspace(page);
  await openHelp(page);
  await questions(page).nth(1).click();
  await expect(questions(page).nth(1)).toHaveAttribute("aria-expanded", "true");
  await expect(questions(page).first()).toHaveAttribute("aria-expanded", "false");
  await expect(section(page)).toContainText(ASKED.questions[1].answer.join(" "));
  await expect(section(page)).not.toContainText(ASKED.questions[0].answer.join(" "));
  // Help stays open while the reader reads.
  await expect(menu(page)).toBeVisible();
  await questions(page).nth(1).click();
  await expect(section(page).locator("[aria-expanded=true]")).toHaveCount(0);
});

test("each way on goes where its answer says", async ({ page }) => {
  await openWorkspace(page);

  await openHelp(page);
  await questions(page).nth(1).click();
  await section(page)
    .getByRole("button", { name: go("money").label })
    .click();
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByRole("main", { name: "How this works" })).toBeVisible();
  await page.getByRole("button", { name: "Back to the map" }).click();

  await openHelp(page);
  await questions(page).nth(2).click();
  await section(page)
    .getByRole("button", { name: go("not-yet").label })
    .click();
  await expect(menu(page)).toHaveCount(0);
  await expect(page).toHaveURL(/[?&]view=queue/);
  await expect.poll(() => atPanelTop(page, "[data-region=queue-head]")).toBe(true);

  // "Why did a school move?" answers in words: the What changed page it once linked to is gone.
  await openHelp(page);
  await questions(page).nth(3).click();
  await expect(section(page)).toContainText(ASKED.questions[3].answer.join(" "));
  await expect(section(page).getByRole("link")).toHaveCount(0);
});

test("on a phone, Help with the questions fits the window, and every question and choice can be pressed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/screening");
  await waitForMap(page);
  await openHelp(page);
  const box = (await menu(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.y + box.height).toBeLessThanOrEqual(844);
  for (const choice of await menu(page).locator("button, a").all()) await expect(choice).toBeInViewport();
});

test("the keyboard reaches each question and Help's own choices after them", async ({ page }) => {
  await openWorkspace(page);
  await openHelp(page);
  await page.keyboard.press("Tab");
  await expect(questions(page).first()).toBeFocused();
  // Enter on the first question closes its open answer.
  await page.keyboard.press("Enter");
  await expect(questions(page).first()).toHaveAttribute("aria-expanded", "false");
  for (let i = 1; i < QUESTIONS.length; i += 1) {
    await page.keyboard.press("Tab");
    await expect(questions(page).nth(i)).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(menu(page).locator("[data-region=guides]")).toBeFocused();
});

test("on a short window, Help scrolls within the window and its last choice can still be pressed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/screening");
  await waitForMap(page);
  await openHelp(page);
  const box = (await menu(page).boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(390);
  const last = menu(page).locator(":scope > a").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
});

test("with no records to verify, the answer about them offers no way to them", async ({ page, context }) => {
  await useMockDataset(context, "one");
  await page.goto("/screening");
  await waitForMap(page);
  await openHelp(page);
  await questions(page).nth(2).click();
  await expect(section(page)).toContainText(ASKED.questions[2].answer.join(" "));
  await expect(section(page).getByRole("button", { name: go("not-yet").label })).toHaveCount(0);
});
