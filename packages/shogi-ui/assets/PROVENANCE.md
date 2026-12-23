# 素材の出典

[Shogi Images](https://sunfish-shogi.github.io/shogi-images/) の CC0 1.0 素材を使用しています。

- `pieces.avif` は駒の画像を並べたスプライトです。木目の一文字駒（`hitomoji_wood/piece_small.png`）の成駒の字だけを赤くした `source/pieces-promoted-red.png` から生成しました（下の「成駒の字を赤くする」）。ファイルを小さくするため、色は非可逆圧縮（品質 60、色を間引かない 4:4:4）とし、透明度（α）は可逆圧縮で保持しています（下の「形式と圧縮」）。
- `board-wood.webp` は盤と駒台の木目の画像です。

くっきり・ダーク・二文字の駒の元画像は、2026-12-23 に取得して `source/` にそのまま保存しました。

| 組       | AVIF                   | 配布元の元画像                                                                                                  |
| -------- | ---------------------- | --------------------------------------------------------------------------------------------------------------- |
| くっきり | `pieces-clear.avif`    | [hitomoji_gothic/piece_small.png](https://sunfish-shogi.github.io/shogi-images/hitomoji_gothic/piece_small.png) |
| ダーク   | `pieces-dark.avif`     | [hitomoji_dark/piece_small.png](https://sunfish-shogi.github.io/shogi-images/hitomoji_dark/piece_small.png)     |
| 二文字   | `pieces-futamoji.avif` | [futamoji/piece_small.png](https://sunfish-shogi.github.io/shogi-images/futamoji/piece_small.png)               |

くっきりの盤は地を `#daa244` にし、太い黒線を使います。二文字の盤は配布元の樹脂の盤の `#d69b00` と黒い線を使います。[board/resin_458x500.svg](https://sunfish-shogi.github.io/shogi-images/board/resin_458x500.svg)

盤の上の印の色は ADR 0139 の決定 2 で決めます。

ダークの盤は配布元の白い線を使い、黒い駒が見えやすいよう、地を配布元の `#333333` から `#444444` に明るくしました。黒い駒と盤の明るさの比は約 1.51 から約 1.95 になり、直前の手の印と盤の比は約 3.1 です。[board/dark_458x500.svg](https://sunfish-shogi.github.io/shogi-images/board/dark_458x500.svg)

- 配布元: Shogi Images（https://sunfish-shogi.github.io/shogi-images/）
- ライセンス: CC0 1.0（https://creativecommons.org/publicdomain/zero/1.0/）

## 元にしたファイル（`source/`）

| ファイル                  | 中身                                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `pieces.png`              | 配布元の `hitomoji_wood/piece_small.png` を無加工で収録したもの。成駒の字も黒い                                       |
| `hitomoji-small.png`      | 配布元の `hitomoji/piece_small.png` を無加工で収録したもの（2026-12-23 に取得）。木目のない一文字駒で、成駒の字が赤い |
| `promoted-red.py`         | 上の 2 つから、成駒の字だけを赤くした絵を作るスクリプト                                                               |
| `pieces-promoted-red.png` | `promoted-red.py` が書き出した絵。`pieces.avif` の元                                                                  |

## 成駒の字を赤くする

配布元には、木目の駒で成駒の字が赤い組がありません。そのため、木目の一文字駒の成駒（龍・馬・全・圭・杏・と。上下 2 向き）の字だけを赤くしています。字の形と木目、駒の形と影は変えていません。玉と、成っていない駒は元のままです。

- 木目の一文字駒と木目のない一文字駒は、字の形と並びが同じです（同じ配布元の同じ字）。木目のない一文字駒の緑の値から、点ごとの字の濃さ（0〜1）を「1 − 緑 ÷ 230」で求めます（地の色が `#ffe680`、字の赤が `#d40000` で、どちらも緑の値で区別できるため）。
- 木目の駒の字はほぼ黒（0）なので、「新しい色 = 元の色 + 赤 × 字の濃さ」で、字の所にだけ赤を足します。字の外の点は 1 つも変わりません。
- 赤は、配布元のほかの組（一文字、ゴシック、二文字）の成駒と同じ `#d40000` です。木目の地の色（平均）との明るさの比は約 3.2 です。

作り直すときは、この `assets` のディレクトリで次を実行します（Python 3、Pillow、NumPy が要ります）。

```sh
python3 source/promoted-red.py
avifenc -q 60 --qalpha 100 -y 444 -s 0 -j 1 source/pieces-promoted-red.png pieces.avif
avifenc -q 60 --qalpha 100 -y 444 -s 0 -j 1 source/pieces-clear.png pieces-clear.avif
avifenc -q 60 --qalpha 100 -y 444 -s 0 -j 1 source/pieces-dark.png pieces-dark.avif
avifenc -q 60 --qalpha 100 -y 444 -s 0 -j 1 source/pieces-futamoji.png pieces-futamoji.avif
```

駒のスプライトは avifenc 1.4.2（aom 3.15.3）で生成しました。同じ版なら、同じファイルができます。

## 形式と圧縮

駒のスプライトは AVIF にしています。画面のビルドが対象にするブラウザー（Vite の既定。Chrome 111、Firefox 114、Safari 16.4 以降）は、どれも AVIF を描けます。駒は SVG の `<image>` で描くので、ブラウザーごとに形式を選び分けることはできません。

- 色は非可逆圧縮（品質 60）です。色を間引かない 4:4:4 にしているので、成駒の赤い字の縁がにじみません。元の PNG との差（PSNR）は、以前の WebP（品質 90、色を間引く 4:2:0）より小さくなります。
- 透明度（α）は可逆圧縮です。駒の輪郭と影の形は元の PNG と 1 点も変わりません。
- 大きさ（バイト）: 木目 67,026 → 41,895、くっきり 53,452 → 26,782、ダーク 52,820 → 29,596、二文字 57,144 → 31,966（左が以前の WebP）。
- 盤の木目（`board-wood.webp`）は駒ではないので WebP のままです。
