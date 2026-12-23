"""四人将棋の裏王（文字のない王）を、駒の絵の空いた枠に描き足す。

脱落した陣営の王は裏王として盤に残る（docs/rules/four-shogi.md）。配布元には文字のない駒が
ないので、それぞれの組の王（1 列目・1 段目）から字だけを消して作る。駒の形・縁・影・透明度は
1 点も変えない。描き足す先は、成駒の段の金の列（4 列目・2 段目、x=210・y=74）。金は成らないので、
どの組でも空いている枠で、絵の大きさ（560x296）は変えない。

- くっきり・ダーク・二文字: 地が一色なので、字の範囲にある地以外の点を地の色で塗る。
  字の範囲は、駒の縁から 3 点より内側にある地以外の点を囲む四角を 2 点広げ、縁から 1 点
  内側までとする（二文字の厚みの面と縁の影は範囲の外に残る）。
- 木目: 字の点を、木目の向きに沿って両側で最も近い字のない点の色を、距離で混ぜて埋める。
  字の位置は、字の形と並びが同じ一文字駒（hitomoji-small.png）の字の濃さから読み、1 点広げる。
  木目の向きは、字のない点の明るさの勾配から求める（構造テンソル）。

使い方（Pillow と NumPy が要る）。promoted-red.py のあとに実行し、書き出した絵を AVIF にする:
  python3 dead-king.py <書き出すディレクトリ>
"""

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

HERE = Path(__file__).parent
if len(sys.argv) != 2:
    sys.exit("使い方: python3 dead-king.py <書き出すディレクトリ>")
OUT = Path(sys.argv[1])
# source/ には配布元の絵を無加工で置いているので、同じ名前で上書きしない。
assert OUT.resolve() != HERE.resolve(), "source/ 以外のディレクトリに書き出す"
CELL_W, CELL_H = 70, 74
SLOT = (3 * CELL_W, 1 * CELL_H)
# 書き出す絵: 元の絵 → 書き出す名前、地の色（None は木目）
SETS = [
    ("pieces-promoted-red.png", "pieces.png", None),
    ("pieces-clear.png", "pieces-clear.png", (255, 230, 128)),
    ("pieces-dark.png", "pieces-dark.png", (0, 0, 0)),
    ("pieces-futamoji.png", "pieces-futamoji.png", (255, 230, 128)),
]


def morph(mask, size, grow):
    image = Image.fromarray((mask * 255).astype(np.uint8))
    return np.asarray(image.filter((ImageFilter.MaxFilter if grow else ImageFilter.MinFilter)(size))) > 0


def flat(cell, body):
    opaque = cell[..., 3] == 255
    is_body = (cell[..., :3] == body).all(-1) & opaque
    glyph = morph(opaque, 7, False) & ~is_body
    ys, xs = np.nonzero(glyph)
    box = np.zeros_like(opaque)
    box[ys.min() - 2 : ys.max() + 3, xs.min() - 2 : xs.max() + 3] = True
    mask = box & opaque & ~is_body & morph(opaque, 3, False)
    out = cell.copy()
    out[mask, :3] = body
    return out


def wood(cell):
    plain = np.asarray(Image.open(HERE / "hitomoji-small.png").convert("RGBA")).astype(float)
    plain = plain[:CELL_H, :CELL_W]
    ink = np.clip(1 - plain[..., 1] / 230, 0, 1) * (plain[..., 3] / 255)
    opaque = cell[..., 3] == 255
    interior = morph(opaque, 5, False)
    mask = morph((ink > 0.01) & interior, 3, True) & interior
    known = opaque & ~mask

    color = cell.astype(float)
    lum = color[..., :3] @ np.array([0.3, 0.59, 0.11])
    gy, gx = np.gradient(lum)
    flat_known = known.copy()
    for axis in (0, 1):
        for shift in (1, -1):
            flat_known &= np.roll(known, shift, axis)
    jxx = (gx * gx)[flat_known].sum()
    jyy = (gy * gy)[flat_known].sum()
    jxy = (gx * gy)[flat_known].sum()
    grain = 0.5 * np.arctan2(2 * jxy, jxx - jyy) + np.pi / 2
    dx, dy = np.cos(grain), np.sin(grain)

    def sample(x, y):
        x0, y0 = int(np.floor(x)), int(np.floor(y))
        fx, fy = x - x0, y - y0
        return (
            color[y0, x0] * (1 - fx) * (1 - fy)
            + color[y0, x0 + 1] * fx * (1 - fy)
            + color[y0 + 1, x0] * (1 - fx) * fy
            + color[y0 + 1, x0 + 1] * fx * fy
        )

    def state(x, y):
        """None は駒の外、False は字の上、True は字のない木目。"""
        xi, yi = int(round(x)), int(round(y))
        if not (0 <= xi < CELL_W and 0 <= yi < CELL_H) or not opaque[yi, xi]:
            return None
        x0, y0 = int(np.floor(x)), int(np.floor(y))
        if x0 + 1 >= CELL_W or y0 + 1 >= CELL_H:
            return False
        return bool(known[y0 : y0 + 2, x0 : x0 + 2].all())

    out = color.copy()
    for y, x in zip(*np.nonzero(mask)):
        found = []
        for sign in (1, -1):
            t = 0.5
            while True:
                px, py = x + sign * dx * t, y + sign * dy * t
                s = state(px, py)
                if s is None:
                    break
                if s:
                    found.append((t, sample(px, py)[:3]))
                    break
                t += 0.5
        if len(found) == 2:
            (t1, c1), (t2, c2) = found
            out[y, x, :3] = (c1 * t2 + c2 * t1) / (t1 + t2)
        else:
            out[y, x, :3] = found[0][1]
    return out.round().clip(0, 255).astype(np.uint8)


for source, name, body in SETS:
    sprite = np.asarray(Image.open(HERE / source).convert("RGBA")).copy()
    assert sprite.shape == (296, 560, 4)
    x, y = SLOT
    assert sprite[y : y + CELL_H, x : x + CELL_W, 3].max() == 0, "裏王を置く枠が空いていない"
    king = sprite[:CELL_H, :CELL_W]
    blank = wood(king) if body is None else flat(king, np.array(body, dtype=np.uint8))
    assert (blank[..., 3] == king[..., 3]).all()
    sprite[y : y + CELL_H, x : x + CELL_W] = blank
    Image.fromarray(sprite, "RGBA").save(OUT / name)
