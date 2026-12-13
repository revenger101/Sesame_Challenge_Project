"""Builds the two fonts embedded in the PDF exports (src/assets/fonts/challenge-*.ttf).

jsPDF's built-in fonts only know Western European letters: Arabic names, or a
"Ş", would print as garbage. This merges Inter (the app font) with the Arabic
glyphs of Vazirmatn, including the presentation forms jsPDF needs to join letters.

    pip install fonttools brotli
    npm pack @fontsource/inter vazirmatn      # then extract both archives
    python build-pdf-fonts.py <inter/package/files> <vazirmatn/package/fonts/ttf> <output folder>
"""

import sys
from pathlib import Path

from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont

inter, vazir, out = (Path(p) for p in sys.argv[1:4])
tmp = out / "tmp"
tmp.mkdir(parents=True, exist_ok=True)

# Latin as used by European and Maghreb names, punctuation, arrows; no Vietnamese or phonetics.
LATIN = [*range(0x20, 0x180), *range(0x218, 0x21C), *range(0x2010, 0x2027), 0x2030, 0x2039, 0x203A, 0x20AC, 0x2122]
LATIN += [0x1E9E, 0x2190, 0x2191, 0x2192, 0x2193, 0x2212, 0x2264, 0x2265]
ARABIC = [*range(0x600, 0x700), *range(0xFB50, 0xFE00), *range(0xFE70, 0xFF00)]


def prepare(source: Path, unicodes, name: str) -> str:
    font = TTFont(source)
    options = subset.Options(layout_features=[], hinting=False, notdef_outline=True, glyph_names=False)
    options.drop_tables += ["GSUB", "GPOS", "GDEF", "STAT", "DSIG", "gasp", "meta"]
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=unicodes)
    cutter.subset(font)
    font.flavor = None
    path = tmp / name
    font.save(path)
    return str(path)


for weight, inter_weight, vazir_name in (("regular", 400, "Regular"), ("bold", 600, "SemiBold")):
    merged = Merger().merge(
        [
            prepare(inter / f"inter-latin-{inter_weight}-normal.woff2", LATIN, f"{weight}-1.ttf"),
            prepare(inter / f"inter-latin-ext-{inter_weight}-normal.woff2", LATIN, f"{weight}-2.ttf"),
            prepare(vazir / f"Vazirmatn-{vazir_name}.ttf", ARABIC, f"{weight}-3.ttf"),
        ]
    )
    style = weight.capitalize()
    for record in merged["name"].names:
        text = {1: "Challenge PDF", 2: style, 4: f"Challenge PDF {style}", 6: f"ChallengePDF-{style}"}.get(record.nameID)
        if text:
            record.string = text
    target = out / f"challenge-{weight}.ttf"
    merged.save(target)
    print(target, target.stat().st_size, "bytes,", len(merged.getBestCmap()), "characters")

for f in tmp.iterdir():
    f.unlink()
tmp.rmdir()
