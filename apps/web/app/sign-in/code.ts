/** The cookie that carries the address from the first step to the second. Only `/sign-in` reads it. */
export const CODE_STEP_COOKIE = "sign_in_email";

/** As long as Supabase's code lasts, by default: an hour. */
export const CODE_STEP_SECONDS = 60 * 60;

/**
 * The code a person typed or pasted, as Supabase checks it, or null when it cannot be one. Supabase's codes are 6
 * digits by default and up to 10 by setting. A pasted code may carry spaces or a hyphen, as in `123 456`; anything
 * else, such as a letter, means it is not the code.
 */
export function codeFromInput(value: string): string | null {
  const digits = value.replace(/[\s-]/g, "");
  return /^\d{6,10}$/.test(digits) ? digits : null;
}
