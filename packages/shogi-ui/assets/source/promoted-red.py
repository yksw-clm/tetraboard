"""標準の駒の絵（pieces.png）の成駒の字だけを赤くした絵を作る。

字の形と木目は変えない。木目の駒の字はほぼ黒（0）なので、
  新しい色 = 元の色 + 赤 × 字の濃さ
で、元の色に赤を足すだけにする。字の濃さは、同じ配布元で字の形と並びが同じ一文字駒
（hitomoji-small.png、成駒の字が赤）から読む。一文字駒の地の色は #ffe680、字の赤は #d40000
なので、緑の値から「字の濃さ = 1 − 緑 ÷ 230」で求まる。

使い方（Pillow と NumPy が要る）:
  python3 promoted-red.py
"""

from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).parent
RED = np.array([0xD4, 0x00, 0x00], dtype=float)
CELL_W, CELL_H = 70, 74
# 成駒の枠（列, 段）。1 段目と 3 段目の 2・3・5〜8 列目。1 列目の玉は成駒ではない。
PROMOTED = [(c, r) for r in (1, 3) for c in (1, 2, 4, 5, 6, 7)]

wood = np.asarray(Image.open(HERE / "pieces.png").convert("RGBA")).astype(float)
plain = np.asarray(Image.open(HERE / "hitomoji-small.png").convert("RGBA")).astype(float)
assert wood.shape == plain.shape == (296, 560, 4)

out = wood.copy()
for c, r in PROMOTED:
    ys, xs = slice(r * CELL_H, (r + 1) * CELL_H), slice(c * CELL_W, (c + 1) * CELL_W)
    p = plain[ys, xs]
    # 一文字駒で、地の色と赤の間にある点だけを字とみなす（駒の縁と影は除く）。
    glyph = (p[..., 3] == 255) & (p[..., 0] >= 200) & (p[..., 1] < 228)
    ink = np.where(glyph, np.clip(1 - p[..., 1] / 230, 0, 1), 0)
    out[ys, xs, :3] = np.clip(wood[ys, xs, :3] + ink[..., None] * RED, 0, 255)

Image.fromarray(out.round().astype(np.uint8), "RGBA").save(HERE / "pieces-promoted-red.png")
