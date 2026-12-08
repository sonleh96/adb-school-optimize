/**
 * With sign-in required, which addresses a signed-out reader can reach. Failure modes, each with its test:
 *  1. A public page sends a signed-out reader to sign in                  -> "the public pages answer..."
 *  2. Opening the method, guide, what changed, about and privacy pages opens something else too: another page, a route, a path that
 *     starts the same (`/method/x`), an address no page has, or the API    -> "every other page and route..."
 *  3. A public page reads the API or the session while it loads, or shows a school's ID
 *                                                                         -> "the public pages load nothing..."
 *  4. The homepage's footer or the sign-in page loses its way to one of the public pages
 *                                                                         -> "the homepage's footer and the sign-in..."
 *
 * The pages, routes and metadata files come from reading app/ itself, so one added later is held behind sign-in by this file
 * without an edit; only the public list below is written by hand, and it is the list the proxy should hold.
 */
import { readdirSync } from "node:fs";
import path from "node:path";

import { GUIDE, METHOD, PUBLIC_LINKS, PUBLIC_PAGES } from "../lib/home/pages";
import { SIGN_IN } from "../lib/screening/copy/sign-in";

import { expect, test } from "./screening-helpers";
import { type SignedInRequired, startSignedInRequired } from "./signed-in-required";

test.describe.configure({ mode: "serial", timeout: 90_000 });

/** The pages anyone may open. */
const PUBLIC_PAGE_PATHS = ["/", "/method", "/guide", "/changes", "/about", "/privacy", "/sign-in"];
/** The files anyone may fetch: the health check, the technical guide's PDF, and what a browser reads first. */
const PUBLIC_FILES = ["/healthz", GUIDE.pdf.href, "/robots.txt", "/manifest.webmanifest", "/icon.svg"];
/** Supabase's link back, which answers itself: with no code it sends the reader to sign in with an error, not `next`. */
const CALLBACK = "/auth/callback";
/** What a page's script asks for: refused with a 401, not sent to the sign-in page. */
const SCRIPT = /^\/(?:api\/|auth\/(?:token|user)$)/;

/** Next's metadata files, each with the address it answers at. */
const METADATA: [RegExp, (name: string) => string][] = [
  [/^robots\.(ts|js|txt)$/, () => "robots.txt"],
  [/^sitemap\.(ts|js|xml)$/, () => "sitemap.xml"],
  [/^manifest\.(ts|js|json|webmanifest)$/, () => "manifest.webmanifest"],
  [/^(icon|apple-icon|opengraph-image|twitter-image)\.(ts|tsx|js|jsx)$/, (name) => name.split(".")[0]],
  [/^(icon|apple-icon|opengraph-image|twitter-image|favicon)\.\w+$/, (name) => name],
];

/** Every page (`page.tsx`), route (`route.ts`) and metadata file under app/, as the address it answers at. */
function appAddresses(): { pages: string[]; routes: string[] } {
  const app = path.resolve(__dirname, "../app");
  const pages: string[] = [];
  const routes: string[] = [];
  const walk = (dir: string, segments: string[]) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        // A route group `(name)` adds no segment, and a private folder `_name` holds no route. A dynamic segment
        // `[id]` gets a made-up value.
        if (entry.name.startsWith("_")) continue;
        const segment = /^\(.*\)$/.test(entry.name)
          ? null
          : entry.name.replace(/^\[+\.{0,3}(\w+)\]+$/, "made-up-$1");
        walk(path.join(dir, entry.name), segment === null ? segments : [...segments, segment]);
        continue;
      }
      const address = `/${segments.join("/")}`;
      if (/^page\.(tsx?|jsx?|mdx)$/.test(entry.name)) pages.push(address);
      if (/^route\.(tsx?|jsx?)$/.test(entry.name)) routes.push(address);
      // A metadata file is a route too: robots.ts is /robots.txt, an icon.svg is /icon.svg, an
      // opengraph-image.tsx is /opengraph-image.
      const meta = METADATA.find(([file]) => file.test(entry.name));
      if (meta) routes.push(`${address === "/" ? "" : address}/${meta[1](entry.name)}`);
    }
  };
  walk(app, []);
  return { pages, routes };
}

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

test("the public pages answer a signed-out reader with the page itself", async ({ request }) => {
  for (const address of [...PUBLIC_PAGE_PATHS, ...PUBLIC_FILES]) {
    const response = await request.get(`${ORIGIN}${address}`, { maxRedirects: 0 });
    expect(response.status(), address).toBe(200);
  }
  const callback = await request.get(`${ORIGIN}${CALLBACK}`, { maxRedirects: 0 });
  const back = new URL(callback.headers()["location"], ORIGIN);
  expect(back.searchParams.get("error")).toBe("callback");
  expect(back.searchParams.has("next")).toBe(false);

  const method = await request.get(`${ORIGIN}/method`, { maxRedirects: 0 });
  expect(await method.text()).toContain(METHOD.full.title);
});

test("every other page and route under app/, and any address no page has, still needs sign-in", async ({
  request,
}) => {
  const { pages, routes } = appAddresses();
  // The walk found the app: the tool, the explore page and the public pages are all in it.
  for (const known of ["/screening", "/explore", ...Object.values(PUBLIC_PAGES).map((p) => p.href)])
    expect(pages, known).toContain(known);
  expect(routes).toContain("/auth/token");
  expect(routes).toEqual(expect.arrayContaining(["/robots.txt", "/manifest.webmanifest", "/icon.svg"]));

  const publicAddresses = new Set([...PUBLIC_PAGE_PATHS, ...PUBLIC_FILES, CALLBACK]);
  // Every page and route the public list leaves out, then addresses no page has: one that starts as a public page
  // does, one under it, one under the API, and the API's own reads.
  const guarded = [
    ...[...pages, ...routes].filter((address) => !publicAddresses.has(address)),
    "/nowhere",
    "/methods",
    "/method/x",
    "/METHOD",
    "/%6Dethod",
    "/guide/x",
    "/other.pdf",
    "/about/x",
    "/privacy/x",
    "/sign-in/x",
    "/api/v1/screening/results",
    "/api/v1/screening/rules",
    "/api/v1/nowhere",
  ];
  expect(guarded.length).toBeGreaterThan(10);
  // A trailing slash is the same page: Next sends it to the address without one, and nowhere else.
  for (const { href } of PUBLIC_LINKS) {
    const slash = await request.get(`${ORIGIN}${href}/`, { maxRedirects: 0 });
    expect(slash.status(), `${href}/`).toBe(308);
    expect(new URL(slash.headers()["location"], ORIGIN).pathname, `${href}/`).toBe(href);
  }
  for (const address of guarded) {
    const response = await request.get(`${ORIGIN}${address}`, { maxRedirects: 0 });
    if (SCRIPT.test(address)) {
      expect(response.status(), address).toBe(401);
      continue;
    }
    expect(response.status(), address).toBe(307);
    const to = new URL(response.headers()["location"], ORIGIN);
    expect(to.pathname, address).toBe("/sign-in");
    expect(to.searchParams.get("next"), address).toBe(address);
  }
  // The one write: refused here, before it reaches the API.
  const sent = await request.post(`${ORIGIN}/api/v1/submissions`, { data: {}, maxRedirects: 0 });
  expect(sent.status()).toBe(401);
});

test("the public pages load nothing that needs sign-in, and show no school's ID", async ({ page }) => {
  for (const { href } of PUBLIC_LINKS) {
    const asked: string[] = [];
    const listen = (req: { url(): string }) => asked.push(new URL(req.url()).pathname);
    page.on("request", listen);
    const response = await page.goto(`${ORIGIN}${href}`);
    expect(response?.status(), href).toBe(200);
    expect(new URL(page.url()).pathname, href).toBe(href);
    await page.waitForLoadState("networkidle");
    page.off("request", listen);
    expect(
      asked.filter((p) => SCRIPT.test(p) || p.startsWith("/screening") || p.startsWith("/explore")),
      href
    ).toEqual([]);
    expect(await page.content(), href).not.toMatch(/PNG-SEC-/i);
  }
});

test("the homepage's footer and the sign-in page link to every public page", async ({ page }) => {
  await page.goto(`${ORIGIN}/`);
  const footer = page.getByRole("contentinfo");
  for (const link of PUBLIC_LINKS)
    await expect(footer.getByRole("link", { name: link.label, exact: true })).toHaveAttribute(
      "href",
      link.href
    );
  await page.goto(`${ORIGIN}/sign-in`);
  const more = page.getByRole("navigation", { name: SIGN_IN.moreLabel });
  for (const link of PUBLIC_LINKS)
    await expect(more.getByRole("link", { name: link.label, exact: true })).toHaveAttribute(
      "href",
      link.href
    );
});
