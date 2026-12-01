/**
 * What the code box accepts before the code goes to Supabase.
 *
 * Failure modes: a code pasted as it often comes, with a space or a hyphen in the middle or a space at either end,
 * is refused, so the reader is told a right code is wrong; or something that cannot be a code (letters, too few or
 * too many digits) is sent to Supabase, where each wrong try counts against the shared limit on checks.
 */
import { describe, expect, it } from "vitest";

import { codeFromInput } from "@/app/sign-in/code";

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
