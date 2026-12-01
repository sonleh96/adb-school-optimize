/** The cookie that carries the address from the first step to the second. Only `/sign-in` reads it. */
export const CODE_STEP_COOKIE = "sign_in_email";

/**
 * As long as Supabase's code lasts: 15 minutes, set as "Email OTP Expiration" (900 seconds) in the dashboard. Short,
 * because a code can be guessed straight at Supabase with the public key, and each minute it lives gives more tries.
 */
export const CODE_STEP_SECONDS = 15 * 60;

/**
 * The code a person typed or pasted, as Supabase checks it, or null when it cannot be one. Supabase's codes are 6
 * digits by default and up to 10 by setting. A pasted code may carry spaces or a hyphen, as in `123 456`; anything
 * else, such as a letter, means it is not the code.
 */
export function codeFromInput(value: string): string | null {
  const digits = value.replace(/[\s-]/g, "");
  return /^\d{6,10}$/.test(digits) ? digits : null;
}

type AuthError = { code?: string; message: string };

/**
 * Supabase refuses a second email to one address within a minute, with this code and a message naming the seconds
 * left. The first email's code still works then, so the page goes on to the code step. The project-wide hourly cap
 * answers with the same code and no seconds, and nothing was sent, so that one is a delivery error.
 */
export function isResendTooSoon(error: AuthError): boolean {
  return error.code === "over_email_send_rate_limit" && /\bafter \d+ seconds?\b/.test(error.message);
}

/**
 * Which error a failed check of the code shows. Supabase answers a wrong code and an expired one alike, with
 * `otp_expired`. Anything else (its limit on checks, an outage) is not the reader's code, and saying it was would have
 * them retype a right code into the same failure.
 */
export function codeCheckError(error: AuthError): "code" | "busy" {
  return error.code === "otp_expired" ? "code" : "busy";
}
