/**
 * The school card's two actions: "Print this school" and "Is this record wrong?". Failure modes and the test for each:
 *  1. Print this school prints the whole list, or the list as well as the school, or runs past one A4 page
 *                                                                       -> "a school in the list prints on one page..."
 *  2. The printed page leaves out who the school is, its group, its rank, why it sits there, what its record leaves
 *     open, the caveat, the day, the data version or the address back; or the address pins a data version
 *                                                                      -> the same test
 *  2b. It leaves out how steady the rank is, or says it otherwise than the card -> "the printed page says how steady..."
 *  3. Once the school has printed, the browser's own Print prints the school again instead of the list; or a second
 *     press prints nothing when the browser never said the first print was done -> the same test
 *  4. A record to verify cannot be printed, or its page gives it a group or a rank -> "a record to verify prints..."
 *  5. The email goes to another address, or leaves out the school ID, the data version, the day, the chosen reason or
 *     the line for what the reader knows; or a reason ticked in the sheet does not reach it
 *                                                                       -> "the sheet fills in the email..."
 *  6. The app sends or stores something itself                          -> the same test
 *  7. Escape closes the card behind the sheet                           -> the same test
 *  8. A record to verify does not start with the reasons its record already shows -> "a record to verify starts..."
 *  8b. Print pressed before the printed page has loaded prints after the reader closed the card or chose another
 *     school, or prints once per press                                 -> "a print that waits for its page..."
 *  9. Closing the sheet, by Escape or Cancel, drops focus on the page instead of the button that opened it
 *                                                                       -> "the sheet fills in..." and "a record to verify starts..."
 */
import { readFileSync } from "node:fs";

import type { Page } from "@playwright/test";

import { MAIN_RULE, expect, keyOf, openWorkspace, orderedRow, queuedRow, test } from "./screening-helpers";

test.use({ viewport: { width: 1280, height: 800 } });
test.describe.configure({ timeout: 60_000 });

const card = (page: Page) => page.locator("[data-slot=school-card]");
const schoolPage = (page: Page) => page.locator("[data-region=print][data-kind=school]");
const listPrint = (page: Page) => page.locator("[data-region=print][data-kind=list]");
const today = () =>
  new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** Counts each call to the browser's print, and leaves the print dialog shut. */
async function catchPrint(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { prints: number }).prints = 0;
    window.print = () => {
      (window as unknown as { prints: number }).prints += 1;
    };
  });
}
const prints = (page: Page) => page.evaluate(() => (window as unknown as { prints: number }).prints);

/** The pages of a PDF, as Chrome writes one page object each. */
const pageCount = (pdf: Buffer) => pdf.toString("latin1").match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0;

test("a school in the list prints on one page, with what the card says, and the list prints again after", async ({
  page,
}, info) => {
  await catchPrint(page);
  await openWorkspace(page);
  await orderedRow(page, "Sample School 08").click();
  await expect(card(page).locator("[data-region=inspector-why]")).toBeVisible();
  const versionLine = await page.locator("[data-region=data-version]").first().textContent();
  expect(versionLine).toMatch(/^Data version synthetic-fixture-v1/);

  await card(page).getByRole("button", { name: "Print this school" }).click();
  await expect.poll(() => prints(page)).toBe(1);
  await page.emulateMedia({ media: "print" });
  await expect(schoolPage(page)).toBeVisible();
  // The school alone: the list's own printouts give way to it.
  await expect(listPrint(page)).toBeHidden();
  await expect(card(page)).toBeHidden();

  const id = keyOf(MAIN_RULE, "Sample School 08");
  const sheet = schoolPage(page);
  await expect(sheet.locator("h2")).toHaveText("RISE-PNG: Which secondary schools to look at first");
  await expect(sheet.locator("h3")).toHaveText("Sample School 08");
  await expect(sheet).toContainText(
    `Printed on ${today()}, under the main method (Combined factors, without urgency).`
  );
  await expect(sheet).toContainText(versionLine!);
  await expect(sheet).toContainText(`South One, South Province`);
  await expect(sheet).toContainText(`School ID ${id}`);
  await expect(sheet.locator("[data-region=print-group]")).toHaveText("Among the first 10");
  await expect(sheet.locator("[data-region=print-place]")).toHaveText("1st");
  await expect(sheet.locator("h4")).toContainText(["Why it sits here", "What the record leaves open"]);
  await expect(sheet.locator("[data-region=print-why] li").first()).toHaveText(/\S/);
  await expect(sheet.locator("[data-region=print-caveat]")).toHaveText(
    "A suggested order to look in, not a verdict on any school's condition or safety, repairs or funding. A low rank is not a judgement on the school."
  );
  const link = await sheet.locator("[data-region=print-link] span").textContent();
  const address = new URL(link!);
  expect(address.pathname).toBe("/screening");
  expect([...address.searchParams.entries()]).toEqual([["school", id]]);

  const pdf = await page.pdf({ format: "A4", path: info.outputPath("school.pdf") });
  expect(pageCount(pdf)).toBe(1);
  expect(readFileSync(info.outputPath("school.pdf")).length).toBeGreaterThan(1000);

  // A second press prints again, even when the browser never said the first print was done.
  await page.emulateMedia({ media: "screen" });
  await card(page).getByRole("button", { name: "Print this school" }).click();
  await expect.poll(() => prints(page)).toBe(2);

  // The print is done, and the reader's next key brings the list back to the browser's own Print.
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(schoolPage(page)).toHaveCount(1);
  await page.keyboard.press("Shift");
  await expect(schoolPage(page)).toHaveCount(0);
  await page.emulateMedia({ media: "print" });
  await expect(listPrint(page)).toBeVisible();
});

test("a record to verify prints on one page, with what to verify and no rank of its own", async ({
  page,
}, info) => {
  await catchPrint(page);
  await openWorkspace(page, "?view=queue");
  await queuedRow(page, "Sample School 21").click();
  await expect(card(page).locator("[data-region=queue-missing]")).toBeVisible();
  await card(page).getByRole("button", { name: "Print this school" }).click();
  await expect.poll(() => prints(page)).toBe(1);
  await page.emulateMedia({ media: "print" });

  const sheet = schoolPage(page);
  await expect(sheet.locator("h3")).toHaveText("Sample School 21");
  await expect(sheet.locator("[data-region=print-group]")).toHaveCount(0);
  await expect(sheet.locator("[data-region=print-place]")).toHaveText("Cannot be put in order yet");
  await expect(sheet.locator("[data-region=print-missing]")).toHaveText("Teacher count blank");
  await expect(sheet).toContainText("The number of teachers is blank in the record.");
  await expect(sheet.locator("[data-region=print-caveat]")).toContainText(
    "A low rank is not a judgement on the school."
  );
  await expect(page.locator("[data-region=print]:visible")).toHaveCount(1);
  const pdf = await page.pdf({ format: "A4", path: info.outputPath("record.pdf") });
  expect(pageCount(pdf)).toBe(1);
});

test("the printed page says how steady the rank is, as the card does", async ({ page }) => {
  await catchPrint(page);
  await openWorkspace(page);
  await orderedRow(page, "Sample School 01").click();
  const flag = await card(page).locator("[data-region=persistent-flag]").textContent();
  expect(flag).toMatch(/\S/);
  await card(page).getByRole("button", { name: "Print this school" }).click();
  await page.emulateMedia({ media: "print" });
  await expect(schoolPage(page).locator("[data-region=print-steady]")).toHaveText(flag!);
});

/** The email the sheet's button opens: where it goes, its subject, and its body's lines. */
async function mail(page: Page) {
  const href = await page.locator("[data-region=record-mail]").getAttribute("href");
  const url = new URL(href!);
  return {
    to: url.pathname,
    subject: url.searchParams.get("subject"),
    lines: url.searchParams.get("body")!.split("\r\n"),
  };
}

test("the sheet fills in the email with the school, the data and the reasons ticked, and sends nothing", async ({
  page,
}) => {
  await openWorkspace(page);
  await orderedRow(page, "Sample School 08").click();
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") sent.push(`${request.method()} ${request.url()}`);
  });
  await card(page).getByRole("button", { name: "Is this record wrong?" }).click();
  const sheet = page.locator("[data-region=record-sheet]");
  await expect(sheet.getByRole("heading", { name: "Is this record wrong?" })).toBeVisible();
  // A school in the list starts with nothing ticked.
  await expect(sheet.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await sheet.getByRole("checkbox", { name: "Where it is on the map" }).check();
  await sheet.getByRole("checkbox", { name: "The school has closed or moved" }).check();

  const id = keyOf(MAIN_RULE, "Sample School 08");
  const email = await mail(page);
  expect(email.to).toBe("shle.consultant@adb.org");
  expect(email.subject).toBe(`Record check: Sample School 08 (${id})`);
  expect(email.lines).toEqual([
    "School: Sample School 08",
    `School ID: ${id}`,
    "Data version: synthetic-fixture-v1",
    `Seen on: ${today()}`,
    "What looks wrong: Where it is on the map; The school has closed or moved",
    "What I know: ",
  ]);

  // Escape shuts the sheet and leaves the card open.
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(card(page)).toBeVisible();
  await expect(card(page).getByRole("button", { name: "Is this record wrong?" })).toBeFocused();
  expect(sent).toEqual([]);
});

test("a record to verify starts with the reasons its record already shows", async ({ page }) => {
  await openWorkspace(page, "?view=queue");
  await queuedRow(page, "Sample School 21").click();
  await card(page).getByRole("button", { name: "Is this record wrong?" }).click();
  const sheet = page.locator("[data-region=record-sheet]");
  await expect(sheet.getByRole("checkbox", { checked: true })).toHaveCount(1);
  await expect(
    sheet.getByRole("checkbox", { name: "A count, such as classrooms, teachers or houses" })
  ).toBeChecked();
  await expect(sheet).toContainText("The choices its record already shows are ticked.");
  // A reader whose email does not open still has the address to write to.
  await expect(sheet.locator("[data-region=record-to]")).toContainText("shle.consultant@adb.org");
  const email = await mail(page);
  expect(email.lines).toContain("What the record shows: Teacher count blank");
  expect(email.lines).toContain("What looks wrong: A count, such as classrooms, teachers or houses");

  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(card(page).getByRole("button", { name: "Is this record wrong?" })).toBeFocused();
});

test("a print that waits for its page prints once, and only while the card still shows that school", async ({
  page,
}) => {
  await catchPrint(page);
  await openWorkspace(page);
  // Every script chunk asked for from here on, the printed page's among them, arrives late.
  const late = async (route: import("@playwright/test").Route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  };
  await page.route("**/_next/static/chunks/**", late);

  // Two presses, then the page arrives: one print, of that school.
  await orderedRow(page, "Sample School 08").click();
  const press = card(page).getByRole("button", { name: "Print this school" });
  await press.click();
  await press.click();
  await expect.poll(() => prints(page), { timeout: 10_000 }).toBe(1);
  await expect(schoolPage(page)).toContainText("Sample School 08");
  await page.waitForTimeout(500);
  expect(await prints(page)).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await page.keyboard.press("Shift");

  // The workspace opened afresh, so the printed page has to arrive again.
  await page.unroute("**/_next/static/chunks/**", late);
  await openWorkspace(page);
  await page.route("**/_next/static/chunks/**", late);
  await orderedRow(page, "Sample School 08").click();
  await card(page).getByRole("button", { name: "Print this school" }).click();
  // The reader chooses another school before the page arrives: nothing prints.
  await card(page).getByRole("button", { name: "Next school" }).click();
  await expect(card(page).getByRole("heading", { level: 2 })).not.toHaveText("Sample School 08");
  await page.waitForTimeout(3000);
  expect(await prints(page)).toBe(0);
  await expect(schoolPage(page)).toHaveCount(0);

  // Again, and this time the reader closes the card before the page arrives: nothing prints.
  await page.unroute("**/_next/static/chunks/**", late);
  await openWorkspace(page);
  await page.route("**/_next/static/chunks/**", late);
  await orderedRow(page, "Sample School 08").click();
  await card(page).getByRole("button", { name: "Print this school" }).click();
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveCount(0);
  await page.waitForTimeout(3000);
  expect(await prints(page)).toBe(0);
  await expect(schoolPage(page)).toHaveCount(0);
});
