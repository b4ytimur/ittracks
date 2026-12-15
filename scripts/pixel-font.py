"""Build static/fonts/ittracks-pixels.woff2: the grey pixel type a private habit's scramble is drawn in while it is hidden.

A scramble (src/lib/private/scramble.ts) is two made-up words written in the Private Use Area, U+E000 to U+E033 for a to
z and A to Z. app.css puts this font first for those characters only (unicode-range), so a scramble shows as pixels
wherever a name is drawn, and nothing else changes.

Each letter is a few cells of a 4-per-em grid in three shades. The shades are COLR layers coloured from CPAL: palette 0
is the light theme's muted ink, palette 1 the dark theme's (app.css picks it with @font-palette-values). A browser
without colour fonts draws the plain outline, every cell, in the text's own colour.

The cells were sampled once from Inter SemiBold at 16px (Copyright 2016 The Inter Project Authors, SIL Open Font
License 1.1), which is why this font is under that licence too. They are kept below, so building needs only fontTools:

    pip install fonttools brotli
    python3 scripts/pixel-font.py
"""
from pathlib import Path

from fontTools.colorLib.builder import buildCOLR, buildCPAL
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

# A letter: its rows of cells, top to bottom, on a 24px-high box at 16px with the baseline at 18px. '.' empty, '-' a
# light cell, '+' a mid one, '#' a full one.
LETTERS = {
    'a': ('..', '..', '--', '++', '--', '..'),
    'b': ('..', '-.', '++', '++', '--', '..'),
    'c': ('..', '..', '--', '+.', '--', '..'),
    'd': ('..', '.-', '++', '++', '--', '..'),
    'e': ('..', '..', '--', '++', '--', '..'),
    'f': ('..', '.-', '+-', '-.', '..', '..'),
    'g': ('...', '...', '---', '+.+', '-++', '.-.'),
    'h': ('..', '-.', '++', '++', '--', '..'),
    'i': ('.', '-', '-', '+', '-', '.'),
    'j': ('.', '-', '-', '+', '+', '.'),
    'k': ('..', '-.', '+-', '#-', '--', '..'),
    'l': ('.', '-', '+', '+', '-', '.'),
    'm': ('....', '....', '-+--', '+--+', '-..-', '....'),
    'n': ('..', '..', '++', '++', '--', '..'),
    'o': ('..', '..', '--', '++', '--', '..'),
    'p': ('..', '..', '++', '++', '+-', '..'),
    'q': ('..', '..', '++', '++', '-+', '..'),
    'r': ('..', '..', '--', '+.', '-.', '..'),
    's': ('..', '..', '--', '-+', '--', '..'),
    't': ('.', '.', '#', '+', '-', '.'),
    'u': ('..', '..', '--', '++', '--', '..'),
    'v': ('..', '..', '--', '++', '--', '..'),
    'w': ('...', '...', '-+-', '+++', '-.-', '...'),
    'x': ('..', '..', '--', '-+', '--', '..'),
    'y': ('..', '..', '--', '++', '--', '-.'),
    'z': ('..', '..', '-+', '--', '--', '..'),
    'A': ('...', '.-.', '.#.', '+++', '-.-', '...'),
    'B': ('...', '--.', '+--', '+-+', '---', '...'),
    'C': ('...', '.-.', '+.-', '+.-', '.+.', '...'),
    'D': ('...', '--.', '+.+', '+.+', '--.', '...'),
    'E': ('..', '--', '+-', '+-', '--', '..'),
    'F': ('..', '--', '+.', '+-', '-.', '..'),
    'G': ('...', '.-.', '+.-', '+.+', '.+.', '...'),
    'H': ('...', '-.-', '+-+', '+-+', '-.-', '...'),
    'I': ('.', '-', '+', '+', '-', '.'),
    'J': ('..', '.-', '.+', '-+', '--', '..'),
    'K': ('...', '-.-', '++.', '++.', '-.-', '...'),
    'L': ('..', '-.', '+.', '+.', '--', '..'),
    'M': ('....', '-..-', '++++', '++++', '-..-', '....'),
    'N': ('...', '-.-', '+-+', '+++', '-.-', '...'),
    'O': ('...', '.-.', '+.+', '+.+', '.+.', '...'),
    'P': ('...', '--.', '+.+', '++.', '-..', '...'),
    'Q': ('...', '.-.', '+.+', '+-+', '.+-', '...'),
    'R': ('...', '--.', '+.+', '++-', '-.-', '...'),
    'S': ('...', '.-.', '+--', '--+', '.+.', '...'),
    'T': ('...', '---', '.+.', '.+.', '.-.', '...'),
    'U': ('...', '-.-', '+.+', '+.+', '.+.', '...'),
    'V': ('...', '-.-', '+.+', '-+.', '.-.', '...'),
    'W': ('....', '-..-', '+-++', '-++-', '.--.', '....'),
    'X': ('...', '-.-', '.#.', '.#-', '-.-', '...'),
    'Y': ('...', '-.-', '-+-', '.+.', '.-.', '...'),
    'Z': ('...', '---', '.--', '.-.', '---', '...'),
}

UPM = 1000
CELL = UPM // 4  # four cells to the em
BASE_ROW = 4.5  # the baseline, in cells from the top of the box
SEAM = 6  # each cell reaches this far into the next, so no hairline shows between cells at sizes off the grid
SHADES = {'-': 0, '+': 1, '#': 2}  # the palette entry each shade takes
ALPHA = (0.45, 0.75, 1.0)
MUTED = {'light': (0x5F, 0x59, 0x54), 'dark': (0xA8, 0xA2, 0x9E)}  # tokens.css --ink-muted
FIRST = 0xE000
ORDER = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'


def cells(rows, keep):
    """Rectangles (x0, y0, x1, y1) in font units for the cells of the shades kept, each row's runs merged."""
    out = []
    for r, row in enumerate(rows):
        top = round((BASE_ROW - r) * CELL)
        x = 0
        while x < len(row):
            if row[x] not in keep:
                x += 1
                continue
            start = x
            while x < len(row) and row[x] in keep:
                x += 1
            out.append((start * CELL, top - CELL - SEAM, x * CELL + SEAM, top))
    return out


def lsb(rects):
    return min((r[0] for r in rects), default=0)


def glyph(rects):
    pen = TTGlyphPen(None)
    for x0, y0, x1, y1 in rects:
        # Clockwise, as TrueType draws an outer contour.
        pen.moveTo((x0, y0))
        pen.lineTo((x0, y1))
        pen.lineTo((x1, y1))
        pen.lineTo((x1, y0))
        pen.closePath()
    return pen.glyph()


def build(out: Path):
    names = ['.notdef', 'space']
    glyphs = {'.notdef': glyph([]), 'space': glyph([])}
    metrics = {'.notdef': (CELL, 0), 'space': (CELL, 0)}  # advance, left side bearing
    cmap = {0x20: 'space'}
    layers = {}
    for i, ch in enumerate(ORDER):
        rows = LETTERS[ch]
        width = len(rows[0]) * CELL
        base = f'uni{FIRST + i:04X}'
        names.append(base)
        every = cells(rows, '-+#')
        glyphs[base] = glyph(every)
        metrics[base] = (width, lsb(every))
        cmap[FIRST + i] = base
        layers[base] = []
        for shade, entry in SHADES.items():
            rects = cells(rows, shade)
            if not rects:
                continue
            layer = f'{base}.{entry}'
            names.append(layer)
            glyphs[layer] = glyph(rects)
            metrics[layer] = (width, lsb(rects))
            layers[base].append((layer, entry))

    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(names)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    # The line is the page's: these only keep the cells inside the font's own box.
    fb.setupHorizontalHeader(ascent=1150, descent=-400)
    fb.setupOS2(sTypoAscender=1150, sTypoDescender=-400, sTypoLineGap=0, usWinAscent=1150, usWinDescent=400, achVendID='NONE', fsType=0)
    fb.setupNameTable(
        {
            'familyName': 'ittracks pixels',
            'styleName': 'Regular',
            'uniqueFontIdentifier': 'ittracks pixels',
            'fullName': 'ittracks pixels',
            'psName': 'ittracksPixels-Regular',
            'version': 'Version 1.000',
            'copyright': 'Letter shapes sampled from Inter, Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)',
            'licenseDescription': 'This Font Software is licensed under the SIL Open Font License, Version 1.1.',
            'licenseInfoURL': 'https://openfontlicense.org',
        }
    )
    fb.setupPost()
    fb.font['COLR'] = buildCOLR(layers, version=0)
    palettes = [[(r / 255, g / 255, b / 255, a) for a in ALPHA] for r, g, b in (MUTED['light'], MUTED['dark'])]
    fb.font['CPAL'] = buildCPAL(palettes, paletteTypes=[1, 2])  # usable on a light background, on a dark one
    fb.font.flavor = 'woff2'
    out.parent.mkdir(parents=True, exist_ok=True)
    fb.save(str(out))


if __name__ == '__main__':
    build(Path(__file__).resolve().parent.parent / 'static' / 'fonts' / 'ittracks-pixels.woff2')
