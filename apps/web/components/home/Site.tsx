/**
 * The parts the homepage and the public pages share: the masthead, the footer, the people to write to, the weights
 * panel, and text whose names stay on one line. Every word comes from the copy (lib/home/copy.ts, lib/home/pages.ts).
 * All of it is server markup with no script, so a page built from it ships only the framework's runtime.
 */
import type { ReactNode } from "react";

import { AdbLogo } from "@/components/AdbLogo";
import { HOME, KEEP_TOGETHER, MAIN_SHARES } from "@/lib/home/copy";
import { PUBLIC_LINKS, PUBLIC_PAGES } from "@/lib/home/pages";
import { LAYOUT } from "@/lib/screening/copy/words";

import styles from "@/app/home.module.css";

/** Where the homepage's links go in the tool: the list, its "Not in the list yet" tab, the guides and the charts. */
export const TOOL = {
  list: "/screening",
  queue: "/screening?view=queue",
  guides: "/screening?guide=start",
  explore: "/explore",
} as const;

/** Text whose names and grades stay on one line (`KEEP_TOGETHER`): `split` puts each one at an odd index. */
export function Unbroken({ text }: { text: string }) {
  return text.split(KEEP_TOGETHER).map((part, i) =>
    i % 2 === 0 ? (
      part
    ) : (
      <span key={i} className={styles.together}>
        {part}
      </span>
    )
  );
}

/** The people to write to, each with their full address as the link's text. */
export function People({ className }: { className: string }) {
  return (
    <ul className={className}>
      {HOME.contact.people.map((person) => (
        <li key={person.email}>
          {person.name}, <a href={`mailto:${person.email}`}>{person.email}</a>
        </li>
      ))}
    </ul>
  );
}

/** ADB's pages for the RISE-PNG project and the technical assistance that prepares it, each named in full. */
export function ProjectLinks({ className }: { className: string }) {
  return (
    <ul className={className}>
      {HOME.projects.links.map((link) => (
        <li key={link.href}>
          <a href={link.href}>{link.label}</a>
        </li>
      ))}
    </ul>
  );
}

/** The main method's weights as the bar draws them: school need, district context, then the four smaller parts. */
const SEGMENTS = (Object.entries(MAIN_SHARES) as [keyof typeof MAIN_SHARES, number][]).map(
  ([key, share]) => ({
    key,
    share,
    group: key === "N" || key === "A" ? key : "small",
  })
);

/** How much each part counts: the bar, then each part's share, name and line. */
export function Weights({ titleId }: { titleId?: string }) {
  return (
    <div className={styles.panel}>
      <h3 id={titleId} className={styles.panelTitle}>
        {HOME.method.weightsTitle}
      </h3>
      <div className={styles.shareBar} aria-hidden="true">
        {SEGMENTS.map((s) => (
          <span key={s.key} className={styles.segment} data-factor={s.group} style={{ flexGrow: s.share }} />
        ))}
      </div>
      <ul className={styles.shareList}>
        {HOME.method.weights.map((w) => (
          <li key={w.key} className={styles.shareItem} data-factor={w.key}>
            <span className={styles.shareValue}>{w.share}</span>{" "}
            <span className={styles.shareName}>{w.name}</span>{" "}
            <span className={styles.shareLine}>
              <Unbroken text={w.line} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The bar under the masthead, as on the US Climate Vulnerability Index's pages: the public pages, then the list. Privacy
 * is in the footer alone, so that the bar fits from 1180 px. */
const SITE_LINKS = [
  PUBLIC_PAGES.method,
  PUBLIC_PAGES.guide,
  { href: TOOL.explore, label: LAYOUT.explore },
  PUBLIC_PAGES.changes,
  PUBLIC_PAGES.about,
] as const;

/**
 * The masthead. On the homepage the brand is the page itself; on any other page it leads back to the homepage. Under
 * it, on a wide screen, the bar of pages with Open the list at its end; a narrower screen keeps the one button beside
 * the brand, and the footer lists the pages.
 */
export function Masthead({ home = false, current }: { home?: boolean; current?: string }) {
  const brand = (
    <>
      <AdbLogo className={styles.logo} label={LAYOUT.logoAria} />
      <p className={styles.mastName}>{LAYOUT.productName}</p>
      <p className={styles.mastSub}>{LAYOUT.productSub}</p>
    </>
  );
  return (
    <header className={styles.masthead}>
      <div className={`${styles.wrap} ${styles.mastInner}`}>
        {home ? (
          brand
        ) : (
          // eslint-disable-next-line @next/next/no-html-link-for-pages -- <Link> brings client script these pages do not need.
          <a className={styles.mastHome} href="/">
            {brand}
          </a>
        )}
        <a className={`${styles.button} ${styles.primary} ${styles.mastButton}`} href={TOOL.list}>
          {HOME.open}
        </a>
      </div>
      <nav className={styles.siteNav} aria-label={HOME.siteNav}>
        <div className={`${styles.wrap} ${styles.siteNavInner}`}>
          <ul>
            {SITE_LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href} aria-current={link.href === current ? "page" : undefined}>
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
          <a className={styles.siteNavOpen} href={TOOL.list}>
            {HOME.open}
          </a>
        </div>
      </nav>
    </header>
  );
}

/** The footer: the brand, the links into the tool and to the public pages, and the people to write to. */
export function SiteFooter({ children }: { children?: ReactNode }) {
  const toolLinks = [
    [HOME.footer.links.open, TOOL.list],
    [HOME.footer.links.explore, TOOL.explore],
    [HOME.footer.links.queue, TOOL.queue],
    [HOME.footer.links.guides, TOOL.guides],
  ] as const;
  return (
    <footer className={styles.footer}>
      <div className={`${styles.wrap} ${styles.footGrid}`}>
        <div className={styles.footBrand}>
          <span className={styles.plate}>
            <AdbLogo className={styles.footLogo} label={LAYOUT.logoAria} />
          </span>
          <div>
            <p className={styles.footName}>{LAYOUT.productName}</p>
            <p className={styles.footSub}>{LAYOUT.productSub}</p>
          </div>
        </div>
        <nav className={styles.footNav} aria-label={HOME.footer.navLabel}>
          <ul>
            {toolLinks.map(([label, href]) => (
              <li key={href}>
                <a href={href}>{label}</a>
              </li>
            ))}
            {PUBLIC_LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.footContact}>
          <p className={styles.footContactTitle}>{HOME.footer.contactTitle}</p>
          <People className={styles.footPeople} />
        </div>
      </div>
      {children ? <div className={styles.wrap}>{children}</div> : null}
    </footer>
  );
}
