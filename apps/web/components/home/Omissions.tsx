/**
 * The method page's leave-one-part-out chart: for each part of the score, a row of 20 squares, one for each of the
 * first 20 schools, filled for those that stayed in the first 20 when the part was left out and outlined for those
 * that did not, then the count in words. A screen reader hears each row as "Teacher housing: 12 of 20 stay" and skips
 * the squares. Every word comes from the copy (lib/home/pages.ts) and every figure from lib/home/omissions.generated.ts.
 * Server markup only, styled as the weights panel beside it.
 */
import { METHOD } from "@/lib/home/pages";

import styles from "@/app/home.module.css";

const { tested } = METHOD;

export function Omissions() {
  return (
    <div className={`${styles.panel} ${styles.keptPanel}`}>
      {tested.groups.map((group) => (
        <div key={group.group} className={styles.keptGroup}>
          <h3 id={`kept-${group.group}`} className={styles.panelTitle}>
            {group.title}
          </h3>
          <ul className={styles.keptList} aria-labelledby={`kept-${group.group}`}>
            {group.rows.map((row) => (
              <li key={row.id} className={styles.keptRow} data-omission={row.id}>
                <span className={styles.keptLabel}>
                  {row.label}
                  <span className={styles.srOnly}>:</span>
                </span>{" "}
                <span className={styles.keptCells} aria-hidden="true">
                  {Array.from({ length: row.of }, (_, i) => (
                    <span key={i} className={styles.keptCell} data-kept={i < row.kept ? "" : undefined} />
                  ))}
                </span>
                <span className={styles.keptCount}>
                  {tested.countOf(row.kept, row.of)}
                  <span className={styles.srOnly}> {tested.stay}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
