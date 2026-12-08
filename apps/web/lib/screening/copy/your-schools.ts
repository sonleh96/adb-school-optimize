/**
 * The words of the panel where a reader fills in a record that is not in the list yet, or adds a school from
 * outside the study, and sees the rank it would have, on the map screen. Its readers open it once, so each box says what to enter in the
 * words an official uses, and each result says whose figure it is before anyone can quote it as the study's.
 *
 * Nothing in the entry `./index` imports this file, so the workspace does not carry it.
 */
import { ABOVE_ZERO } from "@/lib/your-schools/needs";
import type { ContextPart, Moved, OwnSchool, QueueSchool, Rank, Standing } from "@/lib/your-schools/ranks";
import type {
  ChoiceField,
  CountField,
  DetailField,
  Locality,
  NeedPart,
  Power,
  Water,
} from "@/lib/your-schools/needs";
import type { SenderField, SenderProblem } from "@/lib/your-schools/sender";
import type { NotSent } from "@/lib/your-schools/submit";
import type { FormField, Problem } from "@/lib/your-schools/form";

import { RECORD_CHECK_TO } from "./card-actions";
import { FILL_LABELS } from "./fill-labels";
import { SMALL, capitalise, formatCount, joinList, ordinal, plural } from "./format";
import { TERMS } from "./terms";

const COUNTS: Record<CountField, string> = {
  total_classrooms: "All classrooms",
  permanent_classrooms: "Permanent classrooms",
  teachers: "Teachers",
  teacher_houses: "Houses for teachers",
  libraries: "Libraries",
  workshops: "Workshops",
  practical_skills_buildings: "Practical-skills rooms",
  home_economics_buildings: "Home-economics rooms",
  computer_labs: "Computer laboratories",
  specialized_classrooms: "Special classrooms",
};
const LABELS: Record<FormField, string> = {
  name: "School name",
  province: "Province",
  district: "District",
  ...COUNTS,
  power_source: "Power source",
  water_source: "Water source",
  locality: "Remoteness",
};

const POWER: Record<Power, string> = {
  generator: "A generator",
  solar: "Solar panels",
  hydro: "Hydro power",
  grid: "PNG Power, the grid",
};
const WATER: Record<Water, string> = {
  surface: "A river, stream, creek or lake, or brought from home",
  tank: "A tank, rainwater, a well or a bore",
  piped: "Piped water or the town supply",
};
const LOCALITY: Record<Locality, string> = {
  "highly accessible": "Highly accessible",
  accessible: "Accessible",
  "moderately accessible": "Moderately accessible",
  remote: "Remote",
  "very remote": "Very remote",
  "extremely remote": "Extremely remote",
};
const CHOICE_WORDS: Record<ChoiceField, Readonly<Record<string, string>>> = {
  power_source: POWER,
  water_source: WATER,
  locality: LOCALITY,
};

const isChoice = (field: DetailField): field is ChoiceField => field in CHOICE_WORDS;
/** A detail as a reader entered it: "12", or the choice in words. */
const detailText = (field: DetailField, value: string | number): string =>
  isChoice(field) ? CHOICE_WORDS[field][value] : formatCount(Number(value));

const CONTEXT: Record<ContextPart, string> = {
  A: "district context",
  R: "how many people live within walking distance",
  Q: "air quality",
  E: "nearby emissions",
  L: "land cover",
};

const PARTS: Record<NeedPart, string> = {
  permanent_classroom_deficit: TERMS.need_classrooms.label,
  teacher_housing_deficit: TERMS.need_housing.label,
  facility_presence_deficit: TERMS.need_facilities.label,
  service_deficit: TERMS.need_services.label,
  locality_disadvantage: TERMS.need_locality.label,
};

const rankText = (rank: Rank): string =>
  rank.kind === "one"
    ? ordinal(rank.rank)
    : rank.first === rank.last
      ? ordinal(rank.first)
      : `${ordinal(rank.first)} to ${ordinal(rank.last)}`;
const schools = (n: number) => `${formatCount(n)} ${plural(n, "school", "schools")}`;
const needRankText = ({ byNeed }: Pick<Standing, "byNeed">): string =>
  byNeed.sharedWith ? `Equal ${ordinal(byNeed.rank)}` : ordinal(byNeed.rank);
const problemText = (
  field: FormField,
  problem: Problem,
  values: { total: string; permanent: string }
): string => {
  switch (problem) {
    case "name-missing":
      return "Enter the school's name.";
    case "long":
      return `${LABELS[field]}: this is too long. Shorten it.`;
    case "characters":
      return `${LABELS[field]}: type this again. It holds a character that does not show.`;
    case "name-in-study":
      return "A school with this name is already in the study's list. If yours is a different school, add its town or district to the name.";
    case "name-in-queue":
      return "The study has a school with this name that is not in the list yet. Choose it on the map or in the list instead. If yours is a different school, add its town or district to the name.";
    case "name-yours":
      return "You have already added a school with this name. If this is a different school, add its town or district to the name.";
    case "province-missing":
      return "Choose the province, or type its name.";
    case "district-missing":
      return "Choose the district, or type its name.";
    case "count":
      return `${LABELS[field]}: enter a whole number, such as ${ABOVE_ZERO.has(field as CountField) ? "12" : "0 or 12"}.`;
    case "count-high":
      return `${LABELS[field]}: this number is too large. Check it.`;
    case "above-zero":
      return `${LABELS[field]}: enter at least 1. The method divides by this number, so it cannot use 0.`;
    case "permanent-over-total":
      return `The form says ${values.permanent} permanent classrooms but ${values.total} classrooms in all. Permanent classrooms are part of the total, so check both numbers.`;
    case "choice":
      return `${LABELS[field]}: choose one.`;
  }
};

const SENDER_LABELS: Record<SenderField, string> = {
  name: "Your name",
  email: "Your email",
  organisation: "Your organisation",
};
const senderProblem = (field: SenderField, problem: SenderProblem): string => {
  const what = SENDER_LABELS[field].toLowerCase();
  switch (problem) {
    case "missing":
      return `Enter ${what}.`;
    case "email":
      return "Enter an email address with an @ and a dot after it, such as name@example.org.";
    case "characters":
      return `Type ${what} again on one line. It holds a line break or a character that does not show.`;
    case "long":
      return `Shorten ${what}.`;
  }
};

/** Whether the research team has the school: they said so, no answer came back, or it was never sent. */
export type Reached = "yes" | "maybe" | "no";
const stillSent = (reached: Reached): string =>
  reached === "no"
    ? ""
    : ` ${
        reached === "yes"
          ? "What you sent stays with the research team."
          : "What you tried to send may have reached the research team, and then it stays with them."
      } To have it deleted, write to ${RECORD_CHECK_TO}.`;

/** The API's names for what it can refuse, as the boxes name them. */
const SENT_LABELS: Readonly<Record<string, string>> = {
  ...LABELS,
  school_name: LABELS.name,
  ...SENDER_LABELS,
};

const notSentText = (not: NotSent): string => {
  switch (not.why) {
    case "offline":
      return "This browser has no connection. Check it, then try again.";
    case "unsure":
      return "The school may or may not have arrived. Check your connection and try again: it will not be sent twice.";
    case "full":
      return "The site takes a limited number of schools at a time and has no room now. Try again later, or send it by email.";
    case "down":
      return "Sending is not working now. Try again later, or send it by email.";
    case "session":
      return "Your sign-in has ended. Sign in again in another tab, then try again.";
    case "details": {
      const named = not.fields.flatMap((field) => SENT_LABELS[field] ?? []);
      return `The site did not accept ${named.length ? `this: ${named.join(", ")}` : "one of the details"}. Check it, then try again, or send it by email.`;
    }
    case "listed":
      return "This school has joined the list since you opened the page, so there is nothing to send. Reload the page to see its rank.";
    case "moved":
      return "The study's data has changed since you opened the page. Reload the page, check the details and send them again.";
  }
};

export const YOUR_SCHOOLS = Object.freeze({
  title: FILL_LABELS.open,
  /** At the panel's foot, in every view. */
  caveat: "What you enter stays in this browser unless you send it. The study's list and map do not change.",

  start: {
    back: "All your schools",
    /** `where` is what the reader can see beside the panel, so the line never points at something hidden. */
    queue: (n: number, where: "list" | "map" | "here") => {
      const choose = { list: "on the map, in the list or here", map: "on the map or here", here: "here" }[
        where
      ];
      return n === 1
        ? `One school is not in the list yet, because its record lacks a detail or needs checking. Choose it ${choose}, and see the rank it would have.`
        : `${schools(n)} are not in the list yet, because their records lack a detail or need checking. Choose one ${choose}, and see the rank it would have.`;
    },
    none: "Every school of the study is in the list.",
    province: LABELS.province,
    allProvinces: "All provinces",
    noProvince: "Province not recorded",
    school: "School",
    choose: "Choose a school",
    filled: (name: string) => `${name} (you filled this in)`,
    open: "Fill in its details",
    chooseFirst: "Choose a school first.",
    nothing: "The main method can already put this school in order, so there is nothing to fill in.",
    newLead: "Is the school not in the study at all?",
    add: "Add a school from outside the study",
  },

  /** A form left before it was finished, which this tab keeps. */
  kept: {
    title: "Not finished yet",
    unnamed: "A new school with no name yet",
    ask: "You started filling in this school and did not finish. Go on from where you were, or start again?",
    go: "Continue",
    again: "Start again",
    discard: "Discard",
    toast: (name: string) =>
      `What you typed${name.trim() ? ` for ${name.trim()}` : ""} is kept. Open "${FILL_LABELS.open}" to finish it.`,
  },

  form: {
    titleNew: "Add a school from outside the study",
    /** What the record leaves open, and what to do about it. All 13 are needed, whatever the record holds. */
    lead: (missing: number, check: number, all: number) => {
      const open = missing + check;
      const said = [
        missing ? `${formatCount(missing)} ${plural(missing, "is", "are")} missing from its record` : null,
        check ? `${formatCount(check)} ${plural(check, "needs", "need")} checking` : null,
      ].filter((part): part is string => part !== null);
      if (!open) return `All ${all} details are filled in from its record. Change any that are wrong.`;
      return `The rank needs ${all} details. ${capitalise(joinList(said))}, marked below.${
        open < all ? " The others are filled in from the record. Change any that are wrong." : ""
      }`;
    },
    leadNew: (all: number) =>
      `The rank needs the school's name, where it is and ${all} details. If you do not know one, ask the school first. Nothing is guessed.`,
    leadEdit: "These are the details you saved. Change any of them, then see the rank again.",
    groups: {
      school: "The school",
      classrooms: "Classrooms",
      teachers: "Teachers and their houses",
      facilities: "Facilities",
      services: "Power and water",
      locality: "Remoteness",
    },
    labels: LABELS,
    hints: {
      total_classrooms: "Permanent, semi-permanent and bush classrooms together.",
      permanent_classrooms: "The ones built of permanent materials, not semi-permanent or bush materials.",
      facilities: "How many of each does the school have? Enter 0 for none.",
      services: `If the school uses more than one, choose the first one it uses, reading down.`,
      noService:
        "The study's scale has no step for a school with no power or no water source, so it cannot have a rank here.",
      locality: "How hard the school is to reach, on the study's six steps.",
    } as const,
    chooseProvince: "Choose a province",
    chooseDistrict: "Choose a district",
    otherProvince: "My province is not listed",
    otherDistrict: "My district is not listed",
    typeProvince: "Name of the province",
    typeDistrict: "Name of the district",
    unlisted: "The study has no figure for a district outside its data, so the range of ranks will be wider.",
    missing: "Missing from the record",
    check: (said: string) =>
      /^-?[\d.]+$/.test(said)
        ? `The record gives ${said}. Check it.`
        : `The record gives "${said}", which is not on the study's scale.`,
    choice: (field: ChoiceField, key: string) => CHOICE_WORDS[field][key],
    errors: (n: number) =>
      n === 1
        ? "1 thing to fix before you can see the rank"
        : `${formatCount(n)} things to fix before you can see the rank`,
    problem: problemText,
    submit: "See the rank",
  },

  result: {
    title: "Your schools",
    completed: "Completed by you",
    added: "Added by you, from outside the study",
    main: "Rank under the main method",
    rank: rankText,
    of: (n: number) => `of ${schools(n)}`,
    /** Only when some school in the pool has a range, which one rank does not count. */
    ranges: (n: number) =>
      n === 1
        ? "This counts the schools with one rank. 1 school that has a range of ranks is not counted."
        : `This counts the schools with one rank. ${schools(n)} that have a range of ranks are not counted.`,
    unknown: (parts: readonly ContextPart[]) =>
      `It has a range because the study has no figure here for ${joinList(
        parts.map((p) => CONTEXT[p]),
        "or"
      )}. Nothing is filled in. The range covers ${parts.length === 1 ? "that part" : "each of them"} adding anything from nothing to the most it can.`,
    district: (district: string) => `Its district context is the study's figure for ${district}.`,
    need: "Rank by school need alone",
    needRank: needRankText,
    needShared: (n: number) =>
      `${n < SMALL.length ? capitalise(SMALL[n]) : formatCount(n)} other ${plural(n, "school has", "schools have")} the same school need.`,
    needNote: "This uses only the details below, so no part of it is unknown.",
    between: "The schools next to it",
    betweenNote: "Their ranks here count your schools too, so they can differ from the list.",
    above: "Just above",
    below: "Just below",
    neighbour: (rank: number, name: string) => `${ordinal(rank)}, ${name}`,
    yours: "yours",
    first: "No school is above it.",
    last: "No school is below it.",
    parts: "What each part of school need adds",
    partHead: "Part of school need",
    enteredHead: "Detail used",
    addsHead: "Adds to the score",
    part: (part: NeedPart) => PARTS[part],
    total: "All five parts",
    most: (most: string) => `The most school need can add is ${most}.`,
    entered: (part: NeedPart, d: OwnSchool["details"], facilities: number) => {
      switch (part) {
        case "permanent_classroom_deficit":
          return `${formatCount(d.permanent_classrooms)} of ${formatCount(d.total_classrooms)} classrooms permanent`;
        case "teacher_housing_deficit":
          return `${formatCount(d.teacher_houses)} ${plural(d.teacher_houses, "house", "houses")} for ${formatCount(d.teachers)} ${plural(d.teachers, "teacher", "teachers")}`;
        case "facility_presence_deficit":
          return `${facilities} of 6 facility types`;
        case "service_deficit":
          return `${POWER[d.power_source]}. ${WATER[d.water_source]}`;
        case "locality_disadvantage":
          return LOCALITY[d.locality];
      }
    },
    /** On every result, so a screenshot of one says whose figure it is. */
    own: "These are your own figures, not the study's. No one has checked them.",
    moved: {
      listed: "The study's list now has this school, with its own record. See its rank there.",
      gone: "The study's data no longer has this school, so it has no rank here.",
      joined:
        "The study's data now has a school with this name, so yours is not counted. If it is another school, edit its name.",
    } satisfies Record<Moved, string>,
    seeCard: "See it in the list",
    edit: "Edit",
    remove: "Remove",
    send: "Send to the research team",
    /** A button's name for a screen reader, where several schools each have one. */
    forSchool: (action: string, name: string) => `${action}: ${name}`,
    download: "Download as a spreadsheet",
    removeAll: "Remove all",
    /** After a removal: what was already sent is not the browser's to delete. */
    removed: (name: string, reached: Reached) => `Removed ${name}.${stillSent(reached)}`,
    removedAll: (n: number, reached: Reached) => `Removed your ${schools(n)}.${stillSent(reached)}`,
    sentOn: (day: string) =>
      `Sent to the research team on ${day}. They check it first, and nothing in this tool changes until they do.`,
    /** A Send with no answer, until one that has. */
    maybeSent:
      "You tried to send this school and no answer came back, so it may or may not have reached the research team.",
    changed: (day: string) =>
      `You sent this school on ${day} and changed it later. The changes have not been sent.`,
    sendChanges: "Send the changes",
    undo: "Undo",
    restored: "Put back.",
    downloaded: "Downloaded your schools.",
    /** Read out when a rank is worked out. */
    said: (name: string, rank: Rank) => `${name} would be ${rankText(rank)} of ${schools(rank.of)}.`,
    notKept:
      "This browser is not keeping what you enter here. It lasts until you close or reload the page, so download any school you want to keep.",
  },

  /** Asked only of a reader who sends a school. The tool does not check who they are, and never says it has. */
  sender: {
    back: "Back to the rank",
    title: "Who is sending this?",
    lead: "The research team uses this to check the details with you.",
    labels: SENDER_LABELS,
    /** Before the button: what leaves, where it goes and why. The link goes to the privacy page. */
    what: "Send shares these three and the school's details with the research team, who store them to check them.",
    privacy: "How your details are kept",
    kept: "This tab remembers these for your next school, until you close it or remove your schools.",
    errors: (n: number) =>
      n === 1 ? "1 thing to fix before you can send" : `${formatCount(n)} things to fix before you can send`,
    problem: senderProblem,
    send: "Send",
    sending: "Sending",
    again: "Try again",
    byEmail: "Send by email instead",
    notSent: (not: NotSent) => (not.why === "unsure" ? "No answer from the site" : "Not sent"),
    /** What happened and what to do. Everything typed is still there, whatever the reason. */
    why: notSentText,
    copyFirst: "These details are too long for an email link. Copy them, open the email and paste them in.",
    details: "The details to paste",
    copy: "Copy the details",
    copied: "Copied",
    copyByHand: "That did not copy. Select the text above and copy it by hand.",
    openEmail: "Open the email",
  },

  file: {
    name: (day: string) => `rise-png-your-schools-${day}.csv`,
    made: (day: string, version: string) =>
      `Schools entered by a reader on ${day}, ranked against data version ${version} under the main method.`,
    own: "These are the reader's own figures. They are not study results, and no one has checked them.",
    columns: {
      school: "School",
      id: "School ID",
      province: LABELS.province,
      district: LABELS.district,
      how: "How it was entered",
      rank: "Rank under the main method",
      of: "Schools counted",
      need: "Rank by school need alone",
      needOf: "Schools counted by need",
    },
    completed: "Completed study school",
    added: "Added from outside the study",
    detail: detailText,
  },

  mail: {
    /** Who sent it, in the message and as the file's columns. */
    sender: {
      name: "Sender's name",
      email: "Sender's email",
      organisation: "Sender's organisation",
    } satisfies Record<SenderField, string>,
    subject: (school: OwnSchool) =>
      school.kind === "study"
        ? `Missing details: ${school.name} (${school.id})`
        : `New school: ${school.name}`,
    line: (label: string, value: string) => `${label}: ${value}`,
    id: "School ID",
    version: "Data version",
    day: "Entered on",
    outside: "This school is not in the study.",
    /** Beside a detail the reader changed, what the record holds. */
    was: (value: string, said: string | null) => `${value} (record: ${said ?? "blank"})`,
    rank: (rank: Rank) => `Rank the tool showed: ${rankText(rank)} of ${schools(rank.of)}, not checked`,
    know: "How I know: ",
    /** When the details do not fit in the link. */
    paste: "Paste the details you copied here: ",
    plainSubject: "Details of a school",
  },
});

/** Where a school is, in one line: "North One, North Province". Blank parts are left out. */
export const whereText = (school: Pick<QueueSchool, "province" | "district">): string =>
  [school.district, school.province].filter(Boolean).join(", ");
