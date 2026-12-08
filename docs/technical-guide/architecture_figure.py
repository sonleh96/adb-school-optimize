"""Draw the technical guide's architecture figure at 160 mm wide, as SVG (text as outlines) and PDF.

Run:  python3 docs/technical-guide/architecture_figure.py
Writes figures/architecture.svg and figures/architecture.pdf beside it. Needs matplotlib and Arial or Helvetica.
"""

from pathlib import Path

import matplotlib

matplotlib.use("pdf")
import matplotlib.pyplot as plt
from matplotlib.patches import Circle, FancyArrowPatch, Rectangle

OUT = Path(__file__).resolve().parent / "figures"
W, H = 160, 96
NAVY, INK, MUTED, EDGE = "#002569", "#1a1a1a", "#4a4a4a", "#7c8aa5"

plt.rcParams.update(
    {
        "font.family": ["Arial", "Helvetica"],
        "pdf.fonttype": 42,
        "svg.fonttype": "path",
        "svg.hashsalt": "architecture",
    }
)
fig = plt.figure(figsize=(W / 25.4, H / 25.4), facecolor="white")
ax = fig.add_axes((0, 0, 1, 1))
ax.set(xlim=(0, W), ylim=(0, H))
ax.axis("off")


def band(y, h, title):
    ax.add_patch(Rectangle((0, y), W, h, fc="#f3f5f9", ec="none", zorder=0))
    ax.text(3, y + h - 3, title, va="top", fontsize=8.5, weight="bold", color=NAVY)


def box(x, y, w, h, title, lines, dashed=False):
    ax.add_patch(Rectangle((x, y), w, h, fc="white", ec=EDGE, lw=0.9, ls="--" if dashed else "-", zorder=2))
    top = y + h / 2 + 1.75 * len(lines)
    ax.text(x + w / 2, top, title, ha="center", va="center", fontsize=8.5, weight="bold", color=INK, zorder=3)
    for i, line in enumerate(lines, start=1):
        ax.text(x + w / 2, top - 3.6 * i, line, ha="center", va="center", fontsize=7.3, color=MUTED, zorder=3)


def arrow(a, b, number=None, both=False, at=0.5, dashed=False):
    style = "<|-|>" if both else "-|>"
    ax.add_patch(
        FancyArrowPatch(a, b, arrowstyle=style, mutation_scale=8, lw=1.1, ls=(0, (3, 2)) if dashed else "-",
                        color=EDGE if dashed else NAVY, shrinkA=0, shrinkB=0, zorder=4)
    )
    if number:
        x, y = a[0] + (b[0] - a[0]) * at, a[1] + (b[1] - a[1]) * at
        if a[1] == b[1]:
            y += 4
        else:
            x += 4
        ax.add_patch(Circle((x, y), 2.1, fc=NAVY, ec="none", zorder=5))
        ax.text(x, y - 0.1, number, ha="center", va="center_baseline", fontsize=7.3, weight="bold", color="white", zorder=6)


band(49, 47, "Reading: every request")
band(0, 47, "Loading: run by an operator")
ax.text(3, 36.5, "Only when there are\nnew inputs or a new\nversion of the method.", va="top", fontsize=7.3, color=MUTED, linespacing=1.35)

box(3, 53, 29, 18, "Browser", ["list, map, charts,", "downloads"])
box(45, 53, 29, 18, "Web app", ["Next.js on Vercel", "apps/web"])
box(87, 53, 29, 18, "API", ["FastAPI on Cloud Run", "services/api"])
box(129, 22, 28, 49, "Database", ["PostgreSQL, PostGIS", "on Supabase", "", "input versions,", "runs, results,", "school IDs"])
box(45, 81, 71, 12, "Sign-in service (optional, off)", ["Supabase Auth: emails codes, signs tokens"], dashed=True)

box(45, 22, 29, 17, "Source tables", ["school data, kept", "outside the repo"], dashed=True)
box(87, 22, 29, 17, "Loader commands", ["services/api/", "app/ingestion"])
box(80, 3, 43, 11.5, "Scoring package", ["packages/school_scoring"])

arrow((32, 62), (45, 62), "1", both=True)
arrow((59.5, 71), (59.5, 81), both=True, dashed=True)
arrow((74, 62), (87, 62), "2", both=True)
arrow((101.5, 81), (101.5, 71), dashed=True)
arrow((129, 62), (116, 62), "3")
arrow((74, 30.5), (87, 30.5), "A")
arrow((101.5, 14.5), (101.5, 22), "B", both=True)
arrow((116, 30.5), (129, 30.5), "C")

OUT.mkdir(parents=True, exist_ok=True)
fig.savefig(OUT / "architecture.svg", metadata={"Date": None, "Creator": None})
fig.savefig(OUT / "architecture.pdf", metadata={"CreationDate": None, "Creator": None, "Producer": None})
