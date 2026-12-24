"""make-kami-font.py - 請求書の紙の字体（画面と PDF で同じ物）を作る。
元: Noto Sans JP 400/700（Google Fonts・OFL）。字の範囲は 前の BIZ UDPGothic と同じ。
Noto に無い字（分数・≒ など）だけ BIZ UDPGothic（OFL）から足す＝前に刷れた字を 〓 にしない。
GSUB/GPOS は外す＝字の幅が「1字ずつの幅の足し算」になり、画面と PDF が必ず一致する。
使い方: python make-kami-font.py <Noto400.ttf> <Noto700.ttf> <BIZ400.ttf> <BIZ700.ttf> <出し先>   （要 fonttools）"""
import sys, os
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.transformPen import TransformPen

def make(noto, biz, dst, weight):
    f, b = TTFont(noto), TTFont(biz)
    want = set(b.getBestCmap())
    o = subset.Options()
    o.layout_features = []; o.hinting = False; o.notdef_outline = True; o.name_IDs = ['*']; o.glyph_names = False
    o.drop_tables += ['GSUB', 'GPOS', 'GDEF', 'BASE', 'STAT', 'vhea', 'vmtx', 'VORG']
    s = subset.Subsetter(o); s.populate(unicodes=want); s.subset(f)
    have = f.getBestCmap(); bc = b.getBestCmap(); gs = b.getGlyphSet()
    k = f['head'].unitsPerEm / b['head'].unitsPerEm
    order = f.getGlyphOrder()[:]; add = {}
    for cp in sorted(want - set(have)):
        name = 'biz%05X' % cp
        pen = TTGlyphPen(None); gs[bc[cp]].draw(TransformPen(pen, (k, 0, 0, k, 0, 0)))
        g = pen.glyph(dropImpliedOnCurves=False)
        order.append(name); add[cp] = name
        f['glyf'].glyphs[name] = g; g.recalcBounds(f['glyf'])
        f['hmtx'].metrics[name] = (round(b['hmtx'][bc[cp]][0] * k), getattr(g, 'xMin', 0))
    f.setGlyphOrder(order); f['glyf'].glyphOrder = order; f['maxp'].numGlyphs = len(order)
    for t in f['cmap'].tables:
        if t.isUnicode():
            t.cmap.update({c: n for c, n in add.items() if c <= 0xFFFF or t.format == 12})
    fam = 'Rk Kami'; st = 'Bold' if weight == 700 else 'Regular'
    for r in list(f['name'].names):
        v = {1: fam, 2: st, 3: fam + ' ' + st + ' 1', 4: fam + ' ' + st, 6: 'RkKami-' + st, 16: fam, 17: st}.get(r.nameID)
        if v: r.string = v
    f.save(dst)
    left = want - set(TTFont(dst).getBestCmap())
    print(os.path.basename(dst), os.path.getsize(dst), 'glyphs', len(order), '足した', len(add), '残り', len(left))
    if left: sys.exit('足りない字が 残っている')

if __name__ == '__main__':
    n4, n7, b4, b7, out = sys.argv[1:6]
    make(n4, b4, os.path.join(out, 'RkKami-Regular.ttf'), 400)
    make(n7, b7, os.path.join(out, 'RkKami-Bold.ttf'), 700)
