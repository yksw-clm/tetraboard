# 0001 開発の土台

- 状態: 採用
- 一部を [0005](0005-realtime-worker.md) で変更: テストの道具（`@cloudflare/vitest-pool-workers` → `@cloudflare/vitest-plugin`）
- 一部を [0019](0019-webkit-component-tests.md) で変更: `packages/shogi-ui` のテストは WebKit でも走らせる
- 日付: 2026-12-14

## 状況

TetraBoard を新しいリポジトリで作り直す。実行環境は旧版と同じ Cloudflare（Workers、D1、Durable Objects、R2）を使い、画面は SvelteKit で作る。最初に、道具とリポジトリの構成を決める必要がある。

## 決定

| 対象                 | 選んだもの                                                              |
| -------------------- | ----------------------------------------------------------------------- |
| 道具のバージョン固定 | mise（`mise.toml`）                                                     |
| パッケージの管理     | Bun の workspaces。`apps/*` にアプリ、`packages/*` に共通のコードを置く |
| 画面                 | SvelteKit と `@sveltejs/adapter-cloudflare`                             |
| lint                 | oxlint（`.svelte` の `<script>` も対象）                                |
| 整形                 | oxfmt。`.svelte` だけ Prettier と `prettier-plugin-svelte`              |
| 型の確認             | TypeScript（strict）と svelte-check                                     |
| テスト               | Vitest。画面の部品は Vitest の browser mode（Playwright の Chromium）   |
| Git hooks            | 入れない。確認は CI に任せる                                            |

## 理由

- **mise、Bun、oxlint、oxfmt**: 旧版で使っていて、困った点がなかった。道具を変える理由がないものは変えない。
- **Vitest**: 旧版は `bun test` だった。今回は、Workers、D1、Durable Objects を本物に近い環境で試せる `@cloudflare/vitest-pool-workers` と、Svelte の部品のテストを、どちらも Vitest で書けるので選んだ。
- **整形で 2 つの道具を使う理由**: oxfmt は `.svelte` を整形できない。`.svelte` だけ Prettier で整形する。どちらも行の幅を 100 にそろえ、それ以外は既定の値を使う。oxfmt が `.svelte` を扱えるようになったら、Prettier をやめる。
- **Git hooks を入れない理由**: 一人で開発するので、コミットのたびの確認と CI の確認が二重になる手間のほうが大きい。`main` へは CI が通った PR しか入らない。

## まだ決めていないこと

- **Durable Objects を別の Worker に分けるか**: 対局ルームやマッチングの置き場所は、ゲームの共通の型を設計するときに、別の ADR で決める。今の雛形は SvelteKit のアプリ 1 つだけ。
- **デプロイ**: Cloudflare への反映の手順と、`wrangler` の設定は、最初にデプロイするときに決める。
