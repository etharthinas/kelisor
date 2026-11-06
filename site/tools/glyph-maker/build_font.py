"""Compile a Naedori font spec (from script.js fontSpec) into a TTF.

    .venv/bin/python build_font.py OUT.ttf < spec.json

Strokes arrive as cubic segments in editor units (y down). Each stroke is
expanded into an outline with the pen (monoline: round stroke; broad nib: the
nib edge swept along the path, as script.js previews it), overlaps are
removed, and the result is converted to TrueType quadratics.
"""

import json
import math
import sys

import pathops
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.areaPen import AreaPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen

UPM = 1000
ASCENT, DESCENT = 750, -250
HAIR = 0.14
PER = 24
ROUND = (pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN)


def bezier(c, t):
    u = 1 - t
    a, b, d, e = u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t
    return (a * c[0] + b * c[2] + d * c[4] + e * c[6], a * c[1] + b * c[3] + d * c[5] + e * c[7])


def centerline(stroke):
    p = pathops.Path()
    cs = stroke["cubics"]
    p.moveTo(cs[0][0], cs[0][1])
    if stroke.get("dot"):
        p.lineTo(cs[0][0], cs[0][1])
        return p
    for c in cs:
        p.cubicTo(*c[2:8])
    if stroke.get("closed"):
        p.close()
    return p


def stroked(stroke, width):
    p = centerline(stroke)
    p.stroke(width, *ROUND, 4)
    p.convertConicsToQuads(0.02)  # round caps/joins come out as conics
    return p


def nib_quads(stroke, pen):
    a = math.radians(pen["angle"])
    hx, hy = math.cos(a) * pen["width"] / 2, -math.sin(a) * pen["width"] / 2
    cs = stroke["cubics"]
    quads = []
    if stroke.get("dot"):
        x, y = cs[0][0], cs[0][1]
        k = pen["width"] * 0.3 / (math.hypot(hx, hy) or 1)
        px, py = -hy * k / 2, hx * k / 2
        quads.append([(x - hx - px, y - hy - py), (x + hx - px, y + hy - py), (x + hx + px, y + hy + py), (x - hx + px, y - hy + py)])
        return quads
    pts = [(cs[0][0], cs[0][1])]
    for c in cs:
        pts += [bezier(c, k / PER) for k in range(1, PER + 1)]
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        q = [(ax - hx, ay - hy), (ax + hx, ay + hy), (bx + hx, by + hy), (bx - hx, by - hy)]
        area = sum(q[j][0] * q[(j + 1) % 4][1] - q[(j + 1) % 4][0] * q[j][1] for j in range(4))
        if abs(area) < 1e-6:
            continue
        quads.append(q[::-1] if area < 0 else q)
    return quads


def outline(glyph, pen):
    builder = pathops.OpBuilder(fix_winding=True)
    n = 0
    for s in glyph["strokes"]:
        if pen["style"] == "nib":
            qp = pathops.Path()
            for q in nib_quads(s, pen):
                qp.moveTo(*q[0])
                for pt in q[1:]:
                    qp.lineTo(*pt)
                qp.close()
            qp.simplify()  # same winding throughout, so this is a union
            builder.add(qp, pathops.PathOp.UNION)
            builder.add(stroked(s, pen["width"] * HAIR), pathops.PathOp.UNION)
        else:
            builder.add(stroked(s, pen["width"]), pathops.PathOp.UNION)
        n += 1
    return builder.resolve() if n else None


def main():
    out = sys.argv[1]
    spec = json.load(sys.stdin)
    pen, m = spec["pen"], spec["metrics"]
    unit, base, sb = m["unit"], m["base"], m["sb"]

    order = [".notdef", "space"]
    glyphs, metrics = {}, {}

    p = TTGlyphPen(None)
    for x0, y0, x1, y1 in ((50, 0, 450, 700), (100, 50, 400, 650)):
        pts = [(x0, y0), (x0, y1), (x1, y1), (x1, y0)] if x0 == 50 else [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        p.moveTo(pts[0])
        for pt in pts[1:]:
            p.lineTo(pt)
        p.closePath()
    glyphs[".notdef"], metrics[".notdef"] = p.glyph(), (500, 50)
    glyphs["space"], metrics["space"] = TTGlyphPen(None).glyph(), (round(m["spaceAdv"] * unit), 0)

    for g in spec["glyphs"]:
        name = g["name"]
        order.append(name)
        path = outline(g, pen)
        ttpen = TTGlyphPen(None)
        if path is None or not len(path):
            glyphs[name], metrics[name] = ttpen.glyph(), (round(m["emptyAdv"] * unit), 0)
            continue
        x0, _, x1, _ = path.bounds
        dx = (sb - x0) * unit
        # editor (y down, baseline at `base`) -> font units (y up, baseline 0)
        xf = (unit, 0, 0, -unit, dx, base * unit)
        area = AreaPen()
        path.draw(TransformPen(area, xf))
        # TrueType wants clockwise outer contours: negative area in AreaPen terms.
        path.draw(TransformPen(Cu2QuPen(ttpen, max_err=0.8, reverse_direction=area.value > 0), xf))
        tt = ttpen.glyph()
        tt.recalcBounds(None)
        glyphs[name] = tt
        metrics[name] = (round((x1 - x0 + 2 * sb) * unit), tt.xMin)

    cmap = {int(k): v for k, v in spec["cmap"].items()}
    cmap[0x20] = "space"
    family = spec["family"]
    ps_name = "".join(ch for ch in family if ch.isalnum()) or "Naedori"

    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=ASCENT, descent=DESCENT)
    fb.setupNameTable({"familyName": family, "styleName": "Regular", "psName": ps_name + "-Regular", "version": "Version 0.1"})
    fb.setupOS2(sTypoAscender=ASCENT, sTypoDescender=DESCENT, sTypoLineGap=0, usWinAscent=ASCENT, usWinDescent=-DESCENT, achVendID="KELI")
    fb.setupPost()
    addOpenTypeFeaturesFromString(fb.font, spec["fea"])
    fb.save(out)
    print(json.dumps({"glyphs": len(order), "mapped": len(cmap)}))


if __name__ == "__main__":
    main()
