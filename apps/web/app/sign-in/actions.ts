"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { getAuthConfig, isAllowedEmail, safeNextPath } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabaseServer";

import { CODE_STEP_COOKIE, CODE_STEP_SECONDS, codeFromInput } from "./code";

const back = (query: string, next: string) => `/sign-in?${query}&next=${encodeURIComponent(next)}`;

/**
 * Supabase refuses a second email to one address within a minute, with this code and a message naming the seconds
 * left. The first email's code still works then, so the page goes on to the code step. The project-wide hourly cap
 * answers with the same code and no seconds, and nothing was sent, so that one is a delivery error.
 */
function isResendTooSoon(error: { code?: string; message: string }): boolean {
  return error.code === "over_email_send_rate_limit" && /\bafter \d+ seconds?\b/.test(error.message);
}

/** The first step: email a code to an allowlisted address, then show the code step. */
export async function requestCode(formData: FormData) {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const next = safeNextPath(String(formData.get("next") ?? ""));
  if (!isAllowedEmail(email)) redirect(back("error=allowlist", next));

  const supabase = await createSupabaseServerClient();
  if (!getAuthConfig() || !supabase) redirect(back("error=configuration", next));

  // The redirect only matters to an email template that still sends a link, as before the code templates are set.
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol = requestHeaders.get("x-forwarded-proto") ?? "http";
  const siteUrl = process.env.AUTH_SITE_URL?.replace(/\/$/, "") ?? (host ? `${protocol}://${host}` : null);

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: siteUrl ? { emailRedirectTo: `${siteUrl}/auth/callback?next=${encodeURIComponent(next)}` } : {},
  });
  const tooSoon = error ? isResendTooSoon(error) : false;
  if (error && !tooSoon) redirect(back("error=delivery", next));

  // The address rides in a cookie only this page reads, not in the address bar, where it would reach the history
  // and the logs. It lasts as long as the code does.
  (await cookies()).set(CODE_STEP_COOKIE, email, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/sign-in",
    maxAge: CODE_STEP_SECONDS,
  });
  redirect(back(tooSoon ? "step=code&again=1" : "step=code", next));
}

/** The second step: check the code for the address the first step kept, then go where the person was going. */
export async function verifyCode(formData: FormData) {
  const next = safeNextPath(String(formData.get("next") ?? ""));
  const cookieStore = await cookies();
  const email = cookieStore.get(CODE_STEP_COOKIE)?.value ?? "";
  if (!isAllowedEmail(email)) redirect(back("error=restart", next));

  const token = codeFromInput(String(formData.get("code") ?? ""));
  if (!token) redirect(back("step=code&error=code", next));

  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect(back("error=configuration", next));

  // `email` covers both emails Supabase sends: "Confirm signup" on a first sign-in and "Magic link" after that.
  const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error) redirect(back("step=code&error=code", next));

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isAllowedEmail(user.email)) {
    await supabase.auth.signOut();
    redirect(back("error=allowlist", next));
  }

  cookieStore.delete({ name: CODE_STEP_COOKIE, path: "/sign-in" });
  redirect(next);
}
