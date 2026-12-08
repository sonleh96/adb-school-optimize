/**
 * A public page beside the homepage (the method, the technical guide, about, privacy): the homepage's masthead and
 * footer around a heading, a lead and a column of reading. A page with sections lists them first, as links. Server
 * markup only.
 */
import type { ReactNode } from "react";

import { homeFonts } from "@/app/fonts";
import { HOME } from "@/lib/home/copy";

import { Masthead, SiteFooter } from "./Site";
import home from "@/app/home.module.css";
import styles from "@/app/pages.module.css";

interface ContentsItem {
  readonly id: string;
  readonly title: string;
  /** The section's number, for a page whose sections have one. */
  readonly number?: string;
}

export interface Contents {
  readonly label: string;
  /** Each section, and the sections inside it when the page is long enough to need them listed. */
  readonly items: readonly (ContentsItem & { readonly items?: readonly ContentsItem[] })[];
}

function ContentsLink({ item }: { item: ContentsItem }) {
  return (
    <a href={`#${item.id}`}>
      {item.number ? `${item.number} ` : null}
      {item.title}
    </a>
  );
}

export function PublicPage({
  eyebrow,
  title,
  lead,
  note,
  action,
  contents,
  current,
  children,
}: {
  eyebrow: string;
  title: string;
  lead: string;
  note?: string;
  /** What a reader can do with the page, such as download it, under the lead. */
  action?: ReactNode;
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
            {action ? <div className={styles.action}>{action}</div> : null}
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
                    <ContentsLink item={item} />
                    {item.items?.length ? (
                      <ol>
                        {item.items.map((inner) => (
                          <li key={inner.id}>
                            <ContentsLink item={inner} />
                          </li>
                        ))}
                      </ol>
                    ) : null}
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
