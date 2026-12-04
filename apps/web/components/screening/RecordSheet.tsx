"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useId, useState } from "react";

import type { BoundCopy, CopySchool } from "@/lib/screening/copy";
import {
  CARD_ACTIONS,
  RECORD_CHECK_TO,
  RECORD_REASONS,
  type RecordReason,
} from "@/lib/screening/copy/card-actions";
import { knownReasons, recordCheckHref } from "@/lib/screening/workspace/record-check";

import type { DataVersion } from "./CardActions";
import sheet from "./export/export.module.css";
import css from "./card-actions.module.css";

/**
 * "Is this record wrong?": what looks wrong, as a few choices, and a link that opens the reader's own email with the
 * school, the data and the day filled in. On a record to verify, the choices its record already shows start ticked.
 */
export function RecordSheet({
  copy,
  school,
  name,
  data,
  layer,
  onClose,
}: {
  copy: BoundCopy;
  school: CopySchool;
  name: string;
  data: DataVersion;
  layer: HTMLElement | null;
  onClose: () => void;
}) {
  const queued = school.cohort === "queue";
  const known = queued ? knownReasons(school.gate_failures) : [];
  const [reasons, setReasons] = useState<readonly RecordReason[]>(known);
  const [day] = useState(() => copy.formatDay(new Date()));
  const lede = useId();
  const href = recordCheckHref({
    name,
    id: school.id,
    version: data.version,
    day,
    shows: queued ? copy.missingLabels(school) : [],
    reasons,
  });
  const toggle = (reason: RecordReason, on: boolean) =>
    setReasons((current) => (on ? [...current, reason] : current.filter((r) => r !== reason)));
  return (
    <Dialog.Root open onOpenChange={(open) => (open ? null : onClose())}>
      <Dialog.Portal container={layer}>
        <Dialog.Overlay className={sheet.scrim} />
        <Dialog.Content
          className={`${sheet.sheet} ${css.sheet}`}
          data-region="record-sheet"
          aria-describedby={lede}
          // Escape closes the sheet only, not the school card behind it.
          onKeyDown={(event) => {
            if (event.key === "Escape") event.stopPropagation();
          }}
        >
          <div className={sheet.scroll}>
            <div className={sheet.top}>
              <span />
              <Dialog.Close asChild>
                <button
                  type="button"
                  className={sheet.closeButton}
                  aria-label={copy.HELP.close}
                  title={copy.HELP.close}
                >
                  <X size={16} aria-hidden />
                </button>
              </Dialog.Close>
            </div>
            <Dialog.Title className={sheet.title}>{CARD_ACTIONS.report}</Dialog.Title>
            <Dialog.Description id={lede} className={sheet.lede}>
              {CARD_ACTIONS.sheetLead(name)}
            </Dialog.Description>
            <fieldset className={css.choices}>
              <legend>{CARD_ACTIONS.choose}</legend>
              {known.length ? <p className={css.known}>{CARD_ACTIONS.sheetKnown}</p> : null}
              {RECORD_REASONS.map((reason) => (
                <label key={reason} className={css.choice}>
                  <input
                    type="checkbox"
                    name="reason"
                    value={reason}
                    checked={reasons.includes(reason)}
                    onChange={(event) => toggle(reason, event.target.checked)}
                  />
                  <span>{CARD_ACTIONS.reasons[reason]}</span>
                </label>
              ))}
            </fieldset>
            <p className={css.known}>{CARD_ACTIONS.whatToWrite}</p>
            <p className={css.known} data-region="record-to">
              {CARD_ACTIONS.sendsTo(RECORD_CHECK_TO)}
            </p>
            <p className={css.known}>{CARD_ACTIONS.nothingSent}</p>
          </div>
          <div className={`${sheet.foot} ${css.foot}`}>
            <span className={sheet.spacer} />
            <Dialog.Close asChild>
              <button type="button" className={`${sheet.quietButton} ${css.button}`}>
                {CARD_ACTIONS.cancel}
              </button>
            </Dialog.Close>
            <a className={`${sheet.primary} ${css.button} ${css.mail}`} href={href} data-region="record-mail">
              {CARD_ACTIONS.openEmail}
            </a>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
