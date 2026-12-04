"use client";

import type { Method } from "@/lib/screening/copy/method";
import { dataOptions } from "@/lib/screening/data-options";
import { useScreeningRules } from "@/lib/screening/hooks";

import { useWorkspaceData, useWorkspaceStore } from "../WorkspaceProvider";
import base from "../screening.module.css";
import styles from "./method.module.css";

/**
 * The method details' choice of the data every list is read from: the updated data or the earlier paper's, with a
 * sentence on what differs. Only the method details show it, so the first screen stays as plain as it is. Choosing
 * the default leaves `data` out of the address; choosing the other puts its version there, so a link opens the same
 * list.
 */
export function DataChoice({ method }: { method: Method }) {
  const store = useWorkspaceStore();
  const chosen = useWorkspaceData();
  const versions = useScreeningRules().data?.input_versions;
  const options = dataOptions(versions);
  if (!options) return null;
  const words = method.data;
  const shown = chosen ?? options.find((o) => o.isDefault)?.version ?? null;
  const release = options.find((o) => o.release !== null)?.release ?? null;
  const earlier = options.find((o) => o.release === null)?.version ?? null;
  return (
    <section className={styles.data} aria-labelledby="screening-data-choice" data-region="data-choice">
      <span className={base.eyebrow} id="screening-data-choice">
        {words.label}
      </span>
      <div className={styles.tiles} role="group" aria-label={words.aria}>
        {options.map((o) => (
          <button
            key={o.version}
            type="button"
            className={`${styles.tile} ${styles.dataTile}`}
            data-version={o.version}
            aria-pressed={o.version === shown}
            onClick={() => store.setState({ data: o.version })}
          >
            <span className={styles.tileWords}>
              <span className={styles.tileName}>{words.option(o.version, o.release, o.isDefault)}</span>
              <span className={styles.tileSource}>{words.version(o.version)}</span>
            </span>
          </button>
        ))}
      </div>
      {release ? <p className={styles.dataDiffers}>{words.differs(release, earlier)}</p> : null}
    </section>
  );
}
