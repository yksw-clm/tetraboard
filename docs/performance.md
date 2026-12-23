# 表示の速さを測る

ページが表示されるまでの時間と、最初に読むファイルの量を測る。変更の前後を同じ条件で比べ、どのファイルや読み込みの順が表示に影響するかを確かめる。

## 測る対象と条件

ロビー、ゲーム、遊び方、練習、ルーム、棋譜、プレイヤーのページを対象にする。時間を測るパスは変更に合わせて選ぶ。

- `cold` は、キャッシュもログインもないブラウザで初めて開く。
- `warm` は、同じブラウザで一度開き、新しいタブで開き直す。
- `guest` は、ゲストとしてログインした状態で初めて開く。ゲストは実行ごとに 1 つ作る。ログイン状態は一時ディレクトリに置き、終了時に消す。

Playwright の Chromium を使う。端末は Android の Chrome とし、390 × 844、DPR 3、タッチあり、言語は `ja-JP` にする。CDP で Lighthouse の slow 4G 相当を当てる。レイテンシは 562.5 ms、下りは 1474.56 kbps、上りは 675 kbps とする。変更の前後を比べるときは `--cpu 4` にそろえ、回数はページと状態ごとに 3 回とする。

計測は手元で流す。所要時間が長いため CI には入れない（[ADR 0019](adr/0019-webkit-component-tests.md)、[ADR 0054](adr/0054-cpu-tests-ci-and-bench.md)、[ADR 0077](adr/0077-ci-job-split.md)）。ステージングではふつうの閲覧の範囲で、1 回に 3 回ずつ、全部で数百回までにする。旧版の本番と開発用のホスト（`tetraboard.net`、`www.tetraboard.net`、`dev.tetraboard.net`）は測らない。`measure.ts` はこれらを指定すると止まる。CPU を絞って測る間は、同じ開発機でほかの重い処理を走らせない。時間は揺れるので最小と最大も書き、ファイル数と量を主な根拠にする。

## 測る手順

### ビルドの量

```sh
bun run --filter @tetraboard/web build
bun scripts/perf/bundle-size.ts
```

最初に読む JS と CSS の数、生の量、gzip の量を出す。ロビーと練習の画面の最初に読む JS（gzip）は、`bun scripts/check-bundle-budget.ts` が上限を超えていないかを確かめる。`bun run check:static` と CI の static ジョブで、ビルドのあとに走る。わざと増やすときは、理由を PR に書いて上限を上げる。対象を絞るときは `'/(app)/games/[gameId]'` のように route の ID を引数に渡す。JS の量をソースごとに見るときは `apps/web` で `bun run build --sourcemap` を実行し、リポジトリのルートで `bun scripts/perf/bundle-size.ts --sources` を流す。

### ステージングでの時間

```sh
bunx playwright install chromium # 初回だけ
bun scripts/perf/measure.ts --origin https://next.tetraboard.net --runs 3 --states cold,warm,guest --cpu 4 / /games/shogi /games/shogi/practice
```

最初に Chromium と Playwright の版を表示し、`--out` の JSON にも記録する。各回に TTFB、FCP、LCP、盤が出た時刻、CLS、INP の近い値、load、画像と音の読み始めと量を出す。INP の近い値は、load から 3 秒後に見えるメニューボタンを 1 回タップして測る。表の「—」は観測できた値がないことを表す。Chrome の Event Timing では短い操作が記録されないことがある。

`--cpu 1` で CPU の絞りを外し、`--network none` で回線の絞りを外す。`--block <正規表現>` で URL が合う要求を止める。この指定を使うと Playwright が HTTP キャッシュを無効にするため、効き目を比べるときは `cold` を使う。

棋譜とプレイヤーのページを測るときは、ステージングの D1 で対局数の多いプレイヤーを選び、そのプレイヤーのページ（`/users/<id>`）と最近の棋譜（`/matches/<id>`）を使う。D1 に対しては SELECT だけを実行する。ID は文書、PR、ログに書かない。

### 手元で読み込みの順を見る

開発サーバーを起動し、手元の URL を指定して結果を JSON に書く。

```sh
bun scripts/perf/measure.ts --origin http://localhost:5173 --runs 1 --states cold --cpu 1 --out /tmp/tetraboard-perf.json /games/shogi/practice
```

JSON の `resources` は読み始めの順に並ぶ。各ファイルの `start` と `end`（ms）、転送量と圧縮後の本体の量（バイト）を見て、HTML、モジュール、画像、音の読み込みがどこで重なるかを確かめる。要求の起点や Worker 内の要求を見るときは、Chromium の DevTools の Network で同じページを再読み込みする。ビルド後の読み込みの順を確かめるときは、開発サーバーの代わりにビルド済みの出力を手元で配る。

## 基準の結果

2026-12-22 にステージングで測った `main` の `9d143fd` の結果。

- Chromium の版は記録なし
- Playwright の版は記録なし

### 時間（ステージング、slow 4G、ms。中央値（最小〜最大））

基準の表は CPU 4 倍と絞り無しの各 3 回を合わせた 6 回（4 人将棋のゲームのページは 3 回）。CPU 条件による差は測定の揺れの範囲だった。

| 状態   | ページ                         | TTFB                | FCP              | LCP                  | CLS    | INP 近似 |
| ------ | ------------------------------ | ------------------- | ---------------- | -------------------- | ------ | -------- |
| 初めて | `/`                            | 627 (586–656)       | 2010 (1932–2060) | 2362 (2296–2380)     | 0      | ≤120     |
| 初めて | `/games/shogi`                 | 588 (585–591)       | 1980 (1964–2020) | 2234 (2220–2252)     | 0      | ≤40      |
| 初めて | `/games/shogi/practice`        | 590 (585–602)       | 2124 (2068–2156) | **5326 (5272–5376)** | 0      | —        |
| 初めて | `/games/four-reversi/practice` | 587 (582–653)       | 2080 (2032–2180) | **5074 (4936–5180)** | 0      | —        |
| 初めて | `/matches/<id>`                | 599 (584–658)       | 2008 (1984–2040) | 2270 (2252–2324)     | 0      | —        |
| 初めて | `/users/<id>`                  | **830 (812–881)**   | 2134 (2080–2164) | 2140 (2088–2168)     | 0      | ≤40      |
| 2 回目 | `/` ほか                       | 563                 | 616–652          | 636–680              | ≤0.002 | ≤40      |
| 2 回目 | `/users/<id>`                  | 808 (741–1337)      | 888 (828–1428)   | 1444 (1392–1980)     | 0      | ≤32      |
| ゲスト | `/`                            | 670 (624–694)       | 2096             | 2418                 | 0      | ≤48      |
| ゲスト | `/matches/<id>`                | 706 (624–805)       | 2116             | 2378                 | 0      | —        |
| ゲスト | `/users/<id>`                  | **1028 (948–1277)** | 2338             | 2344                 | 0      | ≤56      |

- 練習の画面の LCP は、盤が出た時刻（`board`、5.1〜5.6 秒）にあたる。
- 絞り無しの curl での TTFB（6 回）: 練習 45〜120ms、`/` 220〜545ms、`/games/shogi` 220〜315ms、`/matches/<id>` 445〜590ms、`/users/<id>` 770〜905ms、`/robots.txt` 40〜125ms。
- CLS はどのページでもほぼ 0。INP の近い値は 120ms 以下で、問題は見つからなかった。フォントはシステムフォントだけで、読み込むフォントはない。

### 量（初めての表示。転送量は br）

| ページ                         | JS（数 / 転送） | CSS（数 / 転送） | 画像（転送）                          | 音（転送）     | HTML                     |
| ------------------------------ | --------------- | ---------------- | ------------------------------------- | -------------- | ------------------------ |
| `/`                            | 44 / 115KiB     | 20 / 20KiB       | 3 / **249KiB**（`pieces.png` 233KiB） | なし           | 6KiB（展開すると 50KiB） |
| `/games/shogi`                 | 44 / 100KiB     | 21 / 20KiB       | 3 / 249KiB                            | なし           | 5KiB                     |
| `/games/shogi/practice`        | 52 / 153KiB     | 20 / 26KiB       | 2 / 248KiB                            | 6 / **259KiB** | 4KiB                     |
| `/games/four-reversi/practice` | 51 / 148KiB     | 20 / 26KiB       | 0                                     | 6 / 259KiB     | 4KiB                     |
| `/matches/<id>`                | 42 / 132KiB     | 16 / 20KiB       | 3 / 252KiB                            | なし           | 7KiB                     |
| `/users/<id>`                  | 39 / 90KiB      | 19 / 18KiB       | 2 / 5KiB                              | なし           | 5KiB                     |

ビルドの量（gzip、ページの nodes の imports の合計）: ロビー 92KiB、ゲーム 78KiB、練習 117KiB、ルーム 114KiB、棋譜 95KiB、プレイヤー（`/users`）69KiB。Svelte と SvelteKit の土台が約 110KiB（生）。

画像と音を読む時機:

- `pieces.png`（駒のスプライト、560x296 の PNG、233KiB）は、ロビー・ゲーム・棋譜・将棋の練習で HTML の直後（0.7 秒ごろ）から読み、3.7 秒ごろまで回線を使い続ける。ロビーでは、ゲームの絵（GameArt）の SVG に `<image>` が 72 個あり、すべてこれを指している。
- 効果音 6 つ（259KiB、うち `clock.mp3` 133KiB）は、練習とルームの画面が動き出した直後（`RoomFrame` の `soundPlayer.prepare()`）に、まだ触っていないうちから全部読む。設定のページでも同じ。（この基準のあと、[ADR 0112](adr/0112-practice-first-board.md) で着手音だけを先に読むようにし、[ADR 0146](adr/0146-practice-board-sooner.md) で残りを盤が出たあとに読むようにした。）

### 練習の画面の読み込みの順（slow 4G、絞り無しの CPU、1 回）

```
   0 → 1074  HTML
1044 → 2791  モジュール 44 件と CSS 20 件（HTML の modulepreload）
2796 → 3434  nodes/1（ルートのエラーページ）とその依存 ← HTML で先読みされず、直列で待つ
3444 → 5494  効果音 6 つ（259KiB）← 画面が動き出した直後
3445 → 4691  CPU 付きの規則（動的 import が 2 段）
4690 → 5323  CPU の Worker と、その中の規則
5483         盤が出る
```
