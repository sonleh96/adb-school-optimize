/**
 * The words of the public pages beside the homepage: how the list is made, about the tool, and privacy, with the
 * heading of the technical guide, whose text its own build writes (`guide.generated.ts`). They stay
 * open to anyone even when sign-in is on, so none of them holds a school's data: no name, no ID, no point on a map and no score. Counts
 * stand in two places only, the public What changed page (`changes.ts`) and the guide's own text, and only as totals
 * over many schools; the guide's worked example is an invented school. The method page reuses the homepage's summary
 * and the tool's own How this works page (`HOW_IT_WORKS` with no counts, so no sentence names a number of schools and
 * the worked example is left out), and the definitions the tool shows beside each input. They pass the same writing
 * guards as the rest of the copy (tests/home/pages.test.ts).
 *
 * The privacy page states what the code does with sign-in off, as production runs since 8 December 2026. Turning
 * sign-in on again makes the note on the method page, "Who can see the list" and this page wrong, so
 * docs/release-runbook.md, "Turn sign-in on", starts with them. Each statement and where the code does it:
 *  - no sign-in, and nothing asks for a name or an address: proxy.ts with `AUTH_REQUIRED` off, and the API's
 *    `require_authenticated_user`;
 *  - `rise-sign-in` is the one cookie, set for every visitor with no expiry: proxy.ts, lib/signInOff.ts, and
 *    e2e/open-access.spec.ts, which reads the browser's cookies;
 *  - saved views, guide progress and a reader's own schools stay in the browser: lib/screening/views/store.ts,
 *    lib/screening/guide/machine.ts, lib/your-schools/store.ts, and what is typed but not saved, in lib/your-schools/drafts.ts; who is sending, for the tab alone, in lib/your-schools/sender.ts;
 *  - a school leaves the browser only by the reader's own Send (lib/your-schools/submit.ts), download or email
 *    (lib/your-schools/send.ts). What Send stores, and what it does not: infra/sql/012_school_submissions.sql and
 *    services/api/app/submission_store.py. No route reads it back: services/api/app/routers/submissions.py;
 *  - no analytics, and the map's background from CARTO: package.json, next.config.mjs's content policy;
 *  - Vercel serves the pages and Cloud Run the API: docs/release-runbook.md;
 *  - the API logs the path, status and timing of a request, not who sent it: services/api/app/main.py.
 * And of the sign-in that ran from 1 to 8 December 2026:
 *  - asking for a code sent the address to Supabase, which made the account then, before the code was used:
 *    app/sign-in/actions.ts (`signInWithOtp`) and docs/authentication.md, "Sign-ups stay on while sign-in is on";
 *  - codes went out through a custom SMTP sender: docs/authentication.md, "Custom SMTP is required";
 *  - the session's cookies, and the PKCE code-verifier cookie that asking for a code sets, last up to 400 days:
 *    @supabase/ssr's DEFAULT_COOKIE_OPTIONS. The cookie that carried the address lasted 15 minutes, so none is left;
 *  - the site no longer uses them: with sign-in off, proxy.ts and /auth/token answer before reading any of them.
 */
// Relative imports, as the homepage's copy uses, so the browser tests can read the same words.
import { DEFAULT_COOKIE_OPTIONS } from "@supabase/ssr";

import { SIGN_IN_OFF_COOKIE } from "../signInOff";
import { DATA_SOURCES, SOURCE_LINE } from "../screening/copy/definitions";
import { HOW_IT_WORKS } from "../screening/copy/explainer";
import { TERMS } from "../screening/copy/terms";
import { LAYOUT } from "../screening/copy/words";

import { CHANGES } from "./changes";
import { HOME, SITE } from "./copy";
import { GUIDE_FACTS } from "./guide-facts.generated";

const DAY = 24 * 60 * 60;
/** How long the cookies of a sign-in last, from the library that set them. */
const SESSION_DAYS = Math.round((DEFAULT_COOKIE_OPTIONS.maxAge ?? 0) / DAY);

/**
 * How long what readers send is kept. No period has been decided; when one is, this sentence is the only one on the site
 * to change. docs/release-runbook.md, "Review what readers sent", says the same to the research team.
 */
const SUBMISSIONS_KEPT =
  "No end date is set yet, so what you send is kept until the research team deletes it.";

/** The public pages, by address, each with the words a link to it shows. */
export const PUBLIC_PAGES = Object.freeze({
  method: { href: "/method", label: HOME.method.eyebrow },
  guide: { href: "/guide", label: "Technical guide" },
  changes: { href: "/changes", label: CHANGES.title },
  about: { href: "/about", label: `About ${LAYOUT.productName}` },
  privacy: { href: "/privacy", label: "Privacy" },
});

/** The links every public page and the sign-in page offer, in this order. */
export const PUBLIC_LINKS = [
  PUBLIC_PAGES.method,
  PUBLIC_PAGES.guide,
  PUBLIC_PAGES.changes,
  PUBLIC_PAGES.about,
  PUBLIC_PAGES.privacy,
] as const;

/** A section of a public page: a heading and its paragraphs, each paragraph a short run of sentences. */
export interface PageSection {
  readonly id: string;
  readonly title: string;
  readonly paragraphs: readonly string[];
}

/** A term and what it means, as the tool defines it beside each input. */
export interface Definition {
  readonly term: string;
  readonly text: string;
}

const term = (key: keyof typeof TERMS): Definition => ({ term: TERMS[key].label, text: TERMS[key].line });

/** The tool's How this works sections, in its order. The source line moves to the page's own sources section. */
const FULL = HOW_IT_WORKS.map((section) => ({
  id: section.key,
  title: section.title,
  sentences: section.sentences.filter((sentence) => sentence !== SOURCE_LINE),
}));

export const METHOD = Object.freeze({
  meta: {
    title: HOME.method.eyebrow,
    description: HOME.method.lead,
  },
  eyebrow: LAYOUT.productName,
  title: HOME.method.eyebrow,
  lead: HOME.method.lead,
  // Said once near the top: the page explains, the tool shows the schools.
  listNote: "This page holds no school's data. The list itself is open to everyone, with no sign-in.",
  contentsLabel: "On this page",

  scope: {
    id: "scope",
    title: HOME.scope.eyebrow,
    statement: HOME.scope.title,
    lead: HOME.scope.lead,
    does: HOME.scope.does,
    doesNot: HOME.scope.doesNot,
  },

  weights: {
    id: "weights",
    title: HOME.method.weightsTitle,
    statement: HOME.method.title,
    weights: HOME.method.weights,
  },

  notes: {
    id: "notes",
    title: HOME.method.notesTitle,
    notes: HOME.method.notes,
  },

  full: {
    id: "full",
    title: "The method in full",
    lead: `These are the words of the tool's own page, ${LAYOUT.howTitle}, without any school's figures.`,
    guide: "The technical guide gives the formulas, every data field and a worked example.",
    sections: FULL,
  },

  // Under the section on the other inputs: each district figure and each smaller part, as the tool defines it.
  district: {
    title: "The six district figures",
    items: [
      term("area_grade10"),
      term("area_grade12"),
      term("area_secondary"),
      term("area_activity"),
      term("area_conflict"),
      term("area_girls"),
    ],
  },
  smaller: {
    title: HOME.method.weights[2].name,
    items: [term("reach"), term("air_quality"), term("emissions"), term("land_cover")],
  },
  sources: {
    id: "sources",
    title: "Where the figures come from",
    paragraphs: [
      SOURCE_LINE,
      HOME.research.sentences[1],
      ...DATA_SOURCES,
      TERMS.emissions.line,
      TERMS.land_cover.line,
      HOME.research.sentences[2],
    ],
  },
});

export const GUIDE = Object.freeze({
  meta: {
    title: PUBLIC_PAGES.guide.label,
    description: "The formulas, the data and the software behind the list, in full.",
  },
  eyebrow: LAYOUT.productName,
  title: PUBLIC_PAGES.guide.label,
  lead: "The formulas, the data and the software behind the list, in full. It is written for analysts and for the people who will run the tool.",
  contentsLabel: METHOD.contentsLabel,
  /** The same text as a file. The proxy opens its address to everyone, as it does the page's. */
  pdf: {
    href: "/technical-guide.pdf",
    label: "Download the PDF",
    facts: `${GUIDE_FACTS.date}, ${GUIDE_FACTS.pages} pages, ${(GUIDE_FACTS.bytes / 1e6).toFixed(1)} MB`,
  },
});

export const ABOUT = Object.freeze({
  meta: {
    title: PUBLIC_PAGES.about.label,
    description: SITE.description,
  },
  eyebrow: LAYOUT.productName,
  title: PUBLIC_PAGES.about.label,
  lead: SITE.description,
  sections: [
    {
      id: "what",
      title: "What it is",
      paragraphs: [HOME.hero.lead, `${HOME.scope.title} ${HOME.scope.lead}`],
    },
    {
      id: "who",
      title: "Who made it",
      paragraphs: [HOME.hero.who, HOME.research.sentences[0]],
    },
    {
      id: "status",
      title: HOME.research.status.title,
      paragraphs: HOME.research.status.sentences,
    },
    {
      id: "access",
      title: "Who can see the list",
      paragraphs: [
        "Everyone. The list, the charts of every school and the data behind them are open, with no sign-in.",
      ],
    },
  ] satisfies readonly PageSection[],
  contactTitle: HOME.contact.title,
});

export const PRIVACY = Object.freeze({
  meta: {
    title: PUBLIC_PAGES.privacy.label,
    description: "What RISE-PNG keeps about the people who use it, and who can see the school data.",
  },
  eyebrow: LAYOUT.productName,
  title: PUBLIC_PAGES.privacy.label,
  lead: "What this site keeps about you, who can see the school data, and how to ask for your details to be removed.",
  sections: [
    {
      id: "access",
      title: "Who can see the school data",
      paragraphs: [
        "Everyone. The list, the charts of every school and the data behind them are open, with no sign-in.",
        "The site asks who you are only if you send the research team a school, as below. Nothing else on it asks for your name or your email address.",
      ],
    },
    {
      id: "browser",
      title: "What stays in your browser",
      paragraphs: [
        `The site sets one cookie, named ${SIGN_IN_OFF_COOKIE}, for every visitor. It tells the pages that no sign-in is needed. It holds nothing about you, and browsers normally remove it when you close them.`,
        "The tool keeps three things in your browser's own storage: the views you save, each with the name you give it and the list settings it opens; which guides you have seen and how far you got; and any school you add or complete, with the details you enter. It sends a school to the research team only when you choose Send, and the rest never. Anyone who uses the same browser on the same computer can see them.",
        "While you fill in a school, the tool also keeps what you have typed until you save it, discard it or close the tab.",
        "If you send a school, the tool asks for your name, email address and organisation. It remembers them until you close the tab or remove your schools, so that you can send another.",
        "Clearing your browser's data for this site removes all of these.",
      ],
    },
    {
      id: "submissions",
      title: "If you send the research team a school",
      paragraphs: [
        "When you choose Send, the site stores the school's details, your name, your email address and your organisation, the time, and which version of the study's data you were looking at. It does not store your IP address or anything about your browser with them.",
        "The research team uses them to check the details with you. The site does not check who you are. Sending a school does not change the list.",
        "Supabase, the database service the site uses, stores these for the research team. No page of the site shows what you sent.",
        `${SUBMISSIONS_KEPT} You can ask at any time to see what you sent or to have it deleted: write to one of the people below. After a deletion, a backup of the database can still hold a copy for a time.`,
        "Removing a school from your browser does not delete what you already sent.",
        "If sending does not work, the tool offers to open your own email with the same details. You read that message and send it yourself.",
      ],
    },
    {
      id: "others",
      title: "What else the site does",
      paragraphs: [
        "The site has no advertising and no analytics or tracking scripts.",
        "The map in the tool loads its background map from CARTO, at basemaps.cartocdn.com. As with any website, CARTO's servers see your browser's IP address when they send it.",
        "The services that run the site keep their own records of each request, as web hosts do: Vercel for the pages, and Google Cloud Run for the school data service. These records can include your browser's IP address and which page or data each request named.",
        "The school data service's own log line for each request says which data was read, whether the read worked and how long it took. It does not record who asked.",
      ],
    },
    {
      id: "sign-in",
      title: "If you signed in between 1 and 8 December 2026",
      paragraphs: [
        "In that week the list needed a sign-in with a work email address. If you asked for a sign-in code, the site sent your address to Supabase, the sign-in service it used. Supabase emailed the code through an email sending service, which also handled your address.",
        "Supabase made an account that holds your email address and when you signed in. Turning sign-in off did not delete it. You can ask for it to be removed, as below.",
        `Your browser may still hold cookies from that sign-in, for up to ${SESSION_DAYS} days. The site no longer uses them. Clearing this site's cookies in your browser removes them.`,
      ],
    },
  ] satisfies readonly PageSection[],
  removal: {
    id: "removal",
    title: "Asking for your details to be removed",
    text: "To have your account, your email address or a school you sent removed, or to ask what is kept about you, write to one of the people below.",
  },
});
