/**
 * Signing in with a code, end to end, against a local Supabase Auth set up as production is
 * (infra/supabase/supabase/config.toml): "Confirm email" on, one email per address per minute, and the code templates.
 *
 * Failure modes, each with the test that catches it:
 *  1. The email carries a link. A mail filter that opens every link (as adb.org's did on 2026-12-01) uses it up
 *     before the reader sees it. The email must carry a code and no link at all.
 *  2. A reader's first sign-in gets Supabase's "Confirm signup" email, whose code the page fails to accept, or the
 *     right code does not sign in, or signs in but leaves the reader somewhere other than where they were going.
 *  3. A second click while the email is being sent asks Supabase again; it refuses the second within a minute, and
 *     the page reports that refusal as a failure though a code is on its way.
 *  4. Asking again within a minute shows the same failure, though the first code still works.
 *  5. A wrong code leaves the reader with no way forward.
 *  6. An address outside the allowlist is sent a code.
 *  7. The code step, opened without the address the first step keeps, asks for a code that went nowhere.
 *  8. A second tab that asks for another address replaces the kept one, and the first tab's right code is then
 *     checked against the other address and called wrong.
 *
 * It needs the local stack: from the repository root, `supabase start --workdir infra/supabase`, then
 * SIGN_IN_TEST_SUPABASE_URL, SIGN_IN_TEST_SUPABASE_ANON_KEY and SIGN_IN_TEST_MAIL_URL from `supabase status`
 * (docs/authentication.md). Without them it skips. It starts its own app server from the same build, with sign-in
 * required, as auth-static.spec.ts does.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { SIGN_IN } from "../lib/screening/copy/sign-in";

const SUPABASE_URL = process.env.SIGN_IN_TEST_SUPABASE_URL ?? "";
const ANON_KEY = process.env.SIGN_IN_TEST_SUPABASE_ANON_KEY ?? "";
const MAIL_URL = (process.env.SIGN_IN_TEST_MAIL_URL ?? "").replace(/\/$/, "");

test.skip(!SUPABASE_URL || !ANON_KEY || !MAIL_URL, "needs the local Supabase stack (docs/authentication.md)");
test.describe.configure({ mode: "serial", timeout: 90_000 });

let server: ChildProcess | null = null;
let ORIGIN = "";

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

test.beforeAll(async () => {
  const root = path.resolve(__dirname, "..");
  const port = await freePort();
  ORIGIN = `http://127.0.0.1:${port}`;
  const child = spawn(
    process.execPath,
    [path.join(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd: root,
      detached: true,
      env: {
        ...process.env,
        AUTH_REQUIRED: "true",
        AUTH_BYPASS_LOCAL: "false",
        SUPABASE_URL,
        SUPABASE_ANON_KEY: ANON_KEY,
        AUTH_SITE_URL: ORIGIN,
        AUTH_ALLOWED_EMAIL_DOMAINS: "adb.org",
        AUTH_ALLOWED_EMAILS: "",
      },
      stdio: ["ignore", "pipe", "inherit"],
    }
  );
  server = child;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No app with sign-in required on ${ORIGIN}`)), 60_000);
    child.stdout!.on("data", (chunk) => {
      if (!String(chunk).includes("Ready")) return;
      clearTimeout(timer);
      resolve();
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`The app with sign-in required exited with ${code}`));
    });
  });
});

test.afterAll(() => {
  if (server?.pid) process.kill(-server.pid, "SIGTERM");
  server = null;
});

/**
 * A new address for each test, so no test meets another's minute between emails. Random, because workers running
 * the file at once would otherwise make the same address in the same millisecond.
 */
const newReader = () => `reader-${randomUUID().slice(0, 12)}@adb.org`;

type Mail = { subject: string; text: string; html: string };

/** Every email the mail catcher holds for this address, oldest first. */
async function mailTo(address: string): Promise<Mail[]> {
  const search = await fetch(`${MAIL_URL}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`);
  const { messages } = (await search.json()) as { messages: { ID: string; Subject: string }[] };
  const mails: Mail[] = [];
  for (const { ID } of [...messages].reverse()) {
    const body = (await (await fetch(`${MAIL_URL}/api/v1/message/${ID}`)).json()) as {
      Subject: string;
      Text: string;
      HTML: string;
    };
    mails.push({ subject: body.Subject, text: body.Text, html: body.HTML });
  }
  return mails;
}

/** The one email for this address, once it has arrived. */
async function onlyMailTo(address: string): Promise<Mail> {
  await expect.poll(async () => (await mailTo(address)).length, { timeout: 15_000 }).toBe(1);
  return (await mailTo(address))[0];
}

const codeIn = (mail: Mail) => /\b(\d{6})\b/.exec(mail.text)?.[1] ?? "";

async function askForCode(page: Page, address: string, next = "/screening") {
  await page.goto(`${ORIGIN}/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel(SIGN_IN.emailLabel).fill(address);
  await page.getByRole("button", { name: SIGN_IN.button }).click();
  await expect(page.getByLabel(SIGN_IN.codeLabel)).toBeVisible();
}

async function enterCode(page: Page, code: string) {
  await page.getByLabel(SIGN_IN.codeLabel).fill(code);
  await page.getByRole("button", { name: SIGN_IN.codeButton }).click();
}

test("a first sign-in emails a code and no link, and the code signs the reader in where they were going", async ({
  page,
}) => {
  const reader = newReader();
  await askForCode(page, reader, "/screening?rule=additive_u");
  await expect(page.locator("p[role=status]")).toHaveText(SIGN_IN.sent(reader));
  await expect(page.locator("p[role=alert]")).toHaveCount(0);

  const mail = await onlyMailTo(reader);
  expect(mail.subject).toBe("Your RISE-PNG sign-in code");
  const code = codeIn(mail);
  expect(code).toMatch(/^\d{6}$/);
  // Nothing in the email for a mail filter to open.
  expect(mail.html).not.toMatch(/<a\b|href=/i);
  expect(mail.text).not.toMatch(/https?:\/\//i);

  // Pasted with a space, as some readers copy it.
  await enterCode(page, `${code.slice(0, 3)} ${code.slice(3)}`);
  await expect(page).toHaveURL(`${ORIGIN}/screening?rule=additive_u`);
  const user = await page.request.get(`${ORIGIN}/auth/user`);
  expect(await user.json()).toEqual({ required: true, email: reader });
});

test("while the email is being sent, the button says so and a second click asks nothing more", async ({
  page,
}) => {
  const reader = newReader();
  await page.goto(`${ORIGIN}/sign-in`);
  // Hold the request a moment, as a slow mail server does, so the second click lands while the first is out.
  await page.route(`${ORIGIN}/sign-in**`, async (route) => {
    if (route.request().method() === "POST") await new Promise((done) => setTimeout(done, 1_500));
    await route.continue();
  });
  await page.getByLabel(SIGN_IN.emailLabel).fill(reader);
  const button = page.getByRole("button", { name: SIGN_IN.button });
  await button.click();
  const sending = page.getByRole("button", { name: SIGN_IN.sending });
  await expect(sending).toBeDisabled();
  // A forced click on a disabled button submits nothing, so this shows the button is off while the email goes out. A
  // submit that slipped through before the button turned off would meet Supabase's minute and get the code step's
  // "last minute" note, which the next test covers.
  await sending.click({ force: true });
  await expect(page.getByLabel(SIGN_IN.codeLabel)).toBeVisible();
  await expect(page.locator("p[role=status]")).toHaveText(SIGN_IN.sent(reader));
  await expect(page.locator("p[role=alert]")).toHaveCount(0);
  await onlyMailTo(reader);
});

test("asking again within a minute goes to the code step and says the first code still works", async ({
  page,
}) => {
  const reader = newReader();
  await askForCode(page, reader);
  const mail = await onlyMailTo(reader);

  await page.getByRole("link", { name: SIGN_IN.restart }).click();
  await expect(page.getByLabel(SIGN_IN.emailLabel)).toHaveValue(reader);
  await page.getByRole("button", { name: SIGN_IN.button }).click();
  await expect(page.locator("p[role=status]")).toHaveText(SIGN_IN.alreadySent(reader));
  await expect(page.locator("p[role=alert]")).toHaveCount(0);
  expect(await mailTo(reader)).toHaveLength(1);

  await enterCode(page, codeIn(mail));
  await expect(page).toHaveURL(`${ORIGIN}/screening`);
});

test("a wrong code says so, keeps the code step, and the right code still works after it", async ({
  page,
}) => {
  const reader = newReader();
  await askForCode(page, reader);
  const code = codeIn(await onlyMailTo(reader));
  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");

  await enterCode(page, wrong);
  await expect(page.locator("p[role=alert]")).toHaveText(SIGN_IN.errors.code);
  await expect(page.getByLabel(SIGN_IN.codeLabel)).toBeVisible();

  // What the box refuses before asking Supabase (letters, too few digits) is tests/signInCode.test.ts's.
  await enterCode(page, code);
  await expect(page).toHaveURL(`${ORIGIN}/screening`);
});

test("an address outside the allowlist is refused and sent nothing", async ({ page }) => {
  const outsider = `reader-${randomUUID().slice(0, 12)}@example.org`;
  await page.goto(`${ORIGIN}/sign-in`);
  await page.getByLabel(SIGN_IN.emailLabel).fill(outsider);
  await page.getByRole("button", { name: SIGN_IN.button }).click();
  await expect(page.locator("p[role=alert]")).toHaveText(SIGN_IN.errors.allowlist);
  await expect(page.getByLabel(SIGN_IN.codeLabel)).toHaveCount(0);
  // Long enough for an email the page did send to have arrived.
  await page.waitForTimeout(2_000);
  expect(await mailTo(outsider)).toEqual([]);
});

test("a code entered after another tab asked for another address starts again, not called wrong", async ({
  page,
  context,
}) => {
  const first = newReader();
  await askForCode(page, first);
  const code = codeIn(await onlyMailTo(first));

  const other = await context.newPage();
  await askForCode(other, newReader());

  await enterCode(page, code);
  await expect(page.locator("p[role=alert]")).toHaveText(SIGN_IN.errors.restart);
  await expect(page.getByLabel(SIGN_IN.emailLabel)).toBeVisible();
});

test("the code step opened without a kept address shows the first step", async ({ page }) => {
  await page.goto(`${ORIGIN}/sign-in?step=code`);
  await expect(page.getByLabel(SIGN_IN.emailLabel)).toBeVisible();
  await expect(page.getByLabel(SIGN_IN.codeLabel)).toHaveCount(0);
});
