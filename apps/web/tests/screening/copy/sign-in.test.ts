/**
 * The sign-in page's words come from the copy system.
 *
 * Failure modes, each with the test that catches it:
 *  1. A sentence on the first screen a person sees is written in the page, outside the copy system, so it can
 *     drift from the rest of the words and escapes the writing guards. The page's source is read for visible text.
 *  2. An error says what the system did in its own words ("authentication is not configured for this deployment",
 *     "not on the approved access list") instead of what happened and what to do next.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { SIGN_IN } from "@/lib/screening/copy";

import { literalsIn, textProblems } from "./helpers";

const APP = path.resolve(__dirname, "../../../app/sign-in");

/** Words only a developer uses; a person who signs in does not meet them. */
const TECHNICAL =
  /\b(?:auth|authentication|configured|configuration|deployment|allowlist|callback|token|otp|smtp|one-time|secure)\b/i;

/**
 * The workspace bans "code" because testers misread the study's coded scales. On this page it means the number the
 * sign-in email brings, the word readers know from every other site's sign-in, so only that ban is lifted here.
 */
const CODE_BAN = String(/\bcod(e|es|ed|ing)\b/i);
const signInProblems = (text: string, options?: Parameters<typeof textProblems>[1]) =>
  textProblems(text, options).filter((problem) => problem !== `banned word ${CODE_BAN}`);

describe("the sign-in words", () => {
  it("are plain, short and say what to do", () => {
    const address = "name.surname@adb.org";
    for (const [key, text] of Object.entries({
      ...SIGN_IN.errors,
      lead: SIGN_IN.lead,
      sent: SIGN_IN.sent(address),
      alreadySent: SIGN_IN.alreadySent(address),
      unavailable: SIGN_IN.unavailable,
    })) {
      expect(signInProblems(text), key).toEqual([]);
      expect(text, key).not.toMatch(TECHNICAL);
      expect(text.split(/\s+/).length, key).toBeLessThanOrEqual(30);
    }
    for (const text of [
      SIGN_IN.title,
      SIGN_IN.emailLabel,
      SIGN_IN.button,
      SIGN_IN.sending,
      SIGN_IN.codeLabel,
      SIGN_IN.codeButton,
      SIGN_IN.checking,
      SIGN_IN.restart,
    ])
      expect(signInProblems(text, { sentence: false }), text).toEqual([]);
  });

  it("says in each error what happened and what to do next, without blame", () => {
    expect(Object.keys(SIGN_IN.errors).sort()).toEqual([
      "allowlist",
      "busy",
      "callback",
      "code",
      "configuration",
      "delivery",
      "restart",
    ]);
    for (const [key, text] of Object.entries(SIGN_IN.errors)) {
      // A next step: something to try, ask or tell, or a link to ask for.
      expect(text, key).toMatch(/\b(?:try|ask|tell)\b/i);
      expect(text, key).not.toMatch(
        /\b(?:you (?:failed|did not|entered|made)|your fault|invalid|illegal|denied|forbidden)\b/i
      );
    }
  });
});

const visibleLiterals = (file: string) => literalsIn(readFileSync(file, "utf8"));

describe("the sign-in page", () => {
  it("writes no visible word of its own", () => {
    const literals = ["page.tsx", "actions.ts", "layout.tsx", "SubmitButton.tsx", "code.ts"].flatMap((f) =>
      visibleLiterals(path.join(APP, f))
    );
    expect(literals).toEqual([]);
  });

  it("would notice a literal if one were written", () => {
    const probe =
      "export const A = () => <main aria-label=\"Sign in\"><h1>Sign in here</h1>{'Check your inbox now'}</main>;";
    expect(literalsIn(probe)).toEqual(["Sign in", "Sign in here", "Check your inbox now"]);
    // Names, types and addresses are not words a person reads.
    expect(
      literalsIn('export const A = () => <input id="email" type="email" className={styles.x} />;')
    ).toEqual([]);
  });
});
