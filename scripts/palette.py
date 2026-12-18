"""Generate offline theme modules in sibling checkouts, or verify them with --check."""
from pathlib import Path
import json
import re
import sys

site = Path(__file__).resolve().parents[1]
base = site.parent
palette = json.loads((site / "spec/palette.json").read_text())
assert set(palette["dark"]) == set(palette["light"])
assert all(re.fullmatch("#[0-9A-F]{6}", color) for mode in palette.values() for color in mode.values())


def emit(path, content):
    if "--check" in sys.argv:
        if path.read_text(encoding="utf-8") != content:
            raise SystemExit(f"Out of date: {path}")
    else:
        path.write_text(content, encoding="utf-8")


notice = "Generated from Made-by-One.github.io/spec/palette.json"
python = f'"""{notice}."""\n' + "".join(
    f'{name.upper()} = "{color}"\n' for name, color in palette["dark"].items())
for folder in ("Devers-Launcher/devers", "Devers-Workmods/workmods", "Devers-Packer"):
    emit(base / folder / "devers_palette.py", python)

kotlin = f"""// {notice}
package studio.madebyone.devers.connect

import androidx.compose.ui.graphics.Color

internal object DeversPalette {{
"""
css = f"/* {notice} */\n"
for mode, colors in palette.items():
    css += f"html[data-theme={mode}] {{\n"
    for name, color in colors.items():
        kotlin += f"    val {mode}{name.title()} = Color(0xFF{color[1:]})\n"
        css += f"  --devers-{name}: {color};\n"
    css += "}\n"
emit(base / "Devers-Connect/app/src/main/java/studio/madebyone/devers/connect/DeversPalette.kt",
     kotlin + "}\n")
emit(site / "assets/devers-palette.css", css)
