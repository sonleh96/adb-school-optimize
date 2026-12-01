/**
 * With sign-in required, the files a browser fetches for any page, the sign-in page included, are public. Failure
 * mode: the auth proxy sends `/manifest.webmanifest` or the icon to the sign-in page, so every page logs "Manifest:
 * Syntax error" and a signed-out person's browser reads HTML as the app's manifest. The check that keeps the rest
 * behind sign-in must not loosen with it.
 *
 * The server with sign-in required comes from ./signed-in-required.ts.
 */
import { HOME } from "../lib/home/copy";

import { expect, test } from "./screening-helpers";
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

test("with sign-in required, the manifest, the icon and robots.txt are public and the sign-in page logs nothing", async ({
  page,
  request,
}) => {
  for (const file of ["/manifest.webmanifest", "/icon.svg", "/robots.txt"]) {
    const response = await request.get(`${ORIGIN}${file}`, { maxRedirects: 0 });
    expect(response.status(), file).toBe(200);
  }
  const manifest = await request.get(`${ORIGIN}/manifest.webmanifest`, { maxRedirects: 0 });
  expect((await manifest.json()).short_name).toBe("RISE-PNG");

  await page.goto(`${ORIGIN}/sign-in`);
  await expect(page.getByRole("heading", { name: "Sign in to see the school screening" })).toBeVisible();
  // Headless Chrome reads the manifest only when asked. Asked, it fetches the page's linked manifest and reports
  // what it could not parse, as "Manifest: Syntax error" does in a full browser.
  const cdp = await page.context().newCDPSession(page);
  const read = (await cdp.send("Page.getAppManifest")) as { url: string; errors: { message: string }[] };
  expect(new URL(read.url).pathname).toBe("/manifest.webmanifest");
  expect(read.errors.map((e) => e.message)).toEqual([]);
});

// Failure mode: a server with sign-in required tells the page sign-in is off, or leaves that word in place from a time
// it was off, so the page sends its reads without a token and every one is refused.
test("with sign-in required, nothing says sign-in is off, and a cookie that did is cleared", async ({
  request,
}) => {
  for (const path of ["/", "/screening", "/explore", "/sign-in", "/api/v1/screening/rules"]) {
    const fresh = await request.get(`${ORIGIN}${path}`, { maxRedirects: 0 });
    expect(
      fresh.headersArray().filter((h) => /^set-cookie$/i.test(h.name) && /rise-sign-in/.test(h.value))
    ).toEqual([]);
    const stale = await request.get(`${ORIGIN}${path}`, {
      maxRedirects: 0,
      headers: { Cookie: "rise-sign-in=off" },
    });
    const cleared = stale
      .headersArray()
      .find((h) => /^set-cookie$/i.test(h.name) && /rise-sign-in=/.test(h.value));
    expect(cleared?.value, path).toMatch(/rise-sign-in=;.*(Max-Age=0|Expires=Thu, 01 Jan 1970)/i);
  }
});

// Failure modes: the homepage, which explains the project to anyone, sends a signed-out person to sign in; or making
// it public opens the tool too, so an old link to the tool at `/` skips sign-in.
test("with sign-in required, the homepage is public, and an old link to the tool still meets sign-in", async ({
  request,
}) => {
  const home = await request.get(`${ORIGIN}/`, { maxRedirects: 0 });
  expect(home.status()).toBe(200);
  expect(await home.text()).toContain(HOME.method.title);

  const old = await request.get(`${ORIGIN}/?rule=additive_u`, { maxRedirects: 0 });
  expect(old.status()).toBe(307);
  const tool = new URL(old.headers()["location"], ORIGIN);
  expect(`${tool.pathname}${tool.search}`).toBe("/screening?rule=additive_u");

  const signIn = await request.get(tool.href, { maxRedirects: 0 });
  expect(signIn.status()).toBe(307);
  const to = new URL(signIn.headers()["location"], ORIGIN);
  expect(to.pathname).toBe("/sign-in");
  expect(to.searchParams.get("next")).toBe("/screening?rule=additive_u");
});

// Failure mode: the homepage is public but its pictures are not, so a signed-out reader sees broken pictures: the
// proxy sends each picture, or each of its resized copies, to the sign-in page. A <source> offers a phone's copies.
test("with sign-in required, every picture the homepage offers is public", async ({ page, request }) => {
  await page.goto(`${ORIGIN}/`);
  const addresses = await page
    .locator("img, source")
    .evaluateAll((elements: Element[]) => [
      ...new Set(
        elements.flatMap((el) => [
          el.getAttribute("src") ?? "",
          ...(el.getAttribute("srcset") ?? "").split(",").map((entry) => entry.trim().split(" ")[0]),
        ])
      ),
    ]);
  const pictures = addresses.filter((address) => address && !address.startsWith("data:"));
  expect(pictures.length).toBeGreaterThan(8);
  for (const address of pictures) {
    const response = await request.get(new URL(address, ORIGIN).href, { maxRedirects: 0 });
    expect(response.status(), address).toBe(200);
    expect(response.headers()["content-type"], address).toMatch(/^image\//);
  }
});

test("with sign-in required, the workspace and the explore page still send a signed-out person to sign in", async ({
  request,
}) => {
  // A static file's extension exempts it only at the root: under a page, it is checked like the rest.
  for (const file of [
    "/screening",
    "/explore",
    "/explore/x.png",
    "/screening/manifest.webmanifest",
    "/screening/x.png",
  ]) {
    const response = await request.get(`${ORIGIN}${file}`, { maxRedirects: 0 });
    expect(response.status(), file).toBe(307);
    expect(new URL(response.headers()["location"], ORIGIN).pathname, file).toBe("/sign-in");
  }
});

// Failure mode: a page's script asks for a token or for data after its session has ended, and the proxy answers with
// a redirect to the sign-in page. `fetch` follows it, reads the page's HTML as JSON and fails, so the workspace says
// the API sent something it cannot read instead of "Your session has ended" with a way to sign in. The answer must be
// a refusal the script can read, and the API path must still be refused, whatever it ends in.
test("with sign-in required, a signed-out script's request is refused with a 401, not sent to the sign-in page", async ({
  request,
}) => {
  for (const path of [
    "/auth/token",
    "/auth/user",
    "/api/v1/screening/rules",
    "/api/v1/screening/inputs",
    "/api/v1/x.ico",
    "/api/v1/x.png",
    "/api/v1/screening/schools/a.svg",
  ]) {
    const response = await request.get(`${ORIGIN}${path}`, { maxRedirects: 0 });
    expect(response.status(), path).toBe(401);
    expect(response.headers()["location"], path).toBeUndefined();
    expect(response.headers()["cache-control"], path).toContain("no-store");
    expect(await response.json(), path).toEqual({
      error: { code: "unauthorized", message: "Authentication is required." },
    });
  }
});

// Failure mode: the explore page, which charts the same schools as the tool, is reachable without signing in, or
// signing in loses the school it was opened on.
test("with sign-in required, a link to a school on the explore page meets sign-in and comes back to it", async ({
  request,
}) => {
  const response = await request.get(`${ORIGIN}/explore?school=abc123`, { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  const to = new URL(response.headers()["location"], ORIGIN);
  expect(to.pathname).toBe("/sign-in");
  expect(to.searchParams.get("next")).toBe("/explore?school=abc123");
});
