"use client";

import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { YOUR_SCHOOLS } from "@/lib/screening/copy/your-schools";
import { LIMITS } from "@/lib/your-schools/limits";
import { openMail } from "@/lib/your-schools/send";
import {
  SENDER_FIELDS,
  type Sender,
  type SenderField,
  type SenderProblem,
  checkSender,
  senderStore,
} from "@/lib/your-schools/sender";
import type { Sending } from "@/lib/your-schools/submit";

import css from "./fill.module.css";

const { sender: SENDER } = YOUR_SCHOOLS;
const boxId = (field: SenderField) => `own-sender-${field}`;
const AUTOCOMPLETE = { name: "name", email: "email", organisation: "organization" } as const;
const NONE: ReadonlyMap<SenderField, SenderProblem> = new Map();

/**
 * "Who is sending this?": asked of a reader who sends a school to the research team, and of no one else. It is checked
 * as the school's form is: the problems above the boxes and beside each one, and the keyboard on the first. Send, and the
 * email offered when it does not work, take the three only once they are all there.
 */
export function SenderStep({
  heading,
  school,
  state,
  onSend,
  mailFor,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
  school: string;
  /** On its way, or why it was not sent; null before the first Send. */
  state: Sending | null;
  onSend: (sender: Sender) => void;
  mailFor: (sender: Sender) => { href: string; copy: string | null };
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
  const busy = state === "sending";
  const notSent = state === "sending" ? null : state;
  /** Hands over the three when they are right, and shows what is wrong when they are not. */
  const withSender = (then: (sender: Sender) => void) => {
    if (busy) return;
    const checked = checkSender(typed);
    if (checked.ok) return then(checked.sender);
    setProblems(checked.problems);
    toFocus.current = SENDER_FIELDS.find((field) => checked.problems.has(field));
    setPress((n) => n + 1);
  };
  // An email too long for a link: the text to copy, and the short email to paste it into.
  const [paste, setPaste] = useState<{ href: string; copy: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const wrong = SENDER_FIELDS.filter((field) => problems.has(field));

  return (
    <form
      noValidate
      aria-labelledby="own-sender-title"
      data-region="sender"
      onSubmit={(event) => {
        event.preventDefault();
        setPaste(null);
        withSender(onSend);
      }}
    >
      <p className={css.kind}>{school}</p>
      <h2 id="own-sender-title" ref={heading} className={css.heading} tabIndex={-1}>
        {SENDER.title}
      </h2>
      <p className={css.lead}>{SENDER.lead}</p>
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
              maxLength={2 * LIMITS[field]}
              value={typed[field]}
              aria-required
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? `${boxId(field)}-error` : undefined}
              onChange={(event) => {
                store.set({ ...typed, [field]: event.target.value });
                setPaste(null);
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
      <p className={css.what}>
        {SENDER.what} {/* A new tab, so that nothing typed here is left behind. */}
        <a href="/privacy#submissions" target="_blank" rel="noopener">
          {SENDER.privacy}
        </a>
      </p>
      <div role="alert">
        {notSent ? (
          <div className={css.summary} data-region="not-sent" data-why={notSent.why}>
            <p>{SENDER.notSent(notSent)}</p>
            <span>{SENDER.why(notSent)}</span>
          </div>
        ) : null}
      </div>
      <div className={css.submit}>
        {/* Still in reach while it sends, so the keyboard stays; a press does nothing until there is an answer. */}
        <button type="submit" className={css.primary} aria-disabled={busy || undefined}>
          {busy ? SENDER.sending : notSent ? SENDER.again : SENDER.send}
        </button>
      </div>
      {notSent && notSent.why !== "listed" ? (
        <button
          type="button"
          className={`${css.secondary} ${css.wide}`}
          onClick={() =>
            withSender((sender) => {
              const mail = mailFor(sender);
              if (mail.copy === null) return openMail(mail.href);
              setCopied(null);
              setPaste({ href: mail.href, copy: mail.copy });
            })
          }
        >
          {SENDER.byEmail}
        </button>
      ) : null}
      {paste ? (
        <div className={css.field} data-region="paste">
          <p role="status">{SENDER.copyFirst}</p>
          <label htmlFor="own-paste">{SENDER.details}</label>
          <textarea id="own-paste" className={css.text} rows={6} readOnly value={paste.copy} />
          <div className={css.actions}>
            <button
              type="button"
              className={css.secondary}
              onClick={() =>
                // Missing on a plain http address, and refused when the browser says so.
                Promise.resolve()
                  .then(() => navigator.clipboard.writeText(paste.copy))
                  .then(
                    () => setCopied(SENDER.copied),
                    () => setCopied(SENDER.copyByHand)
                  )
              }
            >
              {SENDER.copy}
            </button>
            <button type="button" className={css.secondary} onClick={() => openMail(paste.href)}>
              {SENDER.openEmail}
            </button>
          </div>
          <p role="status">{copied}</p>
        </div>
      ) : null}
    </form>
  );
}
