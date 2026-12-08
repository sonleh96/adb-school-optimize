# Technical guide

The guide on the method, the data and the web app, written once and published twice: as the web app's `/guide` page and as a PDF.

- `chapters/` holds the text, in pandoc Markdown, one sentence per line.
- `figures/` holds the pictures.
  The screenshots show the app on the invented schools of `apps/web/e2e/fixtures/screening`, cut to the part the text discusses.
  `architecture_figure.py` draws the diagram of the system.
- `worked_example.py` computes every number of the worked example in chapter 2 with the scoring package.

## Build

From the repository root:

```bash
python3 docs/technical-guide/build.py
```

It writes the page's text to `apps/web/lib/home/guide.generated.ts`, the PDF's date, length and size to `guide-facts.generated.ts` beside it, the pictures to `apps/web/public/images/guide/` and the PDF to `apps/web/public/technical-guide.pdf`.
Commit them with the chapters, and edit none of them by hand.
It stops and writes nothing when a reference leads nowhere, a line runs past the PDF's margin, a picture has no `alt` text, or the text holds something a public page must not.

| Tool | Version used | Note |
| --- | --- | --- |
| Python | 3.9 or later, with Pillow | `architecture_figure.py` also needs matplotlib |
| [pandoc](https://pandoc.org) | 3.14 | `--pandoc <path>` when it is not on the `PATH` |
| [tectonic](https://tectonic-typesetting.github.io) | 0.17.0 | `--tectonic <path>`; the first run downloads the LaTeX packages |
| Poppler | any recent | `pdftotext` and `pdfinfo` read the PDF back |

`worked_example.py` needs Python 3.10 or later with numpy and pandas, as the scoring package does.

When the guide changes, also change its date, `DATE` and `EPOCH` in `build.py`.
