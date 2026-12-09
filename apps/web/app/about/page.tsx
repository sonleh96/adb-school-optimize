import type { Metadata } from "next";

import { PublicPage, Section } from "@/components/home/PublicPage";
import { People } from "@/components/home/Site";
import { ABOUT, PUBLIC_PAGES } from "@/lib/home/pages";

import styles from "../pages.module.css";

// Built once, from the copy alone, as the method page is.
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: ABOUT.meta.title,
  description: ABOUT.meta.description,
};

const CONTACT = "contact";

export default function AboutPage() {
  return (
    <PublicPage
      current={PUBLIC_PAGES.about.href}
      eyebrow={ABOUT.eyebrow}
      title={ABOUT.title}
      lead={ABOUT.lead}
    >
      {ABOUT.sections.map((section) => (
        <Section key={section.id} id={section.id} title={section.title} paragraphs={section.paragraphs}>
          {section.id === "access" ? (
            <ul className={styles.links}>
              {[PUBLIC_PAGES.method, PUBLIC_PAGES.guide, PUBLIC_PAGES.privacy].map((link) => (
                <li key={link.href}>
                  <a href={link.href}>{link.label}</a>
                </li>
              ))}
            </ul>
          ) : null}
          {section.id === "project" ? (
            <ul className={styles.projects}>
              {ABOUT.sources.map((link) => (
                <li key={link.href}>
                  <a href={link.href}>{link.label}</a>
                </li>
              ))}
            </ul>
          ) : null}
        </Section>
      ))}
      <Section id={CONTACT} title={ABOUT.contactTitle}>
        <People className={styles.people} />
      </Section>
    </PublicPage>
  );
}
