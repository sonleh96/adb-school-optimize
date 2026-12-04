import type { Metadata } from "next";

import { PublicPage } from "@/components/home/PublicPage";
import { CHANGES, longDate } from "@/lib/home/changes";
import { PUBLIC_PAGES } from "@/lib/home/pages";

import styles from "../pages.module.css";

// Built once, from the copy alone, as the method page is.
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: CHANGES.meta.title,
  description: CHANGES.meta.description,
};

export default function ChangesPage() {
  return (
    <PublicPage
      current={PUBLIC_PAGES.changes.href}
      eyebrow={CHANGES.eyebrow}
      title={CHANGES.title}
      lead={CHANGES.lead}
      note={CHANGES.note}
    >
      <ol className={styles.changes} role="list" aria-label={CHANGES.listLabel}>
        {CHANGES.entries.map((entry) => (
          <li key={`${entry.date} ${entry.title}`} className={styles.change}>
            {/* The title comes first, so a reader who moves from heading to heading hears it before the date; the
                styles show the date and the mark above it. */}
            <h2 className={styles.changeTitle}>{entry.title}</h2>
            <p className={styles.changeHead}>
              <time dateTime={entry.date}>{longDate(entry.date)}</time>
              <span className={styles.badge} data-moves={entry.moves ? "" : undefined}>
                {entry.moves ? CHANGES.moves : CHANGES.same}
              </span>
            </p>
            <p className={styles.text}>{entry.text}</p>
            {entry.coverage ? (
              <table className={styles.coverage}>
                <caption>{entry.coverage.title}</caption>
                <thead>
                  <tr>
                    <th scope="col">{CHANGES.inputHeader}</th>
                    <th scope="col">{CHANGES.countHeader}</th>
                  </tr>
                </thead>
                <tbody>
                  {entry.coverage.rows.map((row) => (
                    <tr key={row.input}>
                      <th scope="row">{row.input}</th>
                      <td>{CHANGES.countOf(row.count, entry.coverage!.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {entry.coverage ? <p className={styles.text}>{entry.coverage.note}</p> : null}
          </li>
        ))}
      </ol>
    </PublicPage>
  );
}
