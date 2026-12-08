/**
 * The `next` a sign-in link carries ends up in the sign-in form and then in the callback's redirect. Failure mode:
 * a crafted `next` (a backslash, encoded slashes, a control character) reaches the form unchanged, so the callback
 * would send a signed-in person to another site. The unit tests cover the rule; these go through the real pages, on a
 * server with sign-in required (with it off, open-access.spec.ts checks where the same addresses go).
 * The browser tests run without Supabase, so the callback itself stops before it reads `next`; the check on it
 * only holds that no crafted value makes it answer with an address on another origin.
 */
import { expect, test } from "@playwright/test";

import { CRAFTED_NEXT, type SignedInRequired, startSignedInRequired } from "./signed-in-required";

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

const nextField = (page: import("@playwright/test").Page) => page.locator("input[name=next]");

for (const value of CRAFTED_NEXT) {
  test(`the sign-in form does not carry ${JSON.stringify(value)}`, async ({ page }) => {
    await page.goto(`${ORIGIN}/sign-in?next=${encodeURIComponent(value)}`);
    await expect(nextField(page)).toHaveValue("/screening");
  });
}

// Failure mode: a person who opens the sign-in page itself is sent, once signed in, to `/`, which is now the
// homepage, instead of the list they signed in to see.
test("the sign-in form sends a person who came without a path to the list", async ({ page }) => {
  await page.goto(`${ORIGIN}/sign-in`);
  await expect(nextField(page)).toHaveValue("/screening");
});

test("the sign-in form keeps a path on this origin", async ({ page }) => {
  await page.goto(`${ORIGIN}/sign-in?next=${encodeURIComponent("/screening?rule=additive_no_u")}`);
  await expect(nextField(page)).toHaveValue("/screening?rule=additive_no_u");
});

test("the callback never answers with an address on another origin", async ({ request }) => {
  for (const value of CRAFTED_NEXT) {
    const response = await request.get(`${ORIGIN}/auth/callback?code=x&next=${encodeURIComponent(value)}`, {
      maxRedirects: 0,
    });
    const location = response.headers()["location"];
    // Next builds the address from its own host name, which is `localhost` here, not the one the test used.
    expect(["localhost", "127.0.0.1"]).toContain(new URL(location, ORIGIN).hostname);
  }
});
