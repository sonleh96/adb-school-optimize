/**
 * The sign-in page says each thing in the copy system's words. Failure modes: an error code shows nothing or the
 * wrong sentence; an `error` that is not one of the six (a word every object has, such as `constructor`) breaks the
 * page or shows a sentence; the hint when sign-in is unavailable is missing. The page shows only where sign-in is
 * required, so these run on such a server.
 */
import { expect, test } from "@playwright/test";

import { SIGN_IN } from "../lib/screening/copy/sign-in";

import { type SignedInRequired, startSignedInRequired } from "./signed-in-required";

test.describe.configure({ mode: "serial", timeout: 90_000 });

let server: SignedInRequired | null = null;
let ORIGIN = "";

test.beforeAll(async () => {
  server = await startSignedInRequired();
  ORIGIN = server.origin;
});

test.afterAll(() => {
  server?.stop();
  server = null;
});

for (const [code, text] of Object.entries(SIGN_IN.errors)) {
  test(`the ${code} error says what happened and what to do`, async ({ page }) => {
    await page.goto(`${ORIGIN}/sign-in?error=${code}`);
    await expect(page.locator("p[role=alert]")).toHaveText(text);
  });
}

for (const code of ["nothing", "constructor", "__proto__", "toString"]) {
  test(`an error of ${code} shows no sentence and leaves the page whole`, async ({ page }) => {
    await page.goto(`${ORIGIN}/sign-in?error=${code}`);
    await expect(page.getByRole("heading", { name: SIGN_IN.title })).toBeVisible();
    await expect(page.locator("p[role=alert]")).toHaveCount(0);
  });
}

test("the page words its lead, its field, its button and the hint", async ({ page }) => {
  // The code step needs a configured site and the address the first step keeps; without them it is the first step.
  // sign-in-code.spec.ts covers the code step against a local Supabase.
  await page.goto(`${ORIGIN}/sign-in?step=code`);
  await expect(page.getByText(SIGN_IN.lead)).toBeVisible();
  await expect(page.getByLabel(SIGN_IN.emailLabel)).toBeDisabled();
  await expect(page.getByRole("button", { name: SIGN_IN.button })).toBeDisabled();
  await expect(page.getByLabel(SIGN_IN.codeLabel)).toHaveCount(0);
  // The browser tests run without a Supabase project.
  await expect(page.getByText(SIGN_IN.unavailable)).toBeVisible();
});
