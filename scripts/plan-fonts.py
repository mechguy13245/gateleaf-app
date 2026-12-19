"""Derive the static plan-PDF fonts from the OFL fontsource packages.

pdf-lib/fontkit cannot subset WOFF2 or variable fonts, so the plan PDF embeds
static TrueType instances instead. Run from the repository root after npm ci:

    python3 -m venv /tmp/gateleaf-fonttools
    /tmp/gateleaf-fonttools/bin/pip install "fonttools[woff]"
    /tmp/gateleaf-fonttools/bin/python scripts/plan-fonts.py

Newsreader, DM Sans and Zen Kaku Gothic New are SIL OFL 1.1 fonts without
Reserved Font Names; their licences are copied beside the outputs.
"""
import io
import os
import shutil
import tempfile

from fontTools import merge, subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = os.getcwd()
SOURCE = os.path.join(ROOT, "node_modules", "@fontsource-variable")
OUT = os.path.join(ROOT, "public", "fonts", "plan")


def decoded(path):
    font = TTFont(os.path.join(SOURCE, path))
    font.flavor = None  # WOFF2 -> plain sfnt
    buffer = io.BytesIO()
    font.save(buffer)
    buffer.seek(0)
    return TTFont(buffer)


def static_instance(path, axes):
    font = decoded(path)
    pinned = {a.axisTag: axes.get(a.axisTag, a.defaultValue) for a in font["fvar"].axes}
    return instancer.instantiateVariableFont(font, pinned, inplace=False)


def rename(font, family, style, postscript):
    names = font["name"]
    for record in list(names.names):
        if record.nameID in (1, 2, 3, 4, 6, 16, 17, 25):
            names.removeNames(nameID=record.nameID)
    for name_id, value in (
        (1, family),
        (2, style),
        (3, "Gateleaf plan PDF;" + postscript),
        (4, family + " " + style),
        (6, postscript),
    ):
        names.setName(value, name_id, 3, 1, 0x409)
        names.setName(value, name_id, 1, 0, 0)
    for tag in ("STAT", "avar", "fvar", "gvar", "HVAR", "MVAR", "cvar"):
        if tag in font:
            del font[tag]


# Each output merges the latin and latin-ext subsets (for example ō and ₹).
JOBS = [
    ("Newsreader-Medium.ttf", "newsreader/files/newsreader-{}-standard-normal.woff2", {"wght": 520, "opsz": 36}, ("Newsreader", "Medium", "Newsreader-Medium")),
    ("Newsreader-Italic.ttf", "newsreader/files/newsreader-{}-standard-italic.woff2", {"wght": 430, "opsz": 20}, ("Newsreader", "Italic", "Newsreader-Italic")),
    ("DMSans-Regular.ttf", "dm-sans/files/dm-sans-{}-wght-normal.woff2", {"wght": 400}, ("DM Sans", "Regular", "DMSans-Regular")),
    ("DMSans-SemiBold.ttf", "dm-sans/files/dm-sans-{}-wght-normal.woff2", {"wght": 620}, ("DM Sans", "SemiBold", "DMSans-SemiBold")),
]

os.makedirs(OUT, exist_ok=True)
with tempfile.TemporaryDirectory() as work:
    for name, pattern, axes, names in JOBS:
        parts = []
        for index, script in enumerate(("latin", "latin-ext")):
            part = os.path.join(work, f"{index}.ttf")
            static_instance(pattern.format(script), axes).save(part)
            parts.append(part)
        font = merge.Merger(options=merge.Options(drop_tables=["vhea", "vmtx"])).merge(parts)
        rename(font, *names)
        font.save(os.path.join(OUT, name))

# Arrows and a few symbols from Zen Kaku Gothic New, so "Tokyo → Kyoto" does not
# need the 2.4 MB Japanese font. That font remains the fallback for Japanese text.
options = subset.Options()
options.name_IDs = ["*"]
options.notdef_outline = True
symbols = TTFont(os.path.join(ROOT, "public", "fonts", "ZenKakuGothicNew-Regular.ttf"))
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=[*range(0x2190, 0x2200), *range(0x25A0, 0x2700), 0x2713, 0x2714, 0x2715, 0x2716])
subsetter.subset(symbols)
rename(symbols, "Zen Kaku Gothic New Symbols", "Regular", "ZenKakuGothicNewSymbols-Regular")
symbols.save(os.path.join(OUT, "ZenKakuGothicNew-Symbols.ttf"))

shutil.copyfile(os.path.join(SOURCE, "newsreader", "LICENSE"), os.path.join(OUT, "Newsreader-OFL.txt"))
shutil.copyfile(os.path.join(SOURCE, "dm-sans", "LICENSE"), os.path.join(OUT, "DMSans-OFL.txt"))
shutil.copyfile(os.path.join(ROOT, "public", "fonts", "ZenKakuGothicNew-OFL.txt"), os.path.join(OUT, "ZenKakuGothicNew-OFL.txt"))
print("Wrote", ", ".join(sorted(os.listdir(OUT))))
