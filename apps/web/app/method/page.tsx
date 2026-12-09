import type { Metadata } from "next";

import { Definitions, PublicPage, Section } from "@/components/home/PublicPage";
import { Omissions } from "@/components/home/Omissions";
import { People, Unbroken, Weights } from "@/components/home/Site";
import { HOME } from "@/lib/home/copy";
import { METHOD, PUBLIC_PAGES } from "@/lib/home/pages";
import { paragraphs } from "@/lib/paragraphs";

import styles from "../pages.module.css";

// Built once, from the copy alone: no request, no session and no API read, so every reader gets the same
// file, and no school's data can reach it.
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: METHOD.meta.title,
  description: METHOD.meta.description,
};

const { scope, weights, notes, tested, full, district, smaller, sources } = METHOD;
const CONTACT = "contact";

export default function MethodPage() {
  return (
    <PublicPage
      current={PUBLIC_PAGES.method.href}
      eyebrow={METHOD.eyebrow}
      title={METHOD.title}
      lead={METHOD.lead}
      note={METHOD.listNote}
      contents={{
        label: METHOD.contentsLabel,
        items: [
          scope,
          weights,
          notes,
          tested,
          full,
          ...full.sections,
          sources,
          { id: CONTACT, title: HOME.contact.title },
        ],
      }}
    >
      <Section id={scope.id} title={scope.title}>
        <p className={styles.statement}>{scope.statement}</p>
        <p className={styles.text}>{scope.lead}</p>
        <div className={styles.columns}>
          {[
            { group: scope.does, kind: "does" },
            { group: scope.doesNot, kind: "not" },
          ].map(({ group, kind }) => (
            <div key={kind} className={styles.column} data-kind={kind}>
              <h3 className={styles.columnTitle}>{group.title}</h3>
              <ul className={styles.marks}>
                {group.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      <Section id={weights.id} title={weights.title}>
        <p className={styles.statement}>{weights.statement}</p>
        <Weights />
      </Section>

      <Section id={notes.id} title={notes.title}>
        <ol className={styles.notes}>
          {notes.notes.map((note) => (
            <li key={note.title}>
              <h3>{note.title}</h3>
              <p>{note.body}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section id={tested.id} title={tested.title}>
        <p className={styles.statement}>{tested.statement}</p>
        <p className={styles.text}>{tested.lead}</p>
        <Omissions />
        <p className={styles.text}>{tested.note}</p>
      </Section>

      <Section id={full.id} title={full.title} paragraphs={[full.lead]}>
        <p className={styles.text}>
          {full.guide} <a href={PUBLIC_PAGES.guide.href}>{PUBLIC_PAGES.guide.label}</a>
        </p>
      </Section>

      {full.sections.map((section) => (
        <Section key={section.id} id={section.id} title={section.title}>
          {paragraphs(section.sentences).map((text) => (
            <p key={text} className={styles.text}>
              <Unbroken text={text} />
            </p>
          ))}
          {section.id === "inputs" ? (
            <>
              <Definitions title={district.title} items={district.items} />
              <Definitions title={smaller.title} items={smaller.items} />
            </>
          ) : null}
        </Section>
      ))}

      <Section id={sources.id} title={sources.title} paragraphs={sources.paragraphs} />

      <Section id={CONTACT} title={HOME.contact.title}>
        <People className={styles.people} />
      </Section>
    </PublicPage>
  );
}
