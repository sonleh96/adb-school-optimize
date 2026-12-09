/**
 * The words of the public pages beside the homepage: how the list is made, about the tool, and privacy, with the
 * heading of the technical guide, whose text its own build writes (`guide.generated.ts`). They stay
 * open to anyone even when sign-in is on, so none of them holds a school's data: no name, no ID, no point on a map and no score. Counts
 * stand in two places only, and only as totals over many schools: the guide's own text, and the method page's
 * leave-one-part-out chart, which counts how many of the first 20 stay (`omissions.generated.ts`); the guide's worked example is an invented school. The method page reuses the homepage's summary
 * and the tool's own How this works page (`HOW_IT_WORKS` with no counts, so no sentence names a number of schools and
 * the worked example is left out), and the definitions the tool shows beside each input. They pass the same writing
 * guards as the rest of the copy (tests/home/pages.test.ts).
 *
 * The privacy page states what the code does with sign-in on, as production runs again since 9 December 2026 (it was
 * off from 8 to 9 December). Turning sign-in off makes the note on the method page, "Who can see the list" and this
 * page wrong, so docs/release-runbook.md, "Turn sign-in off", ends with them. Each statement and where the code does it:
 *  - the email goes to Supabase, which emails a code: app/sign-in/actions.ts (`signInWithOtp`);
 *  - a first sign-in creates a Supabase account: docs/authentication.md, "Sign-ups stay on while sign-in is on";
 *  - the address waits in a cookie for 15 minutes that only /sign-in reads: app/sign-in/code.ts, actions.ts;
 *  - asking for a code sets Supabase's PKCE code-verifier cookie, and the session's cookies last up to 400 days, and
 *    Sign out removes them: @supabase/ssr's DEFAULT_COOKIE_OPTIONS and app/auth/sign-out/route.ts;
 *  - codes go out through a custom SMTP sender: docs/authentication.md, "Custom SMTP is required";
 *  - school data needs an allowed email, checked on every read: proxy.ts, lib/auth.ts, the API's
 *    `require_authenticated_user`; adb.org is the domain docs/release-runbook.md sets;
 *  - `rise-sign-in` only when sign-in is off: proxy.ts, lib/signInOff.ts;
 *  - saved views, guide progress and a reader's own schools stay in the browser: lib/screening/views/store.ts,
 *    lib/screening/guide/machine.ts, lib/your-schools/store.ts, and what is typed but not saved, in lib/your-schools/drafts.ts; who is sending, for the tab alone, in lib/your-schools/sender.ts;
 *  - a school leaves the browser only by the reader's own Send (lib/your-schools/submit.ts), download or email
 *    (lib/your-schools/send.ts). What Send stores, and what it does not: infra/sql/012_school_submissions.sql and
 *    services/api/app/submission_store.py. No route reads it back: services/api/app/routers/submissions.py;
 *  - no analytics, and the map's background from CARTO: package.json, next.config.mjs's content policy;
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

import { HOME, SITE } from "./copy";
import { GUIDE_FACTS } from "./guide-facts.generated";
import { omissionWords, type OmissionGroup } from "./omissions";
import { OMISSIONS } from "./omissions.generated";

const DAY = 24 * 60 * 60;
/** How long the cookie that carries the address between the two steps lasts, from the code. */
const CODE_STEP_MINUTES = CODE_STEP_SECONDS / 60;
/** How long the cookies of a sign-in last, from the library that sets them. */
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
  about: { href: "/about", label: `About ${LAYOUT.productName}` },
  privacy: { href: "/privacy", label: "Privacy" },
});

/** The links every public page and the sign-in page offer, in this order. */
export const PUBLIC_LINKS = [
  PUBLIC_PAGES.method,
  PUBLIC_PAGES.guide,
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

/** The words around the leave-one-part-out chart, from its figures. */
const TESTED = omissionWords(OMISSIONS);
const testedGroup = (group: OmissionGroup, title: string) => ({
  group,
  title,
  rows: OMISSIONS.rows.filter((row) => row.group === group),
});

export const METHOD = Object.freeze({
  meta: {
    title: HOME.method.eyebrow,
    description: HOME.method.lead,
  },
  eyebrow: LAYOUT.productName,
  title: HOME.method.eyebrow,
  lead: HOME.method.lead,
  // Said once near the top: the page explains, the tool shows the schools.
  listNote:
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

  // After the three notes: each part left out in turn, as counts of the first 20 that stay. No school is named.
  tested: {
    id: "tested",
    title: "Leave one part out",
    statement: TESTED.statement,
    lead: "To see how much the list rests on each part, the research team left each part out in turn and ranked the schools again. Each row shows how many of the first 20 schools stayed in the first 20.",
    groups: [testedGroup("need", "Parts of school need"), testedGroup("context", "Other parts")],
    // Said after each row's count to a screen reader: "Teacher housing: 12 of 20 stay".
    stay: "stay",
    countOf: (kept: number, of: number) => `${kept} of ${of}`,
    note: TESTED.note,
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

/**
 * ADB's public notice of 5 October 2026 for the project, the one public page that says what the project will build.
 * The project's tender link, adb.org/node/1181301, leads to this file.
 */
const PROJECT_NOTICE = {
  label:
    "Reforming Inclusive Secondary Education in Papua New Guinea: Early Market Engagement Notice (ADB, 5 October 2026)",
  href: "https://www.adb.org/sites/default/files/tenders/png-59216-001-revised.pdf",
};

/**
 * The about page. "The project" and "How ADB prepares it" rest on ADB's public pages alone, as read on 9 December
 * 2026, and say nothing those pages do not, except the last paragraph of "The project", which restates the tool's own
 * caveat (`STRINGS.caveatPlain`) about the project's schools:
 *  - the name, the former name, the status (Proposed, no approval date), the executing agency and SDG targets 4.1,
 *    4.5 and 4.7: the project data sheet of 59216-001 (adb.org/projects/59216-001/main);
 *  - the aim, the 1-6-6 structure and its strain, and the classrooms, WASH facilities and science laboratories in
 *    about 50 selected secondary schools in five places, with the implementing agency: the notice above, whose
 *    "Northern Provinces" is Northern Province. The 50 is ADB's plan for the project, not a count of the study's data;
 *  - TA 6805-REG, approved 13 October 2021, its five countries, and why ADB prepares their projects together: the
 *    data sheet of 55050-001 (adb.org/projects/55050-001/main). That the project's specialists are hired under it:
 *    the same page's consultant notices, such as "Education and Skills Development Specialist – RISE-PNG Project".
 * The amounts of money are left out on purpose: the two pages list several that disagree, the project's among them.
 */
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
      id: "project",
      title: "The project",
      paragraphs: [
        "RISE-PNG takes its name from Reforming Inclusive Secondary Education in Papua New Guinea, a project that ADB is preparing with the country's National Department of Education. The project was first called the Education Access and Quality Improvement Project.",
        "It aims to widen access to secondary education and to raise its quality. Papua New Guinea is moving its schools to a 1-6-6 structure, which adds to the demand for Grades 7 to 12 and strains classrooms, teachers and teaching materials.",
        "ADB's notice of 5 October 2026 describes one part of the plan: new classrooms, water and sanitation facilities and science laboratories in about 50 selected secondary schools. They are in East Sepik, Northern, West New Britain and Western Highlands provinces and the National Capital District.",
        "ADB ties the project to three targets of the United Nations goal on education, Sustainable Development Goal 4.",
        "As of December 2026, ADB lists the project as proposed and not yet approved, so these plans can still change.",
        "This list does not choose the project's schools. It suggests which schools to look at first, and a high rank does not mean that a school will get a new building.",
      ],
    },
    {
      id: "preparing",
      title: "How ADB prepares it",
      paragraphs: [
        "ADB hires the specialists who prepare the project under a technical assistance, TA 6805-REG, Preparing Pacific Education Sector Projects, which ADB approved on 13 October 2021.",
        "The same technical assistance prepares education projects in Kiribati, the Marshall Islands, Solomon Islands and Vanuatu. ADB says that preparing them together improves their design and helps the countries share resources and knowledge.",
      ],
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
        "Since 9 December 2026 the whole site, this page included, needs the same sign-in, because it is an internal tool of the Asian Development Bank.",
      ],
    },
  ] satisfies readonly PageSection[],
  /** ADB's own pages, under "The project": the two the homepage links, then the notice the section cites. */
  sources: [...HOME.projects.links, PROJECT_NOTICE],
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
        "The homepage, the method, the technical guide, About RISE-PNG and this page need the same sign-in.",
      ],
    },
    {
      id: "browser",
      title: "What stays in your browser",
      paragraphs: [
        "The tool keeps three things in your browser's own storage: the views you save, each with the name you give it and the list settings it opens; which guides you have seen and how far you got; and any school you add or complete, with the details you enter. It sends a school to the research team only when you choose Send, and the rest never. Anyone who uses the same browser on the same computer can see them.",
        "While you fill in a school, the tool also keeps what you have typed until you save it, discard it or close the tab.",
        "If you send a school, the tool asks for your name, email address and organisation. It remembers them until you close the tab or remove your schools, so that you can send another.",
        "Clearing your browser's data for this site removes all of these.",
        `A copy of the site that runs without sign-in, such as a test copy, sets a cookie named ${SIGN_IN_OFF_COOKIE} to say so. It holds nothing about you.`,
      ],
    },
    {
      id: "submissions",
      title: "If you send the research team a school",
      paragraphs: [
        "When you choose Send, the site stores the school's details, your name, your email address and your organisation, the time, and which version of the study's data you were looking at. It does not store your IP address or anything about your browser with them.",
        "The research team uses them to check the details with you. The site does not check the name and email address you type against your sign-in. Sending a school does not change the list.",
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
        "The services that run the site keep their own records of each request, as web hosts do: Vercel for the pages, Google Cloud Run for the school data service, and Supabase for sign-in. These records can include your browser's IP address and which page or data each request named.",
        "The school data service's own log line for each request says which data was read, whether the read worked and how long it took. It does not record your email address.",
      ],
    },
  ] satisfies readonly PageSection[],
  removal: {
    id: "removal",
    title: "Asking for your details to be removed",
    text: "To have your account, your email address or a school you sent removed, or to ask what is kept about you, write to one of the people below.",
  },
});
