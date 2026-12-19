# 0019 将棋の盤と駒の部品のテストを WebKit でも走らせる

- 状態: 採用
- 日付: 2026-12-19

## 状況

[0001](0001-development-foundation.md) で、画面の部品のテストは Vitest の browser mode で Playwright の Chromium だけで走らせると決めた。

iPhone の Safari で、四人将棋の盤と駒台の駒が、持ち主の向きに回らず、すべて上向きに描かれていた。駒の部品（`shogi-ui` の `Piece`）が、回転を入れ子の `<svg>` 要素の `transform` 属性で書いていたためである。この属性は SVG 2 からの機能で、Chromium は従うが WebKit は無視する。テストは Chromium だけで走っていたので、気づけなかった。

## 決定

1. 駒の回転は、入れ子の `<svg>` を包む `<g>` の `transform` 属性で書く。`<g>` の `transform` は SVG 1.1 からあり、どのブラウザでも効く。
2. `packages/shogi-ui` のテストは、Chromium に加えて Playwright の WebKit でも走らせる。CI では WebKit も入れる。
3. 駒の向きのテストは、属性の文字列ではなく、描いた結果（駒の画像の外接矩形の縦横）で確かめる。属性の書き方だけを見るテストでは、ブラウザが従わない書き方を見逃すため。
4. ほかのパッケージ（`apps/web`、`packages/ui`）のテストは、これまでどおり Chromium だけで走らせる。WebKit が要る崩れが見つかったら、そのパッケージにも足す。

## 理由

- 利用者の多くはスマートフォンで遊び、iPhone のブラウザはすべて WebKit で動く。WebKit だけで崩れる描画は、Chromium のテストでは見つからない。
- 盤と駒は SVG を多く使い、ブラウザの差が出やすい。テストの数は少なく、WebKit を足しても時間はほとんど延びない。
- CI でブラウザを入れる時間は延びるが、`shogi-ui` に絞れば実行時間への影響は小さい。

## 却下した案

- **属性の書き方だけを Chromium で確かめる（`svg` に `transform` が無いこと）:** 今回の書き方は防げるが、WebKit で効かないほかの書き方は防げない。
- **すべてのパッケージのテストを WebKit でも走らせる:** CI の時間が延びる割に、今のところ WebKit の差が問題になるのは盤と駒の描画だけである。
- **CSS の `transform` で回す:** SVG の中の要素への CSS の `transform` は、`transform-origin` と `transform-box` の扱いがブラウザで揃わない時期が長かった。属性で書くほうが確実である。
