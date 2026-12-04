import type { Metadata } from "next";

import { PublicPage, Section } from "@/components/home/PublicPage";
import { People } from "@/components/home/Site";
import { PRIVACY, PUBLIC_PAGES } from "@/lib/home/pages";

import styles from "../pages.module.css";

// Built once, from the copy alone, as the method page is.
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: PRIVACY.meta.title,
  description: PRIVACY.meta.description,
};

export default function PrivacyPage() {
  return (
    <PublicPage
      current={PUBLIC_PAGES.privacy.href}
      eyebrow={PRIVACY.eyebrow}
      title={PRIVACY.title}
      lead={PRIVACY.lead}
    >
      {PRIVACY.sections.map((section) => (
        <Section key={section.id} id={section.id} title={section.title} paragraphs={section.paragraphs} />
      ))}
      <Section id={PRIVACY.removal.id} title={PRIVACY.removal.title} paragraphs={[PRIVACY.removal.text]}>
        <People className={styles.people} />
      </Section>
    </PublicPage>
  );
}
