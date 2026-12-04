/**
 * The school card, the key, the tooltip, Copy link and the full-panel states, on the default and the worst-case
 * fixture datasets. Failure modes and the test for each:
 *  1. The card states a second place, or reasons out of order, or the need parts outside the need box
 *                                                                       -> "a complete school's card..."
 *  1b. A part of school need says nothing of how its record compares with the list, drops its bar, or keeps its bare
 *     value while the method details lose it, or a part that is not a reason compares without giving its own record
 *                                                                       -> "each part of school need...", and the
 *                                                                          range school's card
 *  2. A range school reads as one rank, or a missing figure reads as 0 or splits its label (R9, R10)
 *                                                                       -> "a range school's card..."
 *  3. An incomplete record's card has no reasons, or prints "null"      -> "an incomplete record's card..."
 *  4. The paper's persistence flag shows under another rule, or for a school without it, or a flag only just over
 *     the line does not say so                                          -> "the persistence flag..."
 *  5. The card's arrows leave the list's order, stop at the end of the schools in order instead of going on to the
 *     records to verify below them, or the card states a count beside its rank that contradicts it
 *     ("14 of 22" beside "10th to 17th")                                -> "the card steps..."
 *  5b. The numbers jump as the card is read (1, 3, then 2), or the words that group the reasons stop being true
 *                                                                       -> "the card numbers its reasons in reading order..."
 *  5c. The part of a card that scrolls cannot be reached or named from the keyboard, or the key's body is a stop
 *     for the keyboard when it does not scroll                          -> "the card's body..."
 *  6. A record that fails to load leaves the card blank or broken      -> "a card whose record..."
 *  7. Copy link copies another address, or fails silently             -> "Copy link..."
 *  8. The key's bands are hard-coded, or a one-school list breaks it (R12) -> "the key..."
 *  9. A long unbroken name spills out of the tooltip or the card (R1, R5) -> "an unbroken name..."
 * 10. Twins read the same, names in sentences are not set apart, ties are unmarked or noted twice (R15, R16, R18)
 *                                                                       -> "twins...", "ties..."
 * 10b. The card's tie note breaks onto a line of its own at the other school's name -> "the card's tie note..."
 * 11. No data, or a failed load, shows an error, or leaves actions working (R14) -> "no schools...", "a failed load..."
 */
import type { Page } from "@playwright/test";

import {
  INCOMPLETE,
  MAIN_RULE,
  ORDERED,
  RULE,
  expect,
  keyOf,
  mainRule,
  openRules,
  openWorkspace,
  orderedRow,
  queuedRow,
  settledMark,
  listCount,
  test,
  useMockDataset,
  waitForMap,
} from "./screening-helpers";

test.use({ viewport: { width: 1600, height: 1000 } });
test.describe.configure({ timeout: 60_000 });

const card = (page: Page) => page.locator("[data-slot=school-card]");
const place = (page: Page) => page.getByTestId("card-place");
const LOAD_FAILED = "Some of the information did not load, so there is nothing to show until you try again.";
const PERSISTENT =
  "Often in the top 20 when the shares of its inputs change. The circulated paper reran this rule, which uses urgency, many times with those shares changed at random, a little, moderately or a lot. At each size of change, this school stayed in the top 20 in at least 8 of every 10 runs. It is not a result for the rule without urgency, which has its own test.";
const PERSISTENT_REVISED =
  "Often in the top 20 when the shares of its inputs change. The paper reran this rule many times with those shares changed at random, a little, moderately or a lot. At each size of change, this school stayed in the top 20 in at least 8 of every 10 runs.";
const near = (ceiling: string) =>
  `It only just cleared 8 in 10: at one size of change it stayed in the top 20 in no more than ${ceiling}% of runs, so another set of random runs could take it under 8 in 10.`;
const NEAR_LINE = near("80.6");

test("a complete school's card states one rank, its reasons with the school need parts first, and its numbers", async ({
  page,
}) => {
  await openWorkspace(page);
  await orderedRow(page, "Sample School 08").click();

  await expect(place(page)).toHaveText("1st");
  await expect(card(page).locator("[data-region=inspector-place] b")).toHaveText(
    "Rank in the list under the main method"
  );
  await expect(page.getByTestId("card-context")).toHaveText(
    "Among the 17 schools with a record for every input the rule uses."
  );
  // One place only: no other ordinal anywhere in the card.
  const text = await card(page).innerText();
  expect(text.replace(/1st\n/, "").match(/\b\d+(st|nd|rd|th)\b/g)).toBeNull();

  const why = card(page).locator("[data-region=inspector-why]");
  await expect(why.locator("p").first()).toHaveText(
    "Three things add most to its score under the main method. All three are parts of its school need, the measure built from five parts of its own record."
  );
  // The named parts come first, numbered in reading order; the other parts follow, quieter and unnumbered.
  const parts = why.locator("[data-region=need-box] li");
  await expect(parts).toHaveCount(5);
  await expect(parts.nth(0)).toContainText("1Classrooms not of permanent materials");
  await expect(parts.nth(1)).toContainText("2Remoteness");
  await expect(parts.nth(2)).toContainText("3Teacher housing shortfall");
  await expect(parts.nth(3)).toHaveText(
    "Missing facility typesIt has no workshop, practical-skills room, home-economics room or computer laboratory. 5 in 10 schools in the list record more facility types."
  );
  await expect(parts.nth(4)).toHaveText(
    "Power and waterIts power comes from a generator and its water from a tank. Fewer than 1 in 10 schools in the list record power and water sources that add less to school need; 9 in 10 score the same."
  );
  await expect(why.locator("[data-region=inspector-record]")).toHaveText(
    "All of the inputs this rule uses are recorded."
  );

  const numbers = card(page).locator("[data-region=inspector-breakdown]");
  await expect(numbers).toContainText("Score0.708");
  // School need's own value and its share of the score never share a label: "School need" names the value in the
  // need box, and the table names the share for what it is.
  await expect(card(page).getByText("School need", { exact: true })).toHaveCount(1);
  await expect(numbers.locator("[class*=numHead]")).toContainText("Added by school need");
  await expect(numbers.locator("[class*=numLabel]").filter({ hasText: /^School need$/ })).toHaveCount(0);
  await expect(numbers.locator("[data-region=score-note]")).toHaveText(
    "Each input runs from 0 to 1; higher means more reason to look."
  );
});

test("each part of school need keeps its bar and says how its record compares with the list; method details keep the value", async ({
  page,
}) => {
  await openWorkspace(page);
  await orderedRow(page, "Sample School 08").click();
  const parts = card(page).locator("[data-region=need-box] li");
  await expect(parts).toHaveCount(5);
  // Worked out by hand from the saved list of the main rule: 22 schools, so each line counts the 21 others and says a
  // share of all 22, rounded down, with the schools level with this one when they are 2 in 10 or more.
  const lines = [
    // 19 others record a larger share, 2 the same as its none of 8.
    "8 in 10 schools in the list record a larger share of permanent classrooms.",
    // 19 are less remote, 2 are very remote like it.
    "8 in 10 schools in the list are recorded as less remote.",
    // 12 record more houses per teacher than its 2 for 10 teachers, 7 fewer, 2 the same.
    "5 in 10 schools in the list record more teacher houses per teacher.",
    // 12 record more than its two facility types, 5 fewer, 4 the same.
    "5 in 10 schools in the list record more facility types.",
    // 1 scores less, 20 score the same.
    "Fewer than 1 in 10 schools in the list record power and water sources that add less to school need; 9 in 10 score the same.",
  ];
  // The first three parts are the card's reasons, whose sentences give the school's own record; the other two say it
  // on a line of their own, above the comparison, so every line has a figure to start from.
  const own = [
    null,
    null,
    null,
    "It has no workshop, practical-skills room, home-economics room or computer laboratory.",
    "Its power comes from a generator and its water from a tank.",
  ];
  for (const [i, text] of lines.entries()) {
    const part = parts.nth(i);
    const standing = part.locator("[data-region=need-standing]");
    await expect(standing).toHaveText(own[i] === null ? text : `${own[i]} ${text}`);
    if (own[i] === null) await expect(standing.locator("[data-region=need-own]")).toHaveCount(0);
    else await expect(standing.locator("[data-region=need-own]")).toHaveText(`${own[i]} `);
    // The line is the part's last, under the reason when the part is one, and the bar stays beside the name.
    await expect(part.locator(":scope > :last-child")).toHaveText(
      own[i] === null ? text : `${own[i]} ${text}`
    );
    await expect(part.locator("[class*=bar]")).toHaveCount(1);
  }
  // The part's value is no longer on the plain card.
  for (const text of await parts.allInnerTexts()) expect(text).not.toMatch(/\d\.\d{3}/);

  // The method details still give each part's value.
  await page.getByRole("switch", { name: "Show method details" }).click();
  const rows = card(page).locator("[data-region=inspector-breakdown] [data-row=part]");
  await expect(rows.filter({ hasText: "Missing facility types" })).toContainText("0.667");
  await expect(rows.filter({ hasText: "Power and water" })).toContainText("0.600");
  await expect(card(page).locator("[data-region=need-standing]")).toHaveCount(0);
});

test("a range school's card shows its range, names the missing figure, and labels it on one line", async ({
  page,
}) => {
  await openWorkspace(page);
  await orderedRow(page, "Sample School 17").click();
  await expect(place(page)).toHaveText("10th to 17th");
  await expect(page.getByTestId("card-context")).toContainText(
    "Its air-quality figure, an air-pollution index for its location, is missing"
  );
  await expect(page.getByTestId("card-context")).toContainText("It is in the top 20 either way.");

  const air = card(page).locator("[data-missing]", { hasText: "Air quality" });
  await expect(air).toContainText("No figure");
  await expect(air).toContainText("so it is not counted as 0");
  // The label is one line, under the hatched bar, never split in two.
  const label = air.getByText("No figure", { exact: true });
  const box = (await label.boundingBox())!;
  expect(box.height).toBeLessThanOrEqual(18);
  await expect(card(page).locator("[data-region=inspector-record]")).toHaveCount(0);
  // A school with a range is in the list, so its parts are compared with the list like any other's.
  await expect(card(page).locator("[data-region=need-standing]")).toHaveCount(5);
  await expect(
    card(page).locator("[data-region=need-box] li", { hasText: "Missing facility types" })
  ).toContainText("4 in 10 schools in the list record fewer facility types; 4 in 10 record the same.");
});

test("an incomplete record's card says what is missing and what the record says, part by part", async ({
  page,
}) => {
  await openWorkspace(page, "?view=queue");
  await queuedRow(page, "Sample School 21").click();
  await expect(place(page)).toHaveText("Cannot be put in order yet");
  const missing = card(page).locator("[data-region=inspector-why]");
  await expect(missing.locator("[data-region=queue-missing]")).toHaveText("Teacher count blank");
  await expect(missing.locator("p")).toHaveText("The number of teachers is blank in the record.");
  const record = card(page).locator("[data-region=inspector-record] li");
  await expect(record).toHaveCount(6);
  await expect(record.nth(0)).toHaveText(
    "School needCannot be worked outSchool need cannot be worked out, because the number of teachers is blank in the record."
  );
  await expect(card(page)).not.toContainText("null");
});

test("each rule's persistence flag shows under its own rule only, in its own words, and only for the schools that have it", async ({
  page,
}) => {
  // The screen opens on the main rule, so the revised paper's own test speaks first, in its own words: School 02 is
  // flagged there but not near the line; School 06 is near it, by the margin of its two standard errors.
  await openWorkspace(page);
  await orderedRow(page, "Sample School 01").click();
  const flag = card(page).locator("[data-region=persistent-flag]");
  await expect(flag).toHaveText(PERSISTENT_REVISED);
  await orderedRow(page, "Sample School 02").click();
  await expect(flag).toHaveText(PERSISTENT_REVISED);
  await orderedRow(page, "Sample School 06").click();
  await expect(flag).toHaveText(`${PERSISTENT_REVISED} ${near("81.2")}`);
  await orderedRow(page, "Sample School 04").click();
  await expect(flag).toHaveCount(0);

  // Under the rule with urgency the circulated experiment speaks, in its own words. A school flagged only just over
  // its one-standard-error band says that another run could take the flag away, and by how much.
  await openRules(page);
  await mainRule(page, RULE.urgency).click();
  await expect(card(page).locator("[data-region=inspector-place] b")).toHaveText(
    "Rank in the list under the earlier method with its urgency rating"
  );
  await orderedRow(page, "Sample School 02").click();
  await expect(card(page).locator("[data-region=inspector-why]")).toBeVisible();
  await expect(flag).toHaveText(`${PERSISTENT} ${NEAR_LINE}`);
  await orderedRow(page, "Sample School 01").click();
  await expect(flag).toHaveText(PERSISTENT);

  await mainRule(page, RULE.main).click();
  await orderedRow(page, "Sample School 01").click();
  await expect(flag).toHaveText(PERSISTENT_REVISED);
  await orderedRow(page, "Sample School 08").click();
  await expect(card(page).locator("[data-region=inspector-why]")).toBeVisible();
  await expect(flag).toHaveCount(0);
});

test("the card steps through the list on screen, and states no count that could contradict its rank", async ({
  page,
}) => {
  await openWorkspace(page);
  // A range school ranks 10th to 17th but sits lower in the list on screen, so a count beside it would disagree.
  await orderedRow(page, "Sample School 17").click();
  await expect(place(page)).toHaveText("10th to 17th");
  await expect(card(page).locator("[class*=cardBar]")).not.toContainText(/\d+ of \d+/);
  await orderedRow(page, "Sample School 08").click();
  await expect(card(page).getByRole("button", { name: "Previous school" })).toBeDisabled();
  await card(page).getByRole("button", { name: "Next school" }).click();
  await expect(orderedRow(page, "Sample School 15")).toHaveAttribute("aria-pressed", "true");
  await expect(card(page).locator("[class*=cardBar]")).not.toContainText(/\d+ of \d+/);

  // The list goes on past the last school in order to the records to verify, and the arrows go with it.
  await orderedRow(page, "Sample School 25").click();
  await card(page).getByRole("button", { name: "Next school" }).click();
  await expect(queuedRow(page, "Sample School 21")).toHaveAttribute("aria-pressed", "true");
  await expect(place(page)).toHaveText("Cannot be put in order yet");
  await card(page).getByRole("button", { name: "Previous school" }).click();
  await expect(orderedRow(page, "Sample School 25")).toHaveAttribute("aria-pressed", "true");
  await queuedRow(page, "Sample School 24").click();
  await expect(card(page).getByRole("button", { name: "Next school" })).toBeDisabled();
});

/** Each numbered reason as "number term", by the glossary term of its input, in the card's reading order. */
const reasonNumbers = (page: Page) =>
  card(page)
    .locator("[data-region=inspector-why]")
    .evaluate((why) =>
      [...why.querySelectorAll("[data-term]")].flatMap((label) => {
        // The number is a sibling of the label, or of the block that holds it.
        for (let at: Element | null = label; at && at !== why; at = at.parentElement) {
          const n = [...(at.parentElement?.children ?? [])].find((el) => /reasonN/.test(el.className));
          if (n) return n.textContent ? [`${n.textContent} ${label.getAttribute("data-term")}`] : [];
        }
        return [];
      })
    );

test("the card numbers its reasons in reading order, and its grouping words stay true", async ({ page }) => {
  await openWorkspace(page);
  // District context adds most, then two parts of school need: the group that holds the largest reason comes first.
  await orderedRow(page, "Sample School 04").click();
  const why = card(page).locator("[data-region=inspector-why]");
  await expect(why.locator("[data-region=need-box]")).toBeVisible();
  expect(await reasonNumbers(page)).toEqual(["1 area_context", "2 need_housing", "3 need_classrooms"]);
  await expect(why.locator("p").first()).toHaveText(
    "Three things add most to its score under the main method. One is not part of its school need."
  );
  await expect(why).toContainText(
    "The other two are parts of its school need, the measure built from five parts of its own record."
  );

  // A reason outside school need sits between two parts of it in size: both parts stay in the school need box, and
  // the numbers still run 1, 2, 3 down the card.
  await orderedRow(page, "Sample School 07").click();
  await expect(why.locator("[data-region=need-box]")).toBeVisible();
  expect(await reasonNumbers(page)).toEqual(["1 need_housing", "2 need_locality", "3 area_context"]);
  await expect(why).toContainText("The other is not part of its school need.");
});

test("the card's body is a named stop for the keyboard while it scrolls, and the key's body only while it scrolls", async ({
  page,
}) => {
  await openWorkspace(page);
  await orderedRow(page, "Sample School 08").click();
  await expect(card(page).locator("[data-region=inspector-breakdown]")).toBeVisible();
  const body = card(page).locator("[class*=cardScroll]");
  expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  // After the bar's last button comes the body, named by the school, and the keyboard scrolls it.
  await page.getByTestId("close-card").focus();
  await page.keyboard.press("Tab");
  await expect(body).toBeFocused();
  await expect(body).toHaveAccessibleName("Sample School 08");
  await page.keyboard.press("End");
  await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

  // The open key fits beside the map on a wide screen, so it is no stop at all.
  await page.getByTestId("close-card").click();
  await page.locator("[data-slot=legend]").getByRole("button", { name: "What the map shows" }).click();
  const key = page.locator("[data-slot=legend] [class*=legendBody]");
  await expect(key).toBeVisible();
  expect(await key.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(false);
  await expect(key).not.toHaveAttribute("tabindex", /.*/);
});

test("a card whose record does not load keeps the school's place and offers Retry", async ({
  page,
  context,
  problems,
}) => {
  await useMockDataset(context, "default", { schools: 503 });
  await openWorkspace(page);
  await orderedRow(page, "Sample School 15").click();
  await expect(place(page)).toHaveText("2nd");
  const failed = card(page).getByRole("alert");
  await expect(failed).toContainText(LOAD_FAILED);
  await expect(failed.getByRole("button", { name: "Retry" })).toBeVisible();
  expect(problems.every((p) => /503|status of 503/.test(p))).toBe(true);
  problems.length = 0;
});

test("Copy link copies the address of this screen and says so", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openWorkspace(page, "?rule=additive_u&school=4e65114f0b8790b6b906088a6d549020");
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Link to this screen copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
});

test("the key starts as one line, opens to name the rule, cuts its rank bands from the data and says what each mark means", async ({
  page,
  context,
}) => {
  await openWorkspace(page);
  const key = page.locator("[data-slot=legend]");
  const bands = key.locator("ol li span");
  const more = key.getByRole("button", { name: "What the map shows" });
  // Compact: the colour strip in words, not ranks (it ends at the last school with one rank, before the list's
  // count), read out with its first and last rank, and the marks in a few words.
  await expect(key.locator("[class*=miniRamp]")).toHaveText("Darker: earlier in the list");
  await expect(
    key.getByRole("img", {
      name: "Darker is earlier in the list: 1st to 17th, among the 17 schools with one rank",
    })
  ).toBeVisible();
  await expect(key.locator("[data-region=legend-point]")).toHaveText("One rank");
  await expect(key.locator("[data-region=legend-range]")).toHaveText("A range of ranks");
  await expect(key.locator("[data-region=legend-queue]")).toHaveText("Not in the list yet");
  await expect(bands).toHaveCount(0);
  await expect(page.getByTestId("legend-rule")).toHaveCount(0);
  await expect(more).toHaveAttribute("aria-expanded", "false");

  // What the map shows opens the full key, and closes it again.
  await more.click();
  // A disclosure: one name, its state in aria-expanded.
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("legend-rule")).toHaveText("Rank in the list under the main method");
  await expect(bands).toHaveText(["1st to 10th", "11th to 17th"]);
  await expect(key.locator("[data-region=legend-range] small")).toHaveText(
    "Its air-quality, nearby emissions or land-cover figure is missing. The school is listed where it would sit if that figure added nothing, and the range covers where it could sit."
  );
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(bands).toHaveCount(0);

  // One school: one band, "1st", and one dot.
  await useMockDataset(context, "one");
  await page.goto("/screening");
  await waitForMap(page);
  await expect(key.getByRole("img", { name: /^Darker is earlier in the list: 1st to 1st/ })).toBeVisible();
  await more.click();
  await expect(bands).toHaveText(["1st"]);
  await expect(page.locator("[data-rank-label]")).toHaveCount(1);
});

test("an unbroken name stays inside the tooltip and the card", async ({ page, context }) => {
  await useMockDataset(context, "worst-names");
  await page.goto("/screening");
  await waitForMap(page);
  const token = "UnbrokenUnbrokenUnbrokenUnbrokenUnbrokenUnbrokenUnbrokenUnb";
  const row = page.locator(`${ORDERED} button`, { hasText: token });
  const key = (await row.getAttribute("data-school-key"))!;

  const point = await settledMark(page, key);
  await page.mouse.move(point.x, point.y);
  const tooltip = page.getByRole("status").filter({ hasText: token });
  const tip = await tooltip.evaluate((el) => ({
    width: el.getBoundingClientRect().width,
    over: el.scrollWidth - el.clientWidth,
  }));
  expect(tip.width).toBeLessThanOrEqual(280);
  expect(tip.over).toBeLessThanOrEqual(0);

  await row.click();
  const title = card(page).getByRole("heading", { level: 2 });
  await expect(title).toHaveText(token);
  expect(await title.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
});

test("twins are told apart in the list, and a name that looks blank is said in words", async ({
  page,
  context,
}) => {
  await useMockDataset(context, "worst-names");
  await page.goto("/screening");
  await waitForMap(page);
  const names = await page.locator(`${ORDERED} button span[class*=name]`).allTextContents();
  expect(names.filter((name) => name.startsWith("Spaced Name School"))).toEqual([
    "Spaced Name School (North Two)",
    "Spaced Name School (North One)",
  ]);
  expect(names).toContain("Unnamed school");
  // A blank district leaves no separator behind; the province never splits from its dot (R6).
  await expect(page.locator(`${ORDERED} button`, { hasText: "Worst Case Blank District" })).toContainText(
    "Worst Case Blank District · South Province"
  );
});

test("tied rows say who they are level with, with names set apart, and the tie rule is said once", async ({
  page,
  context,
}) => {
  await useMockDataset(context, "ties-and-ranges");
  await page.goto("/screening");
  await waitForMap(page);
  // Every tied row names the others; Tie Alpha is the second row.
  const tie = page.locator(`${ORDERED} button`).nth(1).locator("span[class*=tie]");
  await expect(tie).toHaveText("Level with Ranked 08, Tie Bravo and Tie Charlie");
  await expect(tie.locator("[data-name-kind=school]")).toHaveText(["Ranked 08", "Tie Bravo", "Tie Charlie"]);
  await expect(page.locator("[data-region=tie-rule]")).toHaveCount(1);
  await expect(page.locator("[data-region=tie-rule]")).toHaveText(
    "When two schools are exactly level, the one whose name comes first alphabetically goes first."
  );
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the card's tie note keeps the other school's name inside its sentence", async ({ page, context }) => {
    await useMockDataset(context, "drivers");
    await page.goto("/screening");
    await orderedRow(page, "Noise Solar").click();
    const context_ = page.getByTestId("card-context");
    await expect(context_).toContainText("Noise Generator");
    // Every span inside the line flows with its words; only the line itself starts on a new line.
    const blocks = await context_.evaluate((line) =>
      [...line.querySelectorAll("span")]
        .filter((span) => getComputedStyle(span).display !== "inline")
        .map((span) => span.textContent)
    );
    expect(blocks).toEqual([]);
  });
});

test("no schools at all shows one sentence and Check again, with every action off", async ({
  page,
  context,
  problems,
}) => {
  await useMockDataset(context, "empty");
  await page.goto("/screening");
  const state = page.locator("[data-empty]");
  await expect(state).toContainText("No school data has been loaded yet, so there is no list to show.");
  await expect(state.getByRole("button", { name: "Check again" })).toBeVisible();
  await expect(page.locator("[role=alert][data-failure]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy link" })).toBeDisabled();
  await expect(listCount(page)).toBeHidden();
  await expect(page.locator("[data-region=rule-change]")).toBeDisabled();
  await expect(page.locator(INCOMPLETE)).toHaveCount(0);
  // The API's own 404s for an empty store are expected.
  expect(problems.every((p) => p.includes("404"))).toBe(true);
  problems.length = 0;
});

test("a failed load shows one sentence and Retry, with every action off", async ({
  page,
  context,
  problems,
}) => {
  await useMockDataset(context, "default", { results: 503 });
  await page.goto("/screening");
  const failure = page.locator("[role=alert][data-failure]");
  await expect(failure).toContainText(LOAD_FAILED);
  await expect(page.getByRole("button", { name: "Copy link" })).toBeDisabled();
  await expect(listCount(page)).toBeHidden();
  expect(problems.length).toBeGreaterThan(0);
  problems.length = 0;
});

test("a mark's tooltip uses the list's name and the copy's place sentence", async ({ page }) => {
  await openWorkspace(page);
  const point = await settledMark(page, keyOf(MAIN_RULE, "Sample School 15"));
  await page.mouse.move(point.x, point.y);
  const tooltip = page.getByRole("status").filter({ hasText: "Sample School 15" });
  await expect(tooltip).toContainText("East One, East Province");
  await expect(tooltip).toContainText("2nd of the 17 schools with a record for every input the rule uses");
  await expect(tooltip).toContainText("Select to see why");
  // Hovering a mark marks its row too.
  await expect(orderedRow(page, "Sample School 15")).toHaveAttribute("data-hover", "true");
});
