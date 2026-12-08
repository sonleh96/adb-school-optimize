"use client";

import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { YOUR_SCHOOLS } from "@/lib/screening/copy/your-schools";
import {
  SENDER_FIELDS,
  SENDER_MAX,
  type Sender,
  type SenderField,
  type SenderProblem,
  checkSender,
  senderStore,
} from "@/lib/your-schools/sender";

import css from "./fill.module.css";

const { sender: SENDER } = YOUR_SCHOOLS;
const boxId = (field: SenderField) => `own-sender-${field}`;
const AUTOCOMPLETE = { name: "name", email: "email", organisation: "organization" } as const;
const NONE: ReadonlyMap<SenderField, SenderProblem> = new Map();

/**
 * "Who is sending this?": asked of a reader who sends a school to the research team, and of no one else. It is checked
 * as the school's form is: the problems above the boxes and beside each one, and the keyboard on the first. `onSend` gets
 * the three only once they are all there.
 */
export function SenderStep({
  heading,
  school,
  onSend,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
  school: string;
  onSend: (sender: Sender) => void;
}) {
  const store = senderStore();
  const typed = useSyncExternalStore(store.subscribe, store.snapshot);
  const [problems, setProblems] = useState(NONE);
  const [press, setPress] = useState(0);
  const toFocus = useRef<SenderField | undefined>(undefined);
  useEffect(() => {
    if (toFocus.current) document.getElementById(boxId(toFocus.current))?.focus();
    toFocus.current = undefined;
  }, [press]);
  const wrong = SENDER_FIELDS.filter((field) => problems.has(field));

  return (
    <form
      noValidate
      aria-labelledby="own-sender-title"
      data-region="sender"
      onSubmit={(event) => {
        event.preventDefault();
        const checked = checkSender(typed);
        if (checked.ok) return onSend(checked.sender);
        setProblems(checked.problems);
        toFocus.current = SENDER_FIELDS.find((field) => checked.problems.has(field));
        setPress((n) => n + 1);
      }}
    >
      <p className={css.kind}>{school}</p>
      <h2 id="own-sender-title" ref={heading} className={css.heading} tabIndex={-1}>
        {SENDER.title}
      </h2>
      <p className={css.lead}>{SENDER.why}</p>
      {wrong.length ? (
        <div className={css.summary} role="group" aria-labelledby="own-sender-errors" data-region="errors">
          <p id="own-sender-errors">{SENDER.errors(wrong.length)}</p>
          <ul>
            {wrong.map((field) => (
              <li key={field}>
                <a
                  href={`#${boxId(field)}`}
                  onClick={(event) => {
                    event.preventDefault();
                    document.getElementById(boxId(field))?.focus();
                  }}
                >
                  {SENDER.problem(field, problems.get(field)!)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {SENDER_FIELDS.map((field) => {
        const problem = problems.get(field);
        return (
          <div key={field} className={css.field} data-invalid={problem ? "" : undefined}>
            <label htmlFor={boxId(field)}>{SENDER.labels[field]}</label>
            <input
              id={boxId(field)}
              className={css.text}
              // Not type="email": a browser rewrites what such a box holds, an accented domain for one.
              type="text"
              inputMode={field === "email" ? "email" : undefined}
              autoCapitalize={field === "email" ? "none" : undefined}
              spellCheck={false}
              autoComplete={AUTOCOMPLETE[field]}
              maxLength={SENDER_MAX[field]}
              value={typed[field]}
              aria-required
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? `${boxId(field)}-error` : undefined}
              onChange={(event) => {
                store.set({ ...typed, [field]: event.target.value });
                if (problem) setProblems(new Map([...problems].filter(([other]) => other !== field)));
              }}
            />
            {problem ? (
              <span id={`${boxId(field)}-error`} className={css.error}>
                {SENDER.problem(field, problem)}
              </span>
            ) : null}
          </div>
        );
      })}
      <p className={css.why}>{SENDER.kept}</p>
      <div className={css.submit}>
        <button type="submit" className={css.primary}>
          {SENDER.send}
        </button>
      </div>
    </form>
  );
}
