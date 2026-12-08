/**
 * The form's checks, the browser's stores and the panel's words. The ranks are in parity.test.ts, and the panel itself in
 * e2e/screening-fill.spec.ts. Failure modes, each with the test that catches it:
 *  1. A value the method cannot use, or a slip such as "1.5", "-2" or "12a", gets through, or a true one is refused: 0
 *     libraries, more houses than teachers                                 -> "a count..."
 *  2. More permanent classrooms than classrooms is clipped in silence      -> "permanent classrooms..."
 *  3. A new school takes the name of another, however it is spelled, so one name stands for two schools; or an edit is
 *     refused for its own name                                             -> "a new school's name..."
 *  4. Storage that is blocked, full or holds junk breaks the page, loses what the reader just entered, or says it was
 *     kept                                                                 -> "storage..."
 *  5. Two tabs overwrite each other                                        -> "two tabs..."
 *     A draft does not come back after a reload, or a broken one breaks the form -> "what is typed..."
 *     Who is sending gets through blank, as no address or with a line of its own; a real address is turned away; it
 *     misses the email or the file, or runs in a spreadsheet; it outlives its clearing -> "who is sending..."
 *  6. A string breaks the writing rules: a banned word, a dash, "place" for a rank
 *                                                                          -> "every string..."
 *  7. An email longer than email programs take in a link is cut, and details are lost -> "an email..."
 *  8. The body sent is not the one the API takes, or characters are counted another way; a change after sending looks
 *     sent                                                                  -> "what is sent..."
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { YOUR_SCHOOLS } from "@/lib/screening/copy/your-schools";
import { csvRows } from "@/lib/screening/method/top-csv";
import { parseWith } from "@/lib/screening/schema";
import { inputsResponse, resultsResponse, rulesResponse } from "@/lib/screening/types";
import { type Draft, type FormField, type FormSchool, checkDraft, draftFor } from "@/lib/your-schools/form";
import { CHOICES, CHOICE_FIELDS, DETAIL_FIELDS, NEED_PARTS } from "@/lib/your-schools/needs";
import { CONTEXT_PARTS, type OwnSchool, readStudy, standingsOf } from "@/lib/your-schools/ranks";
import { DRAFTS_KEY, NEW_DRAFT, createDraftsStore } from "@/lib/your-schools/drafts";
import { LIMITS } from "@/lib/your-schools/limits";
import { MAIL_MAX, ownSchoolLink, ownSchoolMail, ownSchoolsCsv } from "@/lib/your-schools/send";
import { submissionOf } from "@/lib/your-schools/submit";
import {
  NO_SENDER,
  SENDER_FIELDS,
  SENDER_KEY,
  type Sender,
  checkSender,
  createSenderStore,
} from "@/lib/your-schools/sender";
import { OWN_SCHOOLS_KEY, createOwnSchoolsStore, parseOwnSchools } from "@/lib/your-schools/store";

import { readFixture } from "../screening/fixtures";
import { Corpus } from "../screening/copy/helpers";

const study = readStudy(
  parseWith(rulesResponse, readFixture("rules.json"), "rules"),
  parseWith(resultsResponse, readFixture("results/additive_no_u.json"), "results"),
  parseWith(inputsResponse, readFixture("inputs.json"), "inputs")
)!;
const NEW: FormSchool = { kind: "new", saved: null };
const FILLED: Draft = {
  name: "Example Hill",
  province: "North Province",
  district: "North One",
  total_classrooms: "8",
  permanent_classrooms: "2",
  teachers: "12",
  teacher_houses: "3",
  libraries: "1",
  workshops: "0",
  practical_skills_buildings: "0",
  home_economics_buildings: "0",
  computer_labs: "0",
  specialized_classrooms: "0",
  power_source: "solar",
  water_source: "tank",
  locality: "remote",
};
const check = (change: Partial<Draft>, school = NEW, own: readonly OwnSchool[] = []) =>
  checkDraft({ ...FILLED, ...change }, school, study, own, () => "new-1");
const problems = (...args: Parameters<typeof check>) => {
  const got = check(...args);
  return got.ok ? {} : Object.fromEntries(got.problems);
};
const example = (change: Partial<Draft> = {}) => {
  const got = check(change);
  if (!got.ok) throw new Error("the example does not pass its own form");
  return got.school as OwnSchool & { kind: "new" };
};

describe("the form's checks", () => {
  it.each<[string, FormField, string, string | null]>([
    ["nothing", "teachers", "", "count"],
    ["a part", "teachers", "1.5", "count"],
    ["a negative", "workshops", "-2", "count"],
    ["letters", "workshops", "12a", "count"],
    ["a number written another way", "teachers", "1e3", "count"],
    ["a slip of the finger", "teachers", "99999", "count-high"],
    ["0 classrooms", "total_classrooms", "0", "above-zero"],
    ["0 teachers", "teachers", "0", "above-zero"],
    ["0 libraries", "libraries", "0", null],
    ["spaces around it", "teachers", " 7 ", null],
    ["more houses than teachers", "teacher_houses", "40", null],
  ])("a count: %s", (_what, field, text, problem) => {
    // 0 classrooms with 2 permanent ones has one thing wrong, not two.
    expect(problems({ [field]: text })).toEqual(problem ? { [field]: problem } : {});
  });

  it("permanent classrooms above the total are told to the reader, and equal to it are fine", () => {
    expect(problems({ permanent_classrooms: "9" })).toEqual({ permanent_classrooms: "permanent-over-total" });
    expect(problems({ permanent_classrooms: "8" })).toEqual({});
  });

  it("a new school's name is its own, however another is spelled", () => {
    expect(problems({ name: " \u200b" })).toEqual({ name: "name-missing" });
    // What cleaning leaves is what is checked, so nothing is saved with an empty name.
    for (const nothing of ["\u0001", "\ud83c", " \u0007 \ud83c"])
      for (const field of ["name", "province", "district"] as const)
        expect(problems({ [field]: nothing })).toEqual({ [field]: `${field}-missing` });
    // Characters that show nothing are no name; one that turns the text round is refused; a joiner inside a word stays.
    for (const field of ["name", "province", "district"] as const) {
      expect(problems({ [field]: "\u3164\u2800" })).toEqual({ [field]: `${field}-missing` });
      expect(problems({ [field]: "Example \u202elliH" })).toEqual({ [field]: "characters" });
      expect(problems({ [field]: "\u0646\u0645\u06cc\u200c\u0634\u0648\u062f" })).toEqual({});
    }
    expect(problems({ name: "sample  school 08 " })).toEqual({ name: "name-in-study" });
    expect(problems({ name: "SAMPLE SCHOOL 21" })).toEqual({ name: "name-in-queue" });
    const saved = example();
    expect(problems({ name: "example hill" }, NEW, [saved])).toEqual({ name: "name-yours" });
    expect(problems({}, { kind: "new", saved }, [saved])).toEqual({});
  });

  it("an empty form lists every box, and the district only once there is a province to choose it from", () => {
    const empty = checkDraft(draftFor(NEW), NEW, study, [], () => "new-1");
    expect(empty.ok ? [] : [...empty.problems.keys()]).toEqual(["name", "province", ...DETAIL_FIELDS]);
    expect(problems({ district: "" })).toEqual({ district: "district-missing" });
  });
});

describe("what the browser keeps", () => {
  function memory(start: Record<string, string> = {}) {
    const held = new Map(Object.entries(start));
    return {
      held,
      getItem: (key: string) => held.get(key) ?? null,
      setItem: (key: string, value: string) => void held.set(key, value),
      removeItem: (key: string) => void held.delete(key),
    };
  }
  const refuse = () => {
    throw new Error("refused");
  };

  it("storage that holds junk reads as the schools in it that are whole", () => {
    const good = example();
    const bad = [
      { ...good, id: "a", details: { ...good.details, teachers: 0 } },
      { ...good, id: "b", details: { ...good.details, locality: "nowhere" } },
      { ...good, id: "c", district: undefined },
      null,
      "x",
    ];
    for (const [text, schools] of [
      ["not json", []],
      ['{"a":1}', []],
      [JSON.stringify([...bad, good]), [good]],
    ] as const)
      expect(createOwnSchoolsStore(memory({ [OWN_SCHOOLS_KEY]: text })).snapshot()).toEqual({
        schools,
        kept: true,
      });
  });

  it.each([
    ["absent", null],
    ["blocked to read", { getItem: refuse, setItem: refuse, removeItem: refuse }],
    ["full", { ...memory(), setItem: refuse }],
  ])(
    "storage that is %s still holds the schools while the page is open, and says they are not kept",
    (_what, storage) => {
      const store = createOwnSchoolsStore(storage);
      const [one, two] = [example(), { ...example({ name: "Another" }), id: "new-2" }];
      store.save(one);
      store.save(two);
      expect(store.snapshot()).toEqual({ schools: [one, two], kept: false });
      store.remove([one.id]);
      expect(store.snapshot().schools).toEqual([two]);
    }
  );

  it("storage that stopped taking writes never brings back a school the page said it removed", () => {
    const [one, two] = [example(), { ...example({ name: "Another" }), id: "new-2" }];
    const storage = memory({ [OWN_SCHOOLS_KEY]: JSON.stringify([one, two]) });
    const store = createOwnSchoolsStore({ ...storage, setItem: refuse });
    store.save({ ...one, name: "Renamed" });
    expect(store.snapshot().kept).toBe(false);
    store.remove([two.id]);
    // What a reload would read.
    const ids = parseOwnSchools(storage.getItem(OWN_SCHOOLS_KEY)).map((s) => s.id);
    expect(ids).not.toContain(two.id);
    store.remove([one.id]);
    expect(storage.held.size).toBe(0);
  });

  it("storage that was full once and has room again keeps the schools, and says so", () => {
    const storage = memory();
    let full = true;
    const store = createOwnSchoolsStore({
      ...storage,
      setItem: (key, value) => (full ? refuse() : storage.setItem(key, value)),
    });
    store.save(example());
    expect(store.snapshot().kept).toBe(false);
    full = false;
    store.save({ ...example({ name: "Another" }), id: "new-2" });
    expect(store.snapshot().kept).toBe(true);
    expect(parseOwnSchools(storage.getItem(OWN_SCHOOLS_KEY))).toHaveLength(2);
  });

  it("text cut in the middle of a character, and a second school with one id, are left out", () => {
    const good = example();
    const cut = { ...good, id: "cut", name: "School \ud83c" };
    expect(parseOwnSchools(JSON.stringify([good, cut, { ...good, name: "Twin" }]))).toEqual([good]);
    // Typed into the form, the half character goes, so the email can be written.
    const typed = check({ name: "School \ud83c" });
    expect(typed.ok && typed.school.name).toBe("School");
  });

  it("two tabs keep each other's schools, and each hears of the other's", () => {
    const storage = memory();
    const heard: ((event: { key: string | null }) => void)[] = [];
    const one = createOwnSchoolsStore(storage, {
      addEventListener: (_type, listener) => heard.push(listener),
    });
    const two = createOwnSchoolsStore(storage);
    const [a, b] = [example(), { ...example({ name: "Another" }), id: "new-2" }];
    one.save(a);
    two.save(b);
    expect(two.snapshot().schools).toEqual([a, b]);
    heard.forEach((tell) => tell({ key: OWN_SCHOOLS_KEY }));
    expect(one.snapshot().schools).toEqual([a, b]);
    one.remove([a.id, b.id]);
    expect(storage.held.size).toBe(0);
  });
});

describe("what is typed and not saved", () => {
  const blocked = {
    getItem: () => {
      throw new Error("refused");
    },
    setItem: () => {
      throw new Error("refused");
    },
  };
  const item = { id: NEW_DRAFT, name: "Example Hill", draft: FILLED };

  it("a tab that reloads reads it back, and junk or a draft with a box missing reads as none", () => {
    const held = new Map<string, string>();
    const tab = {
      getItem: (key: string) => held.get(key) ?? null,
      setItem: (key: string, value: string) => void held.set(key, value),
    };
    const store = createDraftsStore(tab);
    store.put(item);
    store.put({ ...item, name: "Example Hills" });
    store.showAdded("new-1");
    expect(createDraftsStore(tab).snapshot()).toEqual({
      unfinished: [{ ...item, name: "Example Hills" }],
      added: "new-1",
    });
    store.drop(NEW_DRAFT);
    expect(createDraftsStore(tab).snapshot().unfinished).toEqual([]);
    const short = Object.fromEntries(Object.entries(FILLED).filter(([field]) => field !== "teachers"));
    for (const text of [
      "not json",
      "[]",
      JSON.stringify({ unfinished: [null, { ...item, draft: short }] }),
    ]) {
      held.set(DRAFTS_KEY, text);
      expect(createDraftsStore(tab).snapshot().unfinished, text).toEqual([]);
    }
  });

  it("storage that refuses it leaves it in the page", () => {
    const store = createDraftsStore(blocked);
    store.put(item);
    expect(store.snapshot().unfinished).toEqual([item]);
  });
});

const ANNA: Sender = {
  name: "Anna Example",
  email: "anna@example.org",
  organisation: "Example Education Office",
};

describe("what is sent", () => {
  const SENT = JSON.parse(
    readFileSync(path.resolve(__dirname, "../../e2e/fixtures/submissions.json"), "utf8")
  ).requests;

  it("is exactly the body the API's own tests store", () => {
    const added = example();
    const version = "synthetic-fixture-v1";
    expect({ id: SENT.new.id, ...submissionOf(added, version, ANNA) }).toEqual(SENT.new);
    const completed: OwnSchool = { kind: "study", id: "PNG-SEC-9001", name: "Any", details: added.details };
    expect({ id: SENT.study.id, ...submissionOf(completed, version, ANNA) }).toEqual(SENT.study);
    // The mark of an earlier Send is the browser's own.
    const sent = { ...added, sent: { at: "2026-12-08T09:30:00Z", changed: true } };
    expect(submissionOf(sent, version, ANNA)).toEqual(submissionOf(added, version, ANNA));
  });

  it("is marked on the school, and a change after it says so until it is sent again", () => {
    const store = createOwnSchoolsStore(null);
    const [school, edited] = [example(), example({ teachers: "13" })];
    const sent = () => store.snapshot().schools[0]?.sent;
    const at = "2026-12-08T09:30:00Z";
    store.save(school);
    store.markSent(school, at);
    expect(sent()).toEqual({ at, changed: false });
    store.save(example());
    expect(sent()).toEqual({ at, changed: false });
    store.save(edited);
    expect(sent()).toEqual({ at, changed: true });
    // Back to what was sent is still a change the team has not been told of twice: only sending clears it.
    store.markSent(edited, at);
    expect(sent()).toEqual({ at, changed: false });
    // Changed while it was on its way: what arrived is not what the reader has now.
    store.markSent(school, at);
    expect(sent()).toEqual({ at, changed: true });
    store.remove([school.id]);
    store.markSent(school, at);
    expect(store.snapshot().schools).toEqual([]);
  });

  it("counts characters as the API and the table do, not as JavaScript's length does", () => {
    const wide = "\u{1f3eb}";
    expect(problems({ name: wide.repeat(LIMITS.school) })).toEqual({});
    expect(problems({ name: wide.repeat(LIMITS.school + 1) })).toEqual({ name: "long" });
    const who = (n: number) => checkSender({ ...ANNA, name: wide.repeat(n) }).ok;
    expect([who(LIMITS.name), who(LIMITS.name + 1)]).toEqual([true, false]);
  });
});

describe("who is sending", () => {
  const wrong = (change: Partial<Sender>) => {
    const got = checkSender({ ...ANNA, ...change });
    return got.ok ? {} : Object.fromEntries(got.problems);
  };

  it.each([
    ["no name", { name: " \u200b " }, { name: "missing" }],
    ["no organisation", { organisation: "" }, { organisation: "missing" }],
    ["a line of its own in a name", { name: "Anna\r\nBcc: x" }, { name: "characters" }],
    ["a line separator", { organisation: "Office\u2028Teachers: 0" }, { organisation: "characters" }],
    ["a tab", { name: "Anna\tExample" }, { name: "characters" }],
    ["text turned round", { name: "Anna \u202eelpmaxE" }, { name: "characters" }],
    ["nothing that shows", { name: "\u200b\u3164" }, { name: "missing" }],
    ["no @", { email: "anna.example.org" }, { email: "email" }],
    ["two @", { email: "anna@office@example.org" }, { email: "email" }],
    ["nothing before the @", { email: "@example.org" }, { email: "email" }],
    ["no dot in the domain", { email: "anna.e@example" }, { email: "email" }],
    ["a space inside", { email: "an na@example.org" }, { email: "email" }],
    ["too long", { name: "x".repeat(101) }, { name: "long" }],
    ["spaces around it", { email: " anna@example.org " }, {}],
    ["plus, dots and an accented domain", { email: "a.b+c@b\u00fccher.example.org" }, {}],
    ["quotes and an ampersand", { name: 'Anna "Ann" O\'Kane', organisation: "Smith & Co" }, {}],
  ])("%s", (_what, change, problems) => {
    expect(wrong(change)).toEqual(problems);
  });

  it("reaches the email and the file whole, guarded from a spreadsheet, and the file does without", () => {
    const sender = { name: '=1+1 "Ann", O\'Kane', email: "+anna@example.org", organisation: "Smith & Co" };
    const checked = checkSender(sender);
    if (!checked.ok) throw new Error("the sender does not pass");
    const school = example();
    const standings = standingsOf(study, [school]);
    const { body } = ownSchoolMail(
      school,
      study,
      standings.get(school.id),
      "8 December 2026",
      checked.sender
    );
    expect(body.split("\r\n")).toEqual(
      expect.arrayContaining([
        "Sender's name: =1+1 \"Ann\", O'Kane",
        "Sender's email: +anna@example.org",
        "Sender's organisation: Smith & Co",
      ])
    );
    const file = (who: Sender | null) =>
      csvRows(ownSchoolsCsv([school], study, standings, "8 December 2026", who));
    const [, , head, row] = file(checked.sender);
    expect(head.slice(-3)).toEqual(["Sender's name", "Sender's email", "Sender's organisation"]);
    expect(row.slice(-3)).toEqual(["'=1+1 \"Ann\", O'Kane", "'+anna@example.org", "Smith & Co"]);
    expect(file(null)[2]).toEqual(head.slice(0, -3));
  });

  it("is kept for the tab until it is cleared, and storage that refuses it changes nothing on screen", () => {
    const held = new Map<string, string>();
    const tab = {
      getItem: (key: string) => held.get(key) ?? null,
      setItem: (key: string, value: string) => void held.set(key, value),
      removeItem: (key: string) => void held.delete(key),
    };
    const store = createSenderStore(tab);
    store.set(ANNA);
    expect(createSenderStore(tab).snapshot()).toEqual(ANNA);
    store.clear();
    expect(store.snapshot()).toEqual(NO_SENDER);
    expect(held.size).toBe(0);
    for (const junk of ["x", "[]", JSON.stringify({ ...ANNA, email: 5 })]) {
      held.set(SENDER_KEY, junk);
      expect(createSenderStore(tab).snapshot(), junk).toEqual(NO_SENDER);
    }
    const refuse = () => {
      throw new Error("refused");
    };
    const blocked = createSenderStore({ getItem: refuse, setItem: refuse, removeItem: refuse });
    blocked.set(ANNA);
    expect(blocked.snapshot()).toEqual(ANNA);
    blocked.clear();
    expect(blocked.snapshot()).toEqual(NO_SENDER);
  });
});

describe("the page's words", () => {
  it("every string passes the workspace's writing rules", () => {
    const corpus = new Corpus();
    const walk = (value: unknown, at: string) => {
      if (typeof value === "string") corpus.add(at, value.trim(), { sentence: /[.?]$/.test(value) });
      else if (value && typeof value === "object")
        for (const [key, inner] of Object.entries(value)) walk(inner, `${at}.${key}`);
    };
    walk(YOUR_SCHOOLS, "YOUR_SCHOOLS");
    const { start, kept, form, result, sender, file, mail } = YOUR_SCHOOLS;
    const { details } = example();
    const said: [string, string, boolean][] = [
      ...(["list", "map", "here"] as const).flatMap((where) =>
        [1, 88].map((n): [string, string, boolean] => [`queue ${n} ${where}`, start.queue(n, where), true])
      ),
      ["filled", start.filled("A School"), false],
      ["kept", kept.toast("A School"), true],
      ["kept, no name", kept.toast(" "), true],
      ...[1, 3].map((n): [string, string, boolean] => [`sender errors ${n}`, sender.errors(n), false]),
      ...SENDER_FIELDS.flatMap((field) =>
        (["missing", "characters", "email", "long"] as const).map((p): [string, string, boolean] => [
          `sender ${field} ${p}`,
          sender.problem(field, p),
          true,
        ])
      ),
      ...[
        [0, 0],
        [1, 0],
        [0, 1],
        [12, 1],
        [13, 0],
      ].map(([m, c]): [string, string, boolean] => [`lead ${m} ${c}`, form.lead(m, c, 13), true]),
      ["leadNew", form.leadNew(13), true],
      ["check number", form.check("0"), true],
      ["check words", form.check("Candles"), true],
      ...[1, 3].flatMap((n): [string, string, boolean][] => [
        [`errors ${n}`, form.errors(n), false],
        [`ranges ${n}`, result.ranges(n), true],
        [`shared ${n}`, result.needShared(n), true],
        ...(["yes", "maybe", "no"] as const).map((reached): [string, string, boolean] => [
          `removed ${n} ${reached}`,
          result.removedAll(n, reached),
          true,
        ]),
      ]),
      ["shared 30", result.needShared(30), true],
      ...(
        [
          "name-missing",
          "characters",
          "name-in-study",
          "name-in-queue",
          "name-yours",
          "province-missing",
          "district-missing",
          "count",
          "count-high",
          "above-zero",
          "permanent-over-total",
          "choice",
        ] as const
      ).map((p): [string, string, boolean] => [
        p,
        form.problem("teachers", p, { total: "8", permanent: "9" }),
        true,
      ]),
      ...CHOICE_FIELDS.flatMap((f) =>
        CHOICES[f].map((key): [string, string, boolean] => [`${f} ${key}`, form.choice(f, key), false])
      ),
      ...CONTEXT_PARTS.map((p): [string, string, boolean] => [`unknown ${p}`, result.unknown([p]), true]),
      ["unknown all", result.unknown(CONTEXT_PARTS), true],
      ["district", result.district("North One"), true],
      ["most", result.most("0.632"), true],
      ...NEED_PARTS.flatMap((p): [string, string, boolean][] => [
        [`part ${p}`, result.part(p), false],
        [`entered ${p}`, result.entered(p, details, 1), false],
      ]),
      ["said", result.said("A School", { kind: "range", first: 3, last: 9, of: 125 }), true],
      ["sentOn", result.sentOn("8 December 2026"), true],
      ["changed", result.changed("8 December 2026"), true],
      ...(["offline", "unsure", "full", "down", "session", "listed", "moved"] as const).map(
        (why): [string, string, boolean] => [`not sent ${why}`, sender.why({ why }), true]
      ),
      ...(["unsure", "down"] as const).map((why): [string, string, boolean] => [
        `title ${why}`,
        sender.notSent({ why }),
        false,
      ]),
      ["not sent details", sender.why({ why: "details", fields: ["teachers", "email"] }), true],
      ["not sent unnamed", sender.why({ why: "details", fields: ["unheard_of"] }), true],
      ["made", file.made("8 December 2026", "v1"), true],
      ["mail rank", mail.rank({ kind: "range", first: 3, last: 3, of: 125 }), false],
    ];
    for (const [at, text, sentence] of said) corpus.add(at, text, { sentence });
    expect(corpus.problems).toEqual([]);
    expect(corpus.checked).toBeGreaterThan(120);
  });

  /** The longest of everything, in one character: a letter, an accented one, and one outside the first plane. */
  const longest = (character: string) => {
    const of = (n: number) => character.repeat(n);
    const school = {
      ...example(),
      name: of(LIMITS.school),
      province: of(LIMITS.school),
      district: of(LIMITS.school),
    };
    const sender = {
      name: of(LIMITS.name),
      email: `${of(LIMITS.email - 12)}@example.org`,
      organisation: of(LIMITS.organisation),
    };
    expect(checkSender(sender).ok).toBe(true);
    return { school, sender };
  };

  it("an email says what the record holds where the reader gave something else, in the record's own words", () => {
    const record = [...study.queue.values()].find((school) => school.name === "Sample School 22")!;
    const form: FormSchool = { kind: "study", record, saved: null };
    const filled = checkDraft(
      { ...draftFor(form), locality: "remote", teachers: "11" },
      form,
      study,
      [],
      () => ""
    );
    if (!filled.ok) throw new Error("the record does not pass once completed");
    const lines = ownSchoolMail(filled.school, study, undefined, "8 December 2026", ANNA).body.split("\r\n");
    expect(lines).toEqual(
      expect.arrayContaining([
        "Remoteness: Remote (record: Nowhere)",
        "Teachers: 11 (record: 10)",
        "Houses for teachers: 5",
      ])
    );
  });

  it("an email that fits its link holds every detail in it", () => {
    const school = example();
    const { href, copy } = ownSchoolLink(school, study, undefined, "8 December 2026", ANNA);
    expect(copy).toBeNull();
    expect(href.length).toBeLessThanOrEqual(MAIL_MAX);
    expect(decodeURIComponent(href)).toContain("Sender's organisation: Example Education Office");
  });

  it("an email with the longest values in plain letters is whole, in its link or in the text to paste", () => {
    const { school, sender } = longest("a");
    const standing = standingsOf(study, [school]).get(school.id);
    const { href, copy } = ownSchoolLink(school, study, standing, "8 December 2026", sender);
    expect(href.length).toBeLessThanOrEqual(MAIL_MAX);
    for (const value of [school.name, school.province, school.district, ...Object.values(sender)])
      expect(copy ?? decodeURIComponent(href)).toContain(value);
  });

  it.each([
    ["signs a link must escape", "&"],
    ["accented letters", "\u00e9"],
    ["characters outside the first plane", "\u{1f3eb}"],
  ])(
    "an email with the longest values, in %s, is never cut: the link is short and the text is whole",
    (_w, c) => {
      const { school, sender } = longest(c);
      const { href, copy } = ownSchoolLink(school, study, undefined, "8 December 2026", sender);
      const { subject, body } = ownSchoolMail(school, study, undefined, "8 December 2026", sender);
      const whole = encodeURIComponent(subject).length + encodeURIComponent(body).length;
      expect(whole).toBeGreaterThan(MAIL_MAX);
      expect(href.length).toBeLessThanOrEqual(MAIL_MAX);
      expect(copy).toBe(body);
      for (const value of [school.name, school.province, school.district, ...Object.values(sender)])
        expect(copy).toContain(value);
    }
  );
});
