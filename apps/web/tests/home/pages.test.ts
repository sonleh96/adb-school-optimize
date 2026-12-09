/**
 * The public pages beside the homepage: the method, about and privacy. Anyone can open them, with sign-in on or off.
 *
 * Failure modes, each with the test that catches it:
 *  1. A string breaks the workspace's writing rules: a banned word, a rule letter without its name, a dash, a curly
 *     quote, a sentence without its full stop                              -> "every string passes..."
 *  2. A page names a school or states a count of schools: the worked example of How this works, which names a real
 *     school when the tool has data, or a sentence built with counts       -> "no page names a school..."
 *     The method page's leave-one-part-out chart counts how many of the first 20 stay, on purpose; its figures hold
 *     no school's name (scripts/test_write_method_omissions.py) and tests/home/omissions.test.ts guards its words.
 *  3. A page reads data while it is built or served: a module it imports fetches, or reads the server's settings,
 *     as the homepage's counts do                                          -> "nothing a public page imports..."
 *  4. A page writes words in its source, outside these guards              -> tests/home/page.test.ts
 * The technical guide's own text is technical, so only its heading is here; e2e/guide.spec.ts reads the page.
 * The what changed page states totals of schools on purpose, so tests/home/changes.test.ts guards its words.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { ABOUT, GUIDE, METHOD, PRIVACY } from "@/lib/home/pages";
import { BANNED } from "@/lib/screening/copy/banned";
import { HOW_IT_WORKS } from "@/lib/screening/copy/explainer";

import { Corpus, textProblems } from "../screening/copy/helpers";

const ROOT = path.resolve(__dirname, "../..");
const PAGES = ["method", "guide", "changes", "about", "privacy"].map((page) => `app/${page}/page.tsx`);

/** Every string a page's copy holds, with its path. Keys that hold addresses or ids are not words. */
function strings(value: unknown, at: string): [string, string][] {
  if (typeof value === "string") return [[at, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${at}[${i}]`));
  if (value && typeof value === "object")
    return Object.entries(value)
      .filter(([k]) => k !== "id" && k !== "href")
      .flatMap(([k, v]) => strings(v, `${at}.${k}`));
  return [];
}

/** Keys whose strings are sentences. Every other string is a label or a heading. */
const SENTENCE =
  /\.(?:lead|body|note|line|description|text|statement|listNote|who)$|\.(?:sentences|items|paragraphs)\[\d+\]$/;
const isSentence = (at: string, text: string) =>
  (SENTENCE.test(at) || /[.?]$/.test(text)) && !/\.(?:title|term|label)$/.test(at);

const ALL = [
  ...strings(METHOD, "METHOD"),
  ...strings(GUIDE, "GUIDE"),
  ...strings(ABOUT, "ABOUT"),
  ...strings(PRIVACY, "PRIVACY"),
];

describe("the public pages' words", () => {
  it("every string passes the workspace's writing rules", () => {
    const corpus = new Corpus();
    // The privacy page talks about the sign-in code by its name, the one word of the banned list it needs: the list
    // bars "code" because a scale the study set is not a code. Every other banned word stays barred there.
    const codeBan = BANNED.find((b) => b.pattern.test("code"));
    expect(codeBan).toBeDefined();
    for (const [at, text] of ALL) {
      const sentence = isSentence(at, text);
      if (!at.startsWith("PRIVACY")) {
        corpus.add(at, text, { sentence });
        continue;
      }
      corpus.add(at, text, { sentence, plain: false });
      for (const b of BANNED)
        if (b !== codeBan && b.pattern.test(text)) corpus.problems.push(`${at}: banned word ${b.pattern}`);
    }
    expect(corpus.problems).toEqual([]);
    expect(corpus.checked).toBeGreaterThan(80);
    // The guard can see what it bars.
    expect(textProblems("A school at risk — failed.")).not.toEqual([]);
  });

  it("no page names a school or states a count of schools", () => {
    // How this works without data: no worked example, and no sentence with a count of schools in it.
    const limits = HOW_IT_WORKS.find((s) => s.key === "limits")!.sentences;
    expect(limits.some((t) => t.startsWith("For example"))).toBe(false);
    for (const [at, text] of ALL) {
      expect(text, at).not.toMatch(/PNG-SEC/i);
      // A number next to "school" or "record" would be a count: "1,284 schools", "the 16 schools". "The first 20
      // schools" is the cut-off the method page's leave-one-part-out chart counts against, not a count of the data.
      expect(text, at).not.toMatch(
        /(?<![\d.])(?<!(?:first|top) )\d[\d,]*(?![\d.,]*\.\d)\s+(?:\w+\s+)?(?:schools?|records?)\b/i
      );
      // A decimal pair would be a point on a map.
      expect(text, at).not.toMatch(/-?\d{1,3}\.\d{3,}/);
    }
    // The method page carries the whole of How this works, less its source line, which has a section of its own.
    const carried = METHOD.full.sections.flatMap((s) => s.sentences);
    const source = METHOD.sources.paragraphs[0];
    expect([...carried, source].sort()).toEqual(HOW_IT_WORKS.flatMap((s) => s.sentences).sort());
  });

  it("nothing a public page imports fetches data or reads the server's settings", () => {
    const seen = new Set<string>();
    const resolve = (from: string, spec: string): string | null => {
      let base: string;
      if (spec.startsWith("@/")) base = path.join(ROOT, spec.slice(2));
      else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
      else return null; // a package
      for (const ext of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
        try {
          readFileSync(base + ext);
          return base + ext;
        } catch {
          // try the next extension
        }
      }
      return null; // a stylesheet or a picture
    };
    const walk = (file: string) => {
      if (seen.has(file) || !/\.tsx?$/.test(file)) return;
      seen.add(file);
      const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
      source.forEachChild((node) => {
        if (
          (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
          node.moduleSpecifier &&
          ts.isStringLiteral(node.moduleSpecifier) &&
          !(ts.isImportDeclaration(node) && node.importClause?.isTypeOnly)
        ) {
          const next = resolve(file, node.moduleSpecifier.text);
          if (next) walk(next);
        }
      });
    };
    for (const page of PAGES) walk(path.join(ROOT, page));
    expect(seen.size).toBeGreaterThan(10);
    const READS = /\bfetch\(|process\.env|from "next\/headers"|useQuery|readHomeCounts/;
    const offenders = [...seen]
      .filter((file) => READS.test(readFileSync(file, "utf8")))
      .map((f) => path.relative(ROOT, f));
    expect(offenders).toEqual([]);
  });
});
