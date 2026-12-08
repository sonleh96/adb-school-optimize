import type { Metadata } from "next";
import { getImageProps } from "next/image";

import { PublicPage, Section } from "@/components/home/PublicPage";
import type { GuideBlock } from "@/lib/home/guide";
import { GUIDE_CHAPTERS } from "@/lib/home/guide.generated";
import { GUIDE, PUBLIC_PAGES } from "@/lib/home/pages";

import styles from "./guide.module.css";

// Built once, from the guide's own text: no request, no session and no API read, as the method page is.
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: GUIDE.meta.title,
  description: GUIDE.meta.description,
};

/** The guide's HTML comes from its build, which stops on a script, an event handler or a tag left open. */
function Block({ block }: { block: GuideBlock }) {
  if (block.kind === "html")
    return <div className={styles.prose} dangerouslySetInnerHTML={{ __html: block.html }} />;
  // A plain <img> with next/image's resized copies, as on the homepage: the component would bring its client script.
  const { props } = getImageProps({
    src: block.image,
    alt: block.alt,
    sizes: "(min-width: 1024px) 736px, 92vw",
    quality: 85,
  });
  return (
    <figure id={block.id} className={styles.figure}>
      <a href={block.image.src}>
        {/* eslint-disable-next-line @next/next/no-img-element -- getImageProps gives the <img> next/image would draw. */}
        <img {...props} alt={block.alt} />
      </a>
      <figcaption className={styles.caption}>
        <strong>{block.label}</strong> <span dangerouslySetInnerHTML={{ __html: block.caption }} />
      </figcaption>
    </figure>
  );
}

export default function GuidePage() {
  return (
    <PublicPage
      current={PUBLIC_PAGES.guide.href}
      eyebrow={GUIDE.eyebrow}
      title={GUIDE.title}
      lead={GUIDE.lead}
      action={
        <>
          <a className={styles.download} href={GUIDE.pdf.href} download>
            {GUIDE.pdf.label}
          </a>
          <span className={styles.facts}>{GUIDE.pdf.facts}</span>
        </>
      }
      contents={{
        label: GUIDE.contentsLabel,
        items: GUIDE_CHAPTERS.map((chapter) => ({ ...chapter, items: chapter.sections })),
      }}
    >
      {GUIDE_CHAPTERS.map((chapter) => (
        <Section key={chapter.id} id={chapter.id} title={`${chapter.number} ${chapter.title}`}>
          {chapter.blocks.map((block, i) => (
            <Block key={i} block={block} />
          ))}
        </Section>
      ))}
    </PublicPage>
  );
}
