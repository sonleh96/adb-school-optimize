/**
 * A public page beside the homepage (the method, about, privacy): the homepage's masthead and footer around a
 * heading, a lead and a column of reading. A page with sections lists them first, as links. Server markup only.
 */
import type { ReactNode } from "react";

import { homeFonts } from "@/app/fonts";
import { HOME } from "@/lib/home/copy";

import { Masthead, SiteFooter } from "./Site";
import home from "@/app/home.module.css";
import styles from "@/app/pages.module.css";

export interface Contents {
  readonly label: string;
  readonly items: readonly { readonly id: string; readonly title: string }[];
}

export function PublicPage({
  eyebrow,
  title,
  lead,
  note,
  contents,
  current,
  children,
}: {
  eyebrow: string;
  title: string;
  lead: string;
  note?: string;
  contents?: Contents;
  /** The page's own address, so the bar under the masthead marks it. */
  current: string;
  children: ReactNode;
}) {
  return (
    <div className={`${homeFonts} ${home.page}`}>
      <a className={home.skip} href="#main">
        {HOME.skip}
      </a>
      <Masthead current={current} />
      <main id="main" tabIndex={-1} className={home.main}>
        <header className={styles.head}>
          <div className={home.wrap}>
            <p className={`${home.eyebrow} ${styles.headEyebrow}`}>{eyebrow}</p>
            <h1 className={styles.title}>{title}</h1>
            <p className={styles.lead}>{lead}</p>
            {note ? <p className={styles.note}>{note}</p> : null}
          </div>
        </header>
        <div className={`${home.wrap} ${styles.layout}`} data-contents={contents ? "" : undefined}>
          {contents ? (
            <nav className={styles.contents} aria-labelledby="page-contents">
              <h2 id="page-contents" className={home.panelTitle}>
                {contents.label}
              </h2>
              <ol>
                {contents.items.map((item) => (
                  <li key={item.id}>
                    <a href={`#${item.id}`}>{item.title}</a>
                  </li>
                ))}
              </ol>
            </nav>
          ) : null}
          <article className={styles.article}>{children}</article>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

/** One section of a page: its heading, then its paragraphs and whatever else it holds. */
export function Section({
  id,
  title,
  paragraphs = [],
  children,
}: {
  id: string;
  title: string;
  paragraphs?: readonly string[];
  children?: ReactNode;
}) {
  return (
    <section id={id} className={styles.section} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={styles.sectionTitle}>
        {title}
      </h2>
      {paragraphs.map((text) => (
        <p key={text} className={styles.text}>
          {text}
        </p>
      ))}
      {children}
    </section>
  );
}

/** Terms and what each means, as a definition list. */
export function Definitions({
  title,
  items,
}: {
  title: string;
  items: readonly { readonly term: string; readonly text: string }[];
}) {
  return (
    <div className={styles.definitions}>
      <h3 className={styles.subTitle}>{title}</h3>
      <dl>
        {items.map((item) => (
          <div key={item.term}>
            <dt>{item.term}</dt>
            <dd>{item.text}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
