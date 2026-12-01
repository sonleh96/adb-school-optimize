/**
 * What the code box accepts before the code goes to Supabase.
 *
 * Failure modes: a code pasted as it often comes, with a space or a hyphen in the middle or a space at either end,
 * is refused, so the reader is told a right code is wrong; or something that cannot be a code (letters, too few or
 * too many digits) is sent to Supabase, where each wrong try counts against the shared limit on checks.
 *
 * And how Supabase's refusals read: a second email asked for within a minute is reported as a failure though the
 * first code works, or the hourly cap (nothing sent) is taken for that; a refused check that is not the reader's code
 * (Supabase's limit on checks, an outage) is reported as a wrong code, so the reader retypes a right one.
 */
import { describe, expect, it } from "vitest";

import { codeCheckError, codeFromInput, isResendTooSoon } from "@/app/sign-in/code";

describe("codeFromInput", () => {
  it("takes a code as typed or as pasted", () => {
    expect(codeFromInput("123456")).toBe("123456");
    expect(codeFromInput("123 456")).toBe("123456");
    expect(codeFromInput(" 123-456 ")).toBe("123456");
    // Supabase can be set to longer codes.
    expect(codeFromInput("12345678")).toBe("12345678");
  });

  it("refuses what cannot be a code", () => {
    for (const value of ["", "12345", "12a456", "１２３４５６", "12345678901", "123.456"]) {
      expect(codeFromInput(value), value).toBeNull();
    }
  });
});

describe("isResendTooSoon", () => {
  it("is the per-address minute, which names the seconds left", () => {
    const code = "over_email_send_rate_limit";
    expect(
      isResendTooSoon({ code, message: "For security purposes, you can only request this after 56 seconds." })
    ).toBe(true);
    expect(
      isResendTooSoon({ code, message: "For security purposes, you can only request this after 1 second." })
    ).toBe(true);
  });

  it("is not the hourly cap, nor any other refusal", () => {
    expect(
      isResendTooSoon({ code: "over_email_send_rate_limit", message: "email rate limit exceeded" })
    ).toBe(false);
    expect(
      isResendTooSoon({
        code: "over_request_rate_limit",
        message: "you can only request this after 56 seconds",
      })
    ).toBe(false);
    expect(isResendTooSoon({ message: "after 56 seconds" })).toBe(false);
  });
});

describe("codeCheckError", () => {
  it("calls a wrong or expired code the reader's", () => {
    expect(codeCheckError({ code: "otp_expired", message: "Token has expired or is invalid" })).toBe("code");
  });

  it("calls anything else a failure to check", () => {
    expect(codeCheckError({ code: "over_request_rate_limit", message: "Request rate limit reached" })).toBe(
      "busy"
    );
    expect(codeCheckError({ code: "unexpected_failure", message: "Database error" })).toBe("busy");
    expect(codeCheckError({ message: "fetch failed" })).toBe("busy");
  });
});
