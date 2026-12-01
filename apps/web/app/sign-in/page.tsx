import { cookies } from "next/headers";

import { AdbLogo } from "@/components/AdbLogo";
import { getAuthConfig, isAllowedEmail, isAuthRequired, safeNextPath } from "@/lib/auth";
import { PUBLIC_LINKS } from "@/lib/home/pages";
import { SIGN_IN } from "@/lib/screening/copy/sign-in";
import { LAYOUT } from "@/lib/screening/copy/words";
import { requestCode, verifyCode } from "@/app/sign-in/actions";

import { CODE_STEP_COOKIE } from "./code";
import { SubmitButton } from "./SubmitButton";
import styles from "./sign-in.module.css";

// Every word on this page comes from the copy system: the product's name, its line and the logo's label are
// `LAYOUT`'s, and the rest are `SIGN_IN`'s.
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);
  const error =
    typeof params.error === "string" && Object.hasOwn(SIGN_IN.errors, params.error)
      ? SIGN_IN.errors[params.error as keyof typeof SIGN_IN.errors]
      : null;
  const configured = Boolean(getAuthConfig()) && isAuthRequired();

  // The address the first step kept. The code step shows only with one, so a stale `step=code` falls back to the
  // first step instead of asking for a code that went nowhere.
  const kept = (await cookies()).get(CODE_STEP_COOKIE)?.value ?? "";
  const email = isAllowedEmail(kept) ? kept : "";
  const codeStep = configured && params.step === "code" && email !== "";

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="sign-in-title">
        <div className={styles.brand}>
          <AdbLogo className={styles.logo} label={LAYOUT.logoAria} />
          <p className={styles.name}>{LAYOUT.productName}</p>
          <p className={styles.sub}>{LAYOUT.productSub}</p>
        </div>
        <h1 id="sign-in-title" className={styles.title}>
          {SIGN_IN.title}
        </h1>
        {codeStep ? (
          <p className={`${styles.note} ${styles.sent}`} role="status">
            {params.again === "1" ? SIGN_IN.alreadySent(email) : SIGN_IN.sent(email)}
          </p>
        ) : (
          <p className={styles.lead}>{SIGN_IN.lead}</p>
        )}
        {error ? (
          <p className={`${styles.note} ${styles.error}`} role="alert">
            {error}
          </p>
        ) : null}
        {codeStep ? (
          <>
            <form action={verifyCode} className={styles.form}>
              <input type="hidden" name="next" value={next} />
              <input type="hidden" name="email" value={email} />
              <label htmlFor="code">{SIGN_IN.codeLabel}</label>
              <input
                id="code"
                name="code"
                className={styles.code}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={12}
                required
                autoFocus
              />
              <SubmitButton label={SIGN_IN.codeButton} pendingLabel={SIGN_IN.checking} />
            </form>
            <a className={styles.restart} href={`/sign-in?next=${encodeURIComponent(next)}`}>
              {SIGN_IN.restart}
            </a>
          </>
        ) : (
          <form action={requestCode} className={styles.form}>
            <input type="hidden" name="next" value={next} />
            <label htmlFor="email">{SIGN_IN.emailLabel}</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              defaultValue={email}
              required
              disabled={!configured}
            />
            <SubmitButton label={SIGN_IN.button} pendingLabel={SIGN_IN.sending} disabled={!configured} />
          </form>
        )}
        {!configured ? <p className={styles.hint}>{SIGN_IN.unavailable}</p> : null}
      </section>
      <nav className={styles.more} aria-label={SIGN_IN.moreLabel}>
        <ul>
          {PUBLIC_LINKS.map((link) => (
            <li key={link.href}>
              <a href={link.href}>{link.label}</a>
            </li>
          ))}
        </ul>
      </nav>
    </main>
  );
}
