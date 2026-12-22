# 0105 CI が使う action と依存の固定と更新

- 状態: 提案
- 日付: 2026-12-22

## 状況

CI とステージングのデプロイでは、GitHub Actions の外部 action と Bun の依存パッケージを使う。参照する版と更新の手順をそろえる。

## 決定

1. 外部 action はコミット SHA で指し、同じ行のコメントに版を書く。`check:static` の `scripts/ci/check-action-pins.ts` で書き方を確かめる。版のコメントとコミットが合っているかは確かめない。
2. 更新の PR は自動で作らない。弱い所の知らせは Dependabot alerts で受け取り、人または頼まれた作業者が修正の PR を作る。
3. ふだんの更新は月に 1 回、まとめて手で行う。公開から 7 日たっていない版は使わない。ただし、弱い所の直しは 7 日を待たずに入れる。Bun の依存には `bunfig.toml` の `minimumReleaseAge` を使う。手順は [依存の更新](../dependency-updates.md) に書く。
4. インストール時のスクリプトは `trustedDependencies` に書いた依存だけに許す。CI では `bun install --frozen-lockfile` を使う。

## 理由

- タグは書き換えられる。コミット SHA で実行する版を固定し、コメントで版を読めるようにする。
- 自動の PR は CI の枠を使い、確認する手間も増える。
- 出たばかりの版には、乗っ取られたことがまだ見つかっていない版が混じることがある。

## 却下した案

- **Dependabot の version updates と security updates で PR を自動で作る。** PR と CI の実行が増えるため、オーナーは手動で更新することにした。
- **pinact や zizmor などを足す。** 道具が増える。
- **Renovate を使う。** 設定と GitHub App が増える。

## まだ決めていないこと

- mise で入れる Bun と Node.js のハッシュを `mise.lock` で固定するかは、まだ決めていない。
