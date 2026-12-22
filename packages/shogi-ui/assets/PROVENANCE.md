# 素材の出典

[Shogi Images](https://sunfish-shogi.github.io/shogi-images/) の CC0 1.0 素材を使用しています。

- `pieces.webp` は駒の画像を並べたスプライトで、元画像の `source/pieces.png` から生成しました。ファイルサイズを約 7 割減らすため、色は非可逆圧縮（品質 90）とし、透明度（α）は可逆圧縮で保持しています。
- `board-wood.webp` は盤と駒台の木目の画像です。

- 配布元: Shogi Images（https://sunfish-shogi.github.io/shogi-images/）
- ライセンス: CC0 1.0（https://creativecommons.org/publicdomain/zero/1.0/）

駒のスプライトは cwebp 1.6.0（libsharpyuv 0.4.2）で生成しました。作り直すときは、このディレクトリで次を実行します。

```sh
cwebp -q 90 -alpha_q 100 -m 6 source/pieces.png -o pieces.webp
```
