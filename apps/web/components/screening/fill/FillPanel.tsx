"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import type { BoundCopy } from "@/lib/screening/copy";
import { formatDay } from "@/lib/screening/copy/format";
import { type Reached, YOUR_SCHOOLS } from "@/lib/screening/copy/your-schools";
import { useScreeningInputs, useScreeningResults, useScreeningRules } from "@/lib/screening/hooks";
import { saveFile } from "@/lib/screening/method/export";
import { PRIMARY_RULE } from "@/lib/screening/rule-pair";
import type { RuleId, SchoolKey } from "@/lib/screening/types";
import { isoDay } from "@/lib/screening/workspace/csv";
import { NEW_DRAFT, draftsStore } from "@/lib/your-schools/drafts";
import { type Draft, FORM_FIELDS, type FormSchool, draftFor } from "@/lib/your-schools/form";
import { type OwnSchool, type Study, readStudy, standingsOf } from "@/lib/your-schools/ranks";
import { ownSchoolLink, ownSchoolsCsv } from "@/lib/your-schools/send";
import { checkSender, senderStore } from "@/lib/your-schools/sender";
import { ownSchoolsStore, sameEntry } from "@/lib/your-schools/store";
import { sendSchool, sendings } from "@/lib/your-schools/submit";

import { useActed } from "../guide/GuidanceProvider";
import base from "../screening.module.css";
import { useWorkspaceState, useWorkspaceStore } from "../WorkspaceProvider";
import { ResultView } from "./ResultView";
import { SchoolForm } from "./SchoolForm";
import { SenderStep } from "./SenderStep";
import { FillFrame } from "./slot";
import { StartView } from "./StartView";
import css from "./fill.module.css";

const { start: START, kept: KEPT, result: RESULT, sender: SENDER } = YOUR_SCHOOLS;

/** A name no other school has: the time and a random part, since `randomUUID` is missing on a plain http address. */
const newId = () => `new-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * The main method's list and every school's stored inputs, whatever rule the screen shows. The workspace has read them
 * already, so they come from its cache. Once they have made a study, the panel keeps showing one: a read that does not
 * work, or two reads either side of a data release, leaves the last study in place, and with it what is being typed.
 */
function useStudy() {
  const rules = useScreeningRules();
  const results = useScreeningResults({ rule: PRIMARY_RULE as RuleId });
  const inputs = useScreeningInputs(true, {}, results.data?.run.input_version);
  const latest = useMemo(
    () =>
      rules.data && results.data && inputs.data && !results.isPlaceholderData
        ? readStudy(rules.data, results.data, inputs.data)
        : null,
    [rules.data, results.data, results.isPlaceholderData, inputs.data]
  );
  const [kept, setKept] = useState<Study | null>(null);
  if (latest && latest !== kept) setKept(latest);
  const pending = rules.isPending || results.isPending || inputs.isPending;
  return {
    study: latest ?? kept,
    failed: !!(rules.error || results.error || inputs.error) || !pending,
    retry: () => {
      void rules.refetch();
      void results.refetch();
      void inputs.refetch();
    },
  };
}

/** The panel's props, and what each view of it needs from the reader's two stores. */
interface PanelProps {
  copy: BoundCopy;
  docked: boolean;
  narrow: boolean;
  onNotify: (message: string) => void;
}

/**
 * The panel that completes or adds a school, in the school card's slot. One thing at a time: the choice of a school with
 * the reader's own under it; or one school, as its form or its ranks. A study school is the workspace's chosen school, so
 * its mark has the ring and the map frames it as for a card. Nothing here reaches the study's list, map or files.
 */
export function FillPanel(props: PanelProps) {
  const { copy, docked } = props;
  const { study, failed, retry } = useStudy();
  if (study) return <StudyPanel {...props} study={study} />;
  return (
    <FillFrame copy={copy} docked={docked} label={YOUR_SCHOOLS.title}>
      {failed ? (
        <div className={base.fullState} role="alert">
          <p>{copy.LAYOUT.loadFailed}</p>
          <button type="button" className={base.retryButton} onClick={retry}>
            {copy.LAYOUT.retry}
          </button>
        </div>
      ) : (
        <p className={base.state} role="status">
          {copy.LAYOUT.loading}
        </p>
      )}
    </FillFrame>
  );
}

function StudyPanel({ copy, docked, narrow, onNotify, study }: PanelProps & { study: Study }) {
  const store = useWorkspaceStore();
  const { fill, school: chosen, pane } = useWorkspaceState();
  const ownStore = ownSchoolsStore();
  const { schools: own, kept } = useSyncExternalStore(ownStore.subscribe, ownStore.snapshot);
  const drafts = draftsStore();
  const { unfinished, added } = useSyncExternalStore(drafts.subscribe, drafts.snapshot);
  const standings = useMemo(() => standingsOf(study, own), [study, own]);
  const [notice, setNotice] = useState<{ text: string; undo: readonly OwnSchool[] } | null>(null);

  const toStart = () => store.setState({ school: null, fill: "open" });
  const openStudy = (id: string) => store.setState({ school: id as SchoolKey, fill: "open" });
  const openAdded = (id: string | null) => {
    drafts.showAdded(id);
    store.setState({ school: null, fill: "new" });
  };
  /** The step that asks who is sending lies over the ranks of the school the panel is on. */
  const setSending = (sending: boolean) =>
    store.setState({ fill: sending ? "send" : chosen ? "open" : "new" });
  /** Another school's own card, on the map screen. */
  const openCard = (id: string) => store.setState({ school: id as SchoolKey, fill: null });
  const save = (school: OwnSchool, draft: string) => {
    const got = standingsOf(study, [...own.filter((s) => s.id !== school.id), school]).get(school.id);
    const before = own.find((s) => s.id === school.id);
    ownStore.save(school);
    if (!before || !sameEntry(before, school)) sendings.forget(school.id);
    drafts.drop(draft);
    if (school.kind === "new") drafts.showAdded(school.id);
    setNotice(typeof got === "object" ? { text: RESULT.said(school.name, got.rank), undo: [] } : null);
  };
  const remove = (gone: readonly OwnSchool[], words: (sent: Reached) => string) => {
    const text = words(
      gone.some((s) => s.sent) ? "yes" : gone.some((s) => sendings.mayHaveArrived(s.id)) ? "maybe" : "no"
    );
    ownStore.remove(gone.map((s) => s.id));
    gone.forEach((s) => {
      drafts.drop(s.id);
      sendings.forget(s.id);
    });
    // With no school left there is nothing to send, so who would have sent it goes too.
    if (own.every((s) => gone.includes(s))) senderStore().clear();
    setNotice({ text, undo: gone });
    toStart();
  };
  const download = () => {
    const now = new Date();
    const sender = checkSender(senderStore().snapshot());
    saveFile(
      ownSchoolsCsv(own, study, standings, formatDay(now), sender.ok ? sender.sender : null),
      YOUR_SCHOOLS.file.name(isoDay(now)),
      "text/csv"
    );
    setNotice({ text: RESULT.downloaded, undo: [] });
  };

  // Which school the panel is on. The chosen school comes first: a mark pressed while a new school is being added.
  const record = chosen ? study.queue.get(chosen) : undefined;
  const saved = own.find((s) => s.id === (chosen ?? (fill === "open" ? null : added))) ?? null;
  const on: FormSchool | null = record
    ? { kind: "study", record, saved }
    : !chosen && fill !== "open"
      ? { kind: "new", saved: saved?.kind === "new" ? saved : null }
      : null;
  // An added school another tab has removed keeps its place here while this tab holds something typed for it: the form
  // goes on, and saving it adds the school again. With nothing typed there is nothing left to show.
  const orphan = on?.kind === "new" && !on.saved && added !== null;
  const typedFor = orphan && unfinished.some((item) => item.id === added);
  const onId = on
    ? on.kind === "study"
      ? on.record.id
      : (on.saved?.id ?? (typedFor ? added : NEW_DRAFT))
    : null;
  useEffect(() => {
    if (orphan && !typedFor) {
      drafts.showAdded(null);
      store.setState({ school: null, fill: "open" });
    }
  }, [orphan, typedFor, drafts, store]);

  return (
    <FillFrame
      copy={copy}
      docked={docked}
      label={YOUR_SCHOOLS.title}
      back={
        fill === "send"
          ? { label: SENDER.back, onClick: () => setSending(false) }
          : on || chosen
            ? { label: START.back, onClick: toStart }
            : undefined
      }
      foot={YOUR_SCHOOLS.caveat}
    >
      <div className={css.body}>
        {/* Always in the panel, so a screen reader hears each change. Only a removal, which has a way back, shows on
            screen: a rank is there to read, and the browser shows a download itself. */}
        <div className={notice?.undo.length && !on ? css.notice : css.srOnly}>
          <p role="status">{notice?.text}</p>
          {notice?.undo.length && !on ? (
            <button
              type="button"
              className={css.quiet}
              autoFocus
              onClick={() => {
                notice.undo.forEach(ownStore.save);
                setNotice({ text: RESULT.restored, undo: [] });
              }}
            >
              {RESULT.undo}
            </button>
          ) : null}
        </div>
        {!kept ? <p className={css.warning}>{RESULT.notKept}</p> : null}
        {on && onId ? (
          <OneSchool
            key={onId}
            id={onId}
            school={on}
            study={study}
            own={own}
            standings={standings}
            sending={fill === "send"}
            onSending={setSending}
            onSave={(school) => save(school, onId)}
            onRemove={(school) => remove([school], (sent) => RESULT.removed(school.name, sent))}
            onSent={(at) => setNotice({ text: RESULT.sentOn(formatDay(new Date(at))), undo: [] })}
            onOpenCard={openCard}
            onOpenOwn={(school) => (school.kind === "study" ? openStudy(school.id) : openAdded(school.id))}
            onNotify={onNotify}
          />
        ) : chosen ? (
          // Another rule holds this school back, and the main method does not: there is nothing to complete.
          <p className={css.warning} data-region="fill-nothing">
            {START.nothing}
          </p>
        ) : (
          <StartView
            study={study}
            own={own}
            standings={standings}
            unfinished={unfinished}
            where={!docked ? "list" : narrow && pane === "list" ? "here" : "map"}
            undoing={!!notice?.undo.length}
            onOpenStudy={openStudy}
            onOpenAdded={openAdded}
            onOpenCard={openCard}
            onDiscard={drafts.drop}
            onRemove={(school) => remove([school], (sent) => RESULT.removed(school.name, sent))}
            onRemoveAll={() => remove(own, (sent) => RESULT.removedAll(own.length, sent))}
            onDownload={download}
          />
        )}
      </div>
    </FillFrame>
  );
}

const sameDraft = (a: Draft, b: Draft) => FORM_FIELDS.every((field) => a[field] === b[field]);

/**
 * One school: an offer to go on with what was typed before, its form, or its ranks. The form keeps the record it opened
 * on, so data that arrives while it is open changes no box under the reader. What they type is kept as they type it.
 */
function OneSchool({
  id,
  school,
  study,
  own,
  standings,
  sending,
  onSending,
  onSave,
  onRemove,
  onSent,
  onOpenCard,
  onOpenOwn,
  onNotify,
}: {
  id: string;
  school: FormSchool;
  study: Study;
  own: readonly OwnSchool[];
  standings: ReturnType<typeof standingsOf>;
  /** The address is on the step that asks who is sending. Only a school with its ranks on screen has that step. */
  sending: boolean;
  onSending: (sending: boolean) => void;
  onSave: (school: OwnSchool) => void;
  onRemove: (school: OwnSchool) => void;
  onSent: (at: string) => void;
  onOpenCard: (id: string) => void;
  onOpenOwn: (school: OwnSchool) => void;
  onNotify: (message: string) => void;
}) {
  const drafts = draftsStore();
  const typed = () => drafts.snapshot().unfinished.find((item) => item.id === id);
  const [view, setView] = useState<"ask" | "form" | "result">(() =>
    typed() ? "ask" : school.saved ? "result" : "form"
  );
  const [form, setForm] = useState<{ school: FormSchool; draft: Draft }>(() => ({
    school,
    draft: draftFor(school),
  }));
  const fillIn = (draft?: Draft) => {
    setForm({ school, draft: draft ?? draftFor(school) });
    setView("form");
  };
  // Focus goes to the heading of what has just appeared, but not on a page that opened with the panel.
  const heading = useRef<HTMLHeadingElement>(null);
  const acted = useActed();
  useEffect(() => {
    if (acted()) heading.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each view that appears.
  }, [view]);
  // The step leaves once the school is sent. A link, or a reload after the school was removed, can ask for it where
  // there is nothing to send.
  const sends = useSyncExternalStore(sendings.subscribe, sendings.snapshot);
  const ranked =
    view === "result" && school.saved !== null && (!school.saved.sent || school.saved.sent.changed);
  useEffect(() => {
    if (sending && !ranked) onSending(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the address and the view stop agreeing.
  }, [sending, ranked]);
  // The step takes the keyboard to its heading, and hands it back to the button that opened it, by whichever way out.
  const sendButton = useRef<HTMLButtonElement>(null);
  const wasSending = useRef(sending);
  useEffect(() => {
    if (wasSending.current === sending) return;
    wasSending.current = sending;
    // A school just sent has no such button, so its name takes the keyboard.
    ((sending ? null : sendButton.current) ?? heading.current)?.focus();
  }, [sending]);
  // Leaving a form that is not finished says that it is kept, whatever the way out.
  const leaving = useRef(() => {});
  useEffect(() => {
    leaving.current = () => {
      const item = view === "form" ? typed() : undefined;
      if (item) onNotify(KEPT.toast(item.name));
    };
  });
  useEffect(() => () => leaving.current(), []);

  const name = school.kind === "study" ? school.record.name : (school.saved?.name ?? null);
  if (view === "ask")
    return (
      <section data-region="draft-offer">
        <h2 ref={heading} tabIndex={-1} className={css.heading}>
          {name ?? YOUR_SCHOOLS.form.titleNew}
        </h2>
        <p className={css.lead}>{KEPT.ask}</p>
        <div className={css.actions}>
          <button type="button" className={css.primary} onClick={() => fillIn(typed()?.draft)}>
            {KEPT.go}
          </button>
          <button
            type="button"
            className={css.secondary}
            onClick={() => {
              drafts.drop(id);
              fillIn();
            }}
          >
            {KEPT.again}
          </button>
        </div>
      </section>
    );
  if (ranked && sending)
    return (
      <SenderStep
        heading={heading}
        school={school.saved!.name}
        // A reload forgets the answer that never came, and the attempts it was about do not.
        state={sends.get(id) ?? (sendings.awaitsAnswer(id) ? { why: "unsure" } : null)}
        onSend={async (sender) => {
          const at = await sendSchool(school.saved!, study.version, sender);
          if (at) onSent(at);
        }}
        mailFor={(sender) =>
          ownSchoolLink(school.saved!, study, standings.get(id), formatDay(new Date()), sender)
        }
      />
    );
  if (view === "result" && school.saved)
    return (
      <ResultView
        heading={heading}
        school={school.saved}
        study={study}
        own={own}
        standing={standings.get(school.saved.id)!}
        maybeSent={sends.get(id) !== "sending" && sendings.mayHaveArrived(id)}
        sendButton={sendButton}
        onSend={() => onSending(true)}
        onEdit={() => fillIn()}
        onRemove={() => onRemove(school.saved!)}
        onOpenCard={onOpenCard}
        onOpenOwn={onOpenOwn}
      />
    );
  return (
    <SchoolForm
      heading={heading}
      school={form.school}
      start={form.draft}
      study={study}
      own={own}
      newId={newId}
      onDraft={(draft) => {
        if (sameDraft(draft, draftFor(form.school))) drafts.drop(id);
        else
          drafts.put({
            id,
            name: form.school.kind === "study" ? form.school.record.name : draft.name,
            draft,
          });
      }}
      onSave={(done) => {
        onSave(done);
        setView("result");
      }}
    />
  );
}
