/**
 * With sign-in off, as production ran from 8 to 9 December 2026, anyone can open the list, the charts and their data.
 * The shared app server runs that way. Failure modes, each with its test:
 *  1. The list or the charts ask a first-time reader to sign in, or load no data; or the site sets a cookie the
 *     privacy page does not name                                          -> "a first-time reader opens..."
 *  2. A browser that signed in before still holds session cookies, and they break the list or bring back "Sign out"
 *                                                                         -> "a browser that signed in before..."
 *  3. A bookmarked sign-in page, or the link in an old email, stops at a form that leads nowhere, or forgets the page
 *     it was for                                                          -> "a sign-in address goes on..."
 *  4. The address it goes on to is crafted to lead to another site        -> "a sign-in address never leaves..."
 *  5. "Sign out" on a page opened before sign-in went off ends on a dead form -> "signing out from an old page..."
 * With sign-in on, auth-gate.spec.ts and auth-static.spec.ts hold the same addresses closed.
 */
import { LAYOUT } from "../lib/screening/copy";
import { SIGN_IN_OFF_COOKIE } from "../lib/signInOff";

import { expect, ORDERED, ORDERED_COUNT, openWorkspace, test } from "./screening-helpers";
import { CRAFTED_NEXT } from "./signed-in-required";

const SIGN_IN_ADDRESSES = ["/sign-in", "/auth/callback"];

test("a first-time reader opens the list and the charts with no sign-in and one cookie", async ({
  page,
  context,
}) => {
  await openWorkspace(page);
  await expect(page).toHaveURL(/\/screening/);
  await expect(page.locator(`${ORDERED} button`).first()).toBeVisible();
  expect(ORDERED_COUNT).toBeGreaterThan(0);

  const read = page.waitForResponse((response) => response.url().includes("/api/v1/screening/results"));
  await page.goto("/explore");
  expect((await read).status()).toBe(200);
  await expect(page).toHaveURL(/\/explore$/);
  await expect(page.locator("#charts svg").first()).toBeVisible();

  // One cookie, which goes when the browser's session does (`expires` -1), as the privacy page says.
  expect((await context.cookies()).map(({ name, expires }) => ({ name, expires }))).toEqual([
    { name: SIGN_IN_OFF_COOKIE, expires: -1 },
  ]);
});

test("a browser that signed in before opens the list, and is offered no sign-out", async ({
  page,
  context,
  baseURL,
}) => {
  const ended = {
    access_token: "old",
    refresh_token: "old",
    expires_at: 1,
    user: { email: "a@example.org" },
  };
  await context.addCookies([
    {
      name: "sb-project-auth-token",
      value: `base64-${Buffer.from(JSON.stringify(ended)).toString("base64url")}`,
      url: baseURL!,
    },
  ]);
  await openWorkspace(page);
  await expect(page.locator(`${ORDERED} button`).first()).toBeVisible();
  await expect(page.getByRole("button", { name: LAYOUT.signOut, exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: LAYOUT.signIn, exact: true })).toHaveCount(0);
});

test("a sign-in address goes on to the page it was for, or to the list", async ({ page, request }) => {
  for (const address of SIGN_IN_ADDRESSES) {
    for (const [query, to] of [
      ["", "/screening"],
      ["?next=%2Fexplore", "/explore"],
      ["?error=callback&next=%2Fscreening%3Frule%3Dadditive_u", "/screening?rule=additive_u"],
      ["?code=old&next=%2Fexplore%3Fschool%3Dabc", "/explore?school=abc"],
      // A path back to the sign-in page ends at the list, not in a loop.
      ["?next=%2Fsign-in", "/screening"],
    ]) {
      const response = await request.get(`${address}${query}`);
      expect(response.status(), address + query).toBe(200);
      const { pathname, search } = new URL(response.url());
      expect(pathname + search, address + query).toBe(to);
    }
  }
  await page.goto("/sign-in?next=%2Fexplore");
  await expect(page).toHaveURL(/\/explore$/);
  await expect(page.locator("#charts svg").first()).toBeVisible();
});

test("a sign-in address never leaves the site", async ({ request, baseURL }) => {
  for (const address of SIGN_IN_ADDRESSES)
    for (const value of CRAFTED_NEXT) {
      const response = await request.get(`${address}?next=${encodeURIComponent(value)}`, { maxRedirects: 0 });
      expect(response.status(), value).toBe(303);
      const to = new URL(response.headers()["location"], baseURL);
      // Next can name this server `localhost` where the test used 127.0.0.1.
      expect(["localhost", "127.0.0.1"], value).toContain(to.hostname);
      expect(to.pathname, value).toBe("/screening");
    }
});

test("signing out from an old page ends at the list", async ({ page }) => {
  await openWorkspace(page);
  await page.evaluate(() => {
    const form = document.createElement("form");
    form.method = "post";
    form.action = "/auth/sign-out";
    document.body.append(form);
    form.submit();
  });
  await page.waitForURL((url) => url.pathname === "/screening" && url.search === "");
  await expect(page.locator(`${ORDERED} button`).first()).toBeVisible();
});
