"""The saved figures that hold the web app's "Add or complete a school" panel to the scoring engine.

The way this can fail: the engine changes (a scale, a weight, the tie rule) and the saved figures do not, so the web
app's parity test goes on passing against an engine that no longer exists. Counts, ranks and words must be equal;
other numbers may differ in their last bits, because ``log1p`` is not the same on every machine.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.append(str(Path(__file__).resolve().parents[1] / "scripts"))

import generate_your_schools_fixture as script


def differences(saved, now, at="$"):
    if isinstance(saved, dict) and isinstance(now, dict):
        if saved.keys() != now.keys():
            return [f"{at}: {sorted(saved)} became {sorted(now)}"]
        return [d for k in saved for d in differences(saved[k], now[k], f"{at}.{k}")]
    if isinstance(saved, list) and isinstance(now, list):
        if len(saved) != len(now):
            return [f"{at}: {len(saved)} entries became {len(now)}"]
        return [
            d for i, pair in enumerate(zip(saved, now, strict=True)) for d in differences(*pair, f"{at}[{i}]")
        ]
    same = now == pytest.approx(saved, abs=1e-12) if isinstance(saved, float) else now == saved
    return [] if same else [f"{at}: {saved!r} became {now!r}"]


def test_saved_figures_are_what_the_engine_gives_now():
    now = json.loads(json.dumps(script.build(), default=lambda value: value.item()))
    saved = json.loads(script.OUT.read_text(encoding="utf-8"))
    assert differences(saved, now) == []
