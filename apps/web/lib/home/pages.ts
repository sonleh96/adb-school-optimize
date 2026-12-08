/**
 * The words of the public pages beside the homepage: how the list is made, about the tool, and privacy, with the
 * heading of the technical guide, whose text its own build writes (`guide.generated.ts`). A reader who has not signed
 * in can open them all, so none of them holds a school's data: no name, no ID, no point on a map and no score. Counts
 * stand in two places only, the public What changed page (`changes.ts`) and the guide's own text, and only as totals
 * over many schools; the guide's worked example is an invented school. The method page reuses the homepage's summary
 * and the tool's own How this works page (`HOW_IT_WORKS` with no counts, so no sentence names a number of schools and
 * the worked example is left out), and the definitions the tool shows beside each input. They pass the same writing
 * guards as the rest of the copy (tests/home/pages.test.ts).
 *
 * The privacy page states what the code does. Each statement and where the code does it:
 *  - the email goes to Supabase, which emails a code: app/sign-in/actions.ts (`signInWithOtp`);
 *  - a first sign-in creates a Supabase account: docs/authentication.md, "Sign-ups stay on";
 *  - the address waits in a cookie for 15 minutes that only /sign-in reads: app/sign-in/code.ts, actions.ts;
 *  - the session cookies last up to 400 days and Sign out removes them: @supabase/ssr's DEFAULT_COOKIE_OPTIONS and
 *    app/auth/sign-out/route.ts;
 *  - school data needs an allowed email, checked on every read: proxy.ts, lib/auth.ts, the API's auth dependency;
 *    adb.org is the domain docs/release-runbook.md sets;
 *  - saved views and guide progress stay in the browser: lib/screening/views/store.ts, lib/screening/guide/machine.ts;
 *  - `rise-sign-in` only when sign-in is off: proxy.ts, lib/signInOff.ts;
 *  - no analytics, and the map's background from CARTO: package.json, next.config.mjs's content policy;
 *  - asking for a code sets Supabase's PKCE code-verifier cookie with the same defaults: @supabase/ssr forces
 *    `flowType: "pkce"`, and auth-js writes `<storageKey>-...-code-verifier`;
 *  - codes go out through a custom SMTP sender: docs/authentication.md, "Custom SMTP is required";
 *  - Vercel serves the pages and Cloud Run the API: docs/release-runbook.md;
 *  - the API logs the path, status and timing of a request, not who sent it: services/api/app/main.py.
 */
// Relative imports, as the homepage's copy uses, so the browser tests can read the same words.
import { DEFAULT_COOKIE_OPTIONS } from "@supabase/ssr";

import { CODE_STEP_SECONDS } from "../../app/sign-in/code";
import { SIGN_IN_OFF_COOKIE } from "../signInOff";
import { DATA_SOURCES, SOURCE_LINE } from "../screening/copy/definitions";
import { HOW_IT_WORKS } from "../screening/copy/explainer";
import { TERMS } from "../screening/copy/terms";
import { LAYOUT } from "../screening/copy/words";

import { CHANGES } from "./changes";
import { HOME, SITE } from "./copy";
import { GUIDE_FACTS } from "./guide-facts.generated";

const DAY = 24 * 60 * 60;
/** How long the cookie that carries the address between the two steps lasts, and the session's cookies, from the code. */
const CODE_STEP_MINUTES = CODE_STEP_SECONDS / 60;
const SESSION_DAYS = Math.round((DEFAULT_COOKIE_OPTIONS.maxAge ?? 0) / DAY);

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
  signInNote:
    "This page holds no school's data. To see the list itself, sign in with a work email that has access.",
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
        "The list, the charts of every school and the data behind them are open only to people who sign in with a work email that has access.",
        "The homepage, this page, the method, the technical guide, What changed and the privacy page are open to anyone, and hold no school's data.",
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
      id: "sign-in",
      title: "When you sign in",
      paragraphs: [
        "To see the list, you sign in with your work email address. The site sends that address to Supabase, the sign-in service it uses. Supabase emails you a code through an email sending service, which also handles your address.",
        "The first time you sign in, Supabase creates an account that holds your email address, so that you can sign in again later. Supabase also records when you sign in.",
        `Between asking for the code and typing it in, the site keeps your address in a cookie for up to ${CODE_STEP_MINUTES} minutes. Only the sign-in page reads it.`,
        `Asking for a code also sets a cookie with a random value that Supabase uses to check the sign-in. It holds nothing about you, and it can stay for up to ${SESSION_DAYS} days.`,
        `Once you are signed in, Supabase keeps your session in cookies in your browser. They can stay for up to ${SESSION_DAYS} days. Sign out ends the session and removes these cookies. If your session has already ended, clearing this site's cookies in your browser removes them.`,
      ],
    },
    {
      id: "access",
      title: "Who can see the school data",
      paragraphs: [
        "Only people who sign in with an allowed email address can see the list, the charts of every school or the data behind them. Today that means addresses at adb.org.",
        "The site checks the address before it sends a code, and again each time the tool reads school data.",
        "The homepage, the method, the technical guide, About RISE-PNG, What changed and this page are open to anyone, and hold no school's data.",
      ],
    },
    {
      id: "browser",
      title: "What stays in your browser",
      paragraphs: [
        "The tool keeps two things in your browser's own storage: the views you save, each with the name you give it and the list settings it opens, and which guides you have seen and how far you got. It does not send them to the site.",
        "Clearing your browser's data for this site removes them.",
        `A copy of the site that runs without sign-in, such as a test copy, sets a cookie named ${SIGN_IN_OFF_COOKIE} to say so. It holds nothing about you.`,
      ],
    },
    {
      id: "others",
      title: "What else the site does",
      paragraphs: [
        "The site has no advertising and no analytics or tracking scripts.",
        "The map in the tool loads its background map from CARTO, at basemaps.cartocdn.com. As with any website, CARTO's servers see your browser's IP address when they send it.",
        "The services that run the site keep their own records of each request, as web hosts do: Vercel for the pages, Google Cloud Run for the school data service, and Supabase for sign-in. These records can include your browser's IP address and which page or data each request named.",
        "The school data service's own log line for each request says which data was read, whether the read worked and how long it took. It does not record your email address.",
      ],
    },
  ] satisfies readonly PageSection[],
  removal: {
    id: "removal",
    title: "Asking for your details to be removed",
    text: "To have your account and email address removed, or to ask what is kept about you, write to one of the people below.",
  },
});
