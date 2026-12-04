"use client";

/**
 * "Questions people ask", the first section of Help's list: the objections an official raises in a meeting, each a
 * question that opens to a short answer. One answer shows at a time, and the first shows each time Help opens, so
 * Help's own choices stay in reach below it. An answer's way on (How this works, the schools not in the list yet, the
 * public page of changes) closes Help as any choice does.
 */
import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";

import { ASKED } from "@/lib/screening/copy/asked";

import { useWorkspace } from "../WorkspaceProvider";
import { useLayerStore } from "../guide/GuidanceProvider";
import styles from "./help.module.css";

type Act = (fn: () => void) => () => void;

/** `queue` is how many records wait to be verified; with none, the way to them is left out, as it would show nothing. */
export default function Questions({ act, queue }: { act: Act; queue?: number }) {
  const store = useLayerStore();
  const ws = useWorkspace();
  const [open, setOpen] = useState<string | null>(ASKED.questions[0]?.id ?? null);
  const base = useId();
  const head = `${base}-head`;
  return (
    <section className={styles.asked} aria-labelledby={head} data-region="questions">
      <h2 id={head} className={styles.askedHead}>
        {ASKED.heading}
      </h2>
      {ASKED.questions.map((item) => {
        const shown = open === item.id;
        const answer = `${base}-${item.id}`;
        const go = item.go?.kind === "queue" && queue === 0 ? undefined : item.go;
        return (
          <div key={item.id} className={styles.ask} data-question={item.id} data-open={shown || undefined}>
            <button
              type="button"
              className={styles.askButton}
              aria-expanded={shown}
              aria-controls={shown ? answer : undefined}
              onClick={() => setOpen(shown ? null : item.id)}
            >
              <ChevronRight size={13} aria-hidden />
              <span>{item.question}</span>
            </button>
            {shown ? (
              <div id={answer} className={styles.answer}>
                <p>{item.answer.join(" ")}</p>
                {go?.kind === "link" ? (
                  <a className={styles.link} href={go.href}>
                    {go.label}
                  </a>
                ) : go ? (
                  <button
                    type="button"
                    className={styles.link}
                    onClick={act(() =>
                      go.kind === "how"
                        ? store.dispatch({ type: "page", page: "how" })
                        : ws.setState({ view: "queue" })
                    )}
                  >
                    {go.label}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
