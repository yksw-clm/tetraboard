# 依存の更新

弱い所の知らせは Dependabot alerts で受け取り、直しは人が PR を作ります。
ふだんの更新は月に 1 回、まとめて手で行い、1 つの PR にします（[ADR 0105](adr/0105-ci-supply-chain.md)）。

## 外の action

`.github/workflows/` の `uses: owner/repo@SHA # vX.Y.Z` ごとに、公式リポジトリの最新リリースと公開日を確認します。

```sh
gh release view --repo owner/repo --json tagName,publishedAt
```

公開から 7 日たっていなければ前の版を使い続けます。更新する場合は、リリースノートを読み、破壊的な変更がないか確かめます。
タグが指すコミットの SHA を次のコマンドで取ります。注釈つきのタグでもコミットの SHA が返ります。

```sh
gh api 'repos/owner/repo/commits/<tag>' --jq .sha
```

SHA と版のコメントを一緒に直します。同じ action を複数の行で使っているときは全部そろえます。
`bun scripts/ci/check-action-pins.ts` で書き方を確かめます。

## Bun の依存

`bun outdated --filter '*'` で更新できる依存を一覧にします。
今の版の範囲内で上げるときは `bun update`、範囲を超える版には `bun add <名前>@<版>` を使います。
`bunfig.toml` の `minimumReleaseAge` により、新しく解決するときは公開から 7 日たっていない版は選ばれません。

メジャー更新ではリリースノートを読みます。ほかの更新と分けて PR を作ってもかまいません。
インストール時のスクリプトを持つ依存が増えたら `bun pm untrusted` に出ます。必要なものだけ `package.json` の `trustedDependencies` に足します。

## mise の Bun と Node.js

`mise ls-remote bun` や `mise ls-remote node` で版を調べ、公開から 7 日たった版を `mise.toml` に手で書きます。
Bun の公開日は `gh release view --repo oven-sh/bun 'bun-v<版>' --json publishedAt`、Node.js の公開日は [リリース一覧](https://nodejs.org/dist/index.json) で確かめます。

## 弱い所の知らせが来たとき

月 1 回の更新を待たず、直った版に上げる PR を作ります。公開から 7 日待つ必要はありません。
Bun の依存を上げるときは `bun add` に `--minimum-release-age=0` を付けます。

直す依存が自分の `package.json` にない間接の依存のときは、`bun why <名前>` で、それを求めている親を調べます。
親の新しい版が直った版を求めていれば、親を上げます。
親がまだ直っていなければ、ルートの `package.json` の `overrides` に直った版を書き、`bun install` で入れます。

```json
"overrides": { "<名前>": "<直った版>" }
```

親が直った版を求めるようになったら、`overrides` から外して親を上げます。外すだけでは `bun.lock` の版は変わらないので、親を上げて、`bun why <名前>` で直った版のままであることを確かめます。

## PR を出す

`bun run check` を通して PR を出します。ふだんの更新のタイトルは `chore: 依存を更新する（TB-123）` の形にします。
