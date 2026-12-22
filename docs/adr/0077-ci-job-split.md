# 0077 CI の静的検査とテストを別のジョブで走らせる

- 状態: 採用
- 一部を [0090](0090-ci-playwright-deps-cache.md) で変更: Playwright の OS 依存の入れ方
- 日付: 2026-12-21

## 状況

main の CI（run 50787864120）で、`check` ジョブは 1 分 46 秒かかった。準備に約 9 秒、`check:static` に 38 秒（整形 5 秒、lint 1 秒、型 25 秒、ビルド 8 秒）、全パッケージのテストに 55 秒かかった。Playwright の準備は静的検査が終わるまでに済んでいた。

テストでは 15 個の Vitest が 4 vCPU を取り合い、Web のテストは起動が遅れて最後に終わった。CPU の読みが重いファイルでは、四人将棋の `rated-cpu-read` が 24.5 秒、五目並べの `cpu` が 17.8 秒かかった。

## 決定

1. `static` は `bun run check:static` で整形・lint・型・ビルドを確かめる。
2. `unit` は `bun run test:unit` でブラウザを使わないパッケージのテストを走らせる。Playwright の準備はブラウザのジョブで行う。
3. `browser` は Playwright の Chromium ヘッドレスシェル（`chromium --only-shell`）を準備し、`bun run test:browser` を走らせる。
4. `webkit` は引き続き、[0019](0019-webkit-component-tests.md) の印をつけたテストを WebKit で走らせる。
5. `check` は `static`・`unit`・`browser` の結果がすべて成功の場合だけ成功する。PR に必須のチェック名は `check` と `webkit` のままとする。テストのジョブを足すときは、`check` の `needs` と、成否を見る `env` と判定の両方に足す。足し忘れると、そのジョブは失敗しても PR のマージを止めない。

`scripts/ci/run-tests.ts` は、ワークスペースで `test` を持つパッケージを、`test:webkit` があれば `browser`、なければ `unit` に割り当てる。対象が空なら失敗する。手元の `bun run check` は静的検査と全パッケージの通常のテストを走らせる。

CPU のテストは [0054](0054-cpu-tests-ci-and-bench.md) に従う。同じ探索で合法手、仕事の固定値、上限をまとめて確かめる。Lv3 の再現性は候補が少なく、深い読みまで進む局面で確かめる。五目並べの棋譜再生は各モードで投了、退出、着手による終局を通す種を残す。

## 理由

- 静的検査、ブラウザなしのテスト、ブラウザのテストが別々のランナーで進む。Vitest が取り合う CPU を分け、ブラウザのテストの開始を早める。
- パッケージの分類には [0019](0019-webkit-component-tests.md) の既存の決まりを使う。パッケージを足したときも、ジョブの一覧を書き換えずに済む。
- 集約のジョブなら、ルールセットの必須チェック名を保ったまま、3 つのジョブの失敗、取り消し、スキップを検知できる。

## 却下した案

- **1 つのジョブのまま Vitest の shard や pool を変える:** 同じ 4 vCPU を複数のパッケージが使うため、CPU の取り合いが残る。
- **ルールセットの必須チェックを増やす:** 集約のジョブで結果を反映できるため、GitHub の設定を変える必要はない。
- **`browser` に静的検査と Playwright の準備の重ね合わせを残す:** 静的検査が終わるまでブラウザのテストの開始を待つことになる。

## 確かめ方

- 新しいチェックアウトで依存を入れ、型検査とビルドの前に `bun run test:unit` を走らせる。Chromium のヘッドレスシェルを入れた環境で `bun run test:browser` を走らせる。
- PR の CI で `static`・`unit`・`browser`・`webkit` が走り、`check` が依存する 3 ジョブの結果を反映することを確かめる。PR の CI が終わるまでの壁時計の時間を [0019](0019-webkit-component-tests.md) の 2 分の上限と比べる。
