#!/usr/bin/env python3
"""Build the technical guide's PDF and web page from the same chapters, and write both into the web app.

    python3 docs/technical-guide/build.py [--pandoc <path>] [--tectonic <path>]

README.md beside this file lists the tools it needs. `guide.lua` gives both outputs the same numbers and turns every
reference into a link. The build stops, and leaves the app as it was, when the text breaks one of the checks below or
an output loses something.
"""

import argparse
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
APP = HERE.parents[1] / "apps/web"
TITLE = "Technical guide: school inspection screening for Papua New Guinea"
SUBTITLE = "Method, data and web app"
DATE = "9 December 2026"
EPOCH = "1796774400"  # 9 December 2026, so the same text gives the same file
READER = "markdown+table_attributes-raw_html"

# What the app serves. The PDF sits at the root of public/, at an address the app's proxy opens to everyone.
CONTENT = "lib/home/guide.generated.ts"
FACTS = "lib/home/guide-facts.generated.ts"
PICTURES = "public/images/guide"
APP_PDF = "public/technical-guide.pdf"
PICTURE_WIDTH = 2000



def service_name() -> str:
    """The data service no reader-visible text names. Its name stands in the app once, in the API's contract string."""
    return re.search(r'locationData: "([a-z]+)_', (APP / "lib/screening/types.ts").read_text())[1]


# Never in the text, the page or the PDF.
NAMES = [
    (re.compile(service_name(), re.I), "names the data service"),
    (re.compile(r"PNG-\d{4}\.\d"), "names the data service's release"),
]
FORBIDDEN = [
    *NAMES,
    (re.compile("[\u2013\u2014]|[^\\s|]\\s--?\\s"), "has a dash"),
    (re.compile("[‘’“”]"), "has a curly quote"),
    (re.compile(r"PNG-SEC-", re.I), "holds a school ID"),
    (re.compile(r"-\d{1,2}\.\d{3,}\s*,\s*1[45]\d\.\d{3,}|1[45]\d\.\d{3,}\s*,\s*-\d{1,2}\.\d{3,}"), "gives coordinates"),
    (re.compile(r"\b[\w-]+\.(?:supabase\.co|run\.app)\b|\beyJ[\w-]{20,}"), "gives a service address or a key"),
    (re.compile(r"\b(?:TODO|TBD|FIXME|XXX)\b"), "is unfinished"),
]


def fail(message: str) -> None:
    sys.exit(f"build.py: {message}")


def run(command: list, **options) -> subprocess.CompletedProcess:
    done = subprocess.run([str(part) for part in command], capture_output=True, text=True, **options)
    if done.returncode:
        fail(f"{Path(str(command[0])).name} stopped:\n{done.stdout[-2000:]}\n{done.stderr[-6000:]}")
    return done


def chapters(folder: Path) -> list[Path]:
    files = sorted(folder.glob("[0-9][0-9]-*.md"))
    if not files:
        fail(f"no chapters in {folder}")
    return files


def check_source(files: list[Path]) -> None:
    problems = []
    for file in files:
        code = maths = False
        for number, line in enumerate(file.read_text().splitlines(), 1):
            if line.startswith("```"):
                code = not code
            # A minus sign in maths and a command's own options are not dashes.
            words = "" if code or maths or line.startswith("$$") else re.sub(r"`[^`]*`|\$[^$]*\$", "x", line)
            if not code and line.count("$$") == 1:
                maths = not maths
            for pattern, why in FORBIDDEN:
                if pattern.search(words if why == "has a dash" else line):
                    problems.append(f"{file.name}:{number} {why}: {line.strip()[:110]}")
    if problems:
        fail("the chapters need fixing:\n  " + "\n  ".join(problems))


def pandoc(tool: str, files: list[Path], to: str, *more) -> tuple[str, dict[str, int]]:
    """The chapters in one format, and how many tables and figures the filter numbered."""
    smart = "+smart" if to == "latex" else "-smart"
    done = run(
        [tool, "--from", READER + smart, "--to", to, "--lua-filter", HERE / "guide.lua", "--wrap=none",
         "--fail-if-warnings", *more, *files],
        cwd=HERE,
    )
    tables, figures = re.search(r"counts: (\d+) tables, (\d+) figures", done.stderr).groups()
    return done.stdout, {"Table": int(tables), "Figure": int(figures)}


# The PDF ----------------------------------------------------------------------------------------------------------


def build_pdf(tools: argparse.Namespace, files: list[Path], output: Path) -> None:
    tex, counts = pandoc(
        tools.pandoc, files, "latex", "--standalone", "--template", HERE / "template.tex", "--top-level-division=section",
        "--syntax-highlighting=none", "-V", f"title={TITLE}", "-V", f"subtitle={SUBTITLE}", "-V", f"date={DATE}",
        "-V", f"figures={HERE}/", "-V", "heading=" + TITLE.replace(": ", ":\\\\[4pt] "),
    )
    with tempfile.TemporaryDirectory() as scratch:
        source = Path(scratch) / "technical_guide.tex"
        source.write_text(tex)
        run(
            [tools.tectonic, "--keep-logs", "--outdir", scratch, source],
            env={**os.environ, "SOURCE_DATE_EPOCH": EPOCH},
        )
        log = source.with_suffix(".log").read_text(errors="replace")
        problems = re.findall(r"^Missing character:.*$", log, re.M)
        problems += re.findall(r"^LaTeX Warning: (?:Reference|Hyper reference|Label).*$", log, re.M)
        # Under 2 pt is not visible. Anything more is a line, a table or an equation past the margin.
        for match in re.finditer(r"^Overfull \\hbox \((\d+\.\d+)pt too wide\).*\n.*", log, re.M):
            if float(match[1]) > 2:
                problems.append(match[0])
        if problems:
            kept = Path(tempfile.gettempdir()) / "technical_guide.failed.tex"
            kept.write_text(tex)
            fail("the PDF has problems:\n  " + "\n  ".join(problems) + f"\n  source kept at {kept}")
        built = source.with_suffix(".pdf")
        check_pdf(built, counts)
        shutil.copyfile(built, output)


def pages(pdf: Path) -> int:
    return int(re.search(r"^Pages:\s+(\d+)", run(["pdfinfo", pdf]).stdout, re.M)[1])


def check_pdf(pdf: Path, counts: dict[str, int]) -> None:
    """LaTeX numbers the captions itself, so read them back: each kind must run 1, 2, 3 as the filter's references do."""
    text = run(["pdftotext", "-layout", pdf, "-"]).stdout
    for pattern, why in NAMES:
        if pattern.search(text + run(["pdfinfo", pdf]).stdout):
            fail(f"the PDF {why}")
    for word, wanted in counts.items():
        found = [int(n) for n in re.findall(rf"^\s*{word} (\d+): ", text, re.M)]
        if found != list(range(1, wanted + 1)):
            fail(f"the PDF's {word.lower()} captions are numbered {found}, not 1 to {wanted}")


# The web page -----------------------------------------------------------------------------------------------------


class Check(HTMLParser):
    """A piece of the page goes in whole, so it must close what it opens, and may hold no script."""

    VOID = {"br", "hr", "img", "col", "wbr"}

    def __init__(self) -> None:
        super().__init__()
        self.open: list[str] = []
        self.ids: list[str] = []
        self.links: list[str] = []
        self.text: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "iframe", "object", "embed", "img"}:
            fail(f"the page's text holds a <{tag}>")
        for name, value in attrs:
            if name.startswith("on"):
                fail(f"the page's text holds a script: {name}={value}")
            if name == "id":
                self.ids.append(value)
            if name == "href":
                self.links.append(value)
        if tag not in self.VOID:
            self.open.append(tag)

    def handle_endtag(self, tag):
        if not self.open or self.open.pop() != tag:
            fail(f"a piece of the page closes a <{tag}> it did not open")

    def handle_data(self, data):
        self.text.append(data)


def clean(text: str) -> str:
    # pandoc keeps each equation's LaTeX beside its MathML; the page shows the MathML alone.
    text = re.sub(r"<annotation encoding=\"application/x-tex\">.*?</annotation>", "", text, flags=re.S)
    text = re.sub(r"</?semantics>", "", text)
    # As TeX sets them: a thin space between a function's name and a bare argument, and aligned lines at full size.
    text = re.sub(r"(<mo>&#8289;</mo></mrow>|<mo>\u2061</mo></mrow>)(?=<m[ni]\b)", r'\1<mspace width="0.167em"></mspace>', text)
    text = text.replace('<mtable><mtr><mtd columnalign="right"', '<mtable displaystyle="true"><mtr><mtd columnalign="right"')
    return text.strip()


def picture(source: Path, folder: Path) -> str:
    """A drawing as its SVG when the PDF's copy has one beside it; a screenshot as WebP, no wider than a sharp screen needs."""
    drawing = source.with_suffix(".svg")
    if drawing.is_file():
        text = drawing.read_text()
        if re.search(r"<script|<foreignObject|\son\w+=", text):
            fail(f"{drawing.name} holds a script")
        shutil.copyfile(drawing, folder / drawing.name)
        return drawing.name
    name = source.stem + ".webp"
    with Image.open(source) as image:
        image = image.convert("RGB")
        if image.width > PICTURE_WIDTH:
            image = image.resize((PICTURE_WIDTH, round(image.height * PICTURE_WIDTH / image.width)), Image.LANCZOS)
        image.save(folder / name, "WEBP", quality=90, method=6)
    return name


def build_web(tools: argparse.Namespace, files: list[Path], pdf: Path) -> None:
    page, _ = pandoc(tools.pandoc, files, "html5", "--math-method=mathml")
    if "class=\"math" in page:
        fail("an equation did not become MathML: " + page[page.index('class="math') :][:300])

    check = Check()
    parts = re.split(r"<!--(chapter|figure):(.*?)-->", page, flags=re.S)
    if clean(parts[0]):
        fail("text before the first chapter heading")
    out, names = [], []
    with tempfile.TemporaryDirectory() as scratch:
        for kind, data, text in zip(parts[1::3], parts[2::3], parts[3::3]):
            item = json.loads(data)
            if kind == "chapter":
                check.ids.append(item["id"])
                sections = re.findall(r'<h3 id="([^"]+)">(?:<span data-number="">([\d.]+)</span> )?(.*?)</h3>', text)
                out.append({key: item[key] for key in ("id", "number", "title")} | {"sections": [], "blocks": []})
            else:
                check.ids.append(item["id"])
                source = HERE / item["src"]
                if not item["alt"]:
                    fail(f"figure {item['number']} has no alt text")
                if not source.is_file():
                    fail(f"no picture at {source}")
                names.append(picture(source, Path(scratch)))
                out[-1]["blocks"].append({
                    "kind": "figure", "id": item["id"], "label": f"Figure {item['number']}:", "alt": item["alt"],
                    "caption": clean(item["caption"]), "image": f"@@picture{len(names) - 1}@@",
                })
                check.feed(clean(item["caption"]))
                sections = re.findall(r'<h3 id="([^"]+)">(?:<span data-number="">([\d.]+)</span> )?(.*?)</h3>', text)
            out[-1]["sections"] += [
                {"id": i, "number": n, "title": html.unescape(re.sub(r"<[^>]+>", "", t))} for i, n, t in sections
            ]
            text = clean(text)
            if text:
                check.feed(text)
                if check.open:
                    fail(f"a piece of chapter {out[-1]['number']} leaves open: {check.open}")
                out[-1]["blocks"].append({"kind": "html", "html": text})

        twice = {i for i in check.ids if check.ids.count(i) > 1}
        if twice:
            fail(f"ids used twice: {twice}")
        lost = [link for link in check.links if link.startswith("#") and link[1:] not in check.ids]
        if lost:
            fail(f"links that lead nowhere: {lost}")
        shown = " ".join(check.text)
        for pattern, why in NAMES:
            if pattern.search(page):
                fail(f"the page {why}")
        if re.search(r"\$\$|\\(?:frac|begin|text|sum|left)\b", shown):
            fail("raw LaTeX shows in the page")

        folder = APP / PICTURES
        shutil.rmtree(folder, ignore_errors=True)
        folder.mkdir(parents=True)
        for name in names:
            shutil.copyfile(Path(scratch) / name, folder / name)

    imports = "".join(f'import picture{i} from "@/{PICTURES}/{name}";\n' for i, name in enumerate(names))
    body = json.dumps(out, indent=2, ensure_ascii=False)
    body = re.sub(r'"@@(picture\d+)@@"', r"\1", body)
    facts = {"date": DATE, "pages": pages(pdf), "bytes": pdf.stat().st_size,
             "equations": page.count("<math display=\"block\""), "maths": page.count("<math ")}
    note = (
        "// GENERATED by docs/technical-guide/build.py from the chapters beside it. Do not edit: change the chapters and\n"
        "// build again, which also writes the PDF in public/ and the pictures in public/images/guide/.\n"
    )
    content = APP / CONTENT
    content.write_text(
        note + 'import type { GuideChapter } from "./guide";\n' + imports
        + f"\nexport const GUIDE_CHAPTERS: readonly GuideChapter[] = {body};\n"
    )
    # Apart from the text, so that the pages which only link to the guide do not load it.
    (APP / FACTS).write_text(
        note + 'import type { GuideFacts } from "./guide";\n'
        + f"\nexport const GUIDE_FACTS: GuideFacts = {json.dumps(facts, indent=2)};\n"
    )
    shutil.copyfile(pdf, APP / APP_PDF)
    print(f"wrote {content}: {len(out)} chapters, {len(names)} pictures, {facts['maths']} pieces of maths")
    print(f"wrote {APP / APP_PDF}: {facts['pages']} pages, {facts['bytes'] / 1e6:.1f} MB")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--pandoc", default="pandoc", help="pandoc, when it is not on the PATH")
    parser.add_argument("--tectonic", default="tectonic", help="tectonic, when it is not on the PATH")
    tools = parser.parse_args()
    for tool in (tools.pandoc, tools.tectonic, "pdftotext", "pdfinfo"):
        if not shutil.which(tool):
            fail(f"{tool} not found; README.md lists the tools")

    files = chapters(HERE / "chapters")
    check_source(files)
    with tempfile.TemporaryDirectory() as scratch:
        pdf = Path(scratch) / "technical-guide.pdf"
        build_pdf(tools, files, pdf)
        build_web(tools, files, pdf)


if __name__ == "__main__":
    main()
