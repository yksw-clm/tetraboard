# 0105 CI が使う action と依存の固定と更新

- 状態: 提案
- 日付: 2026-12-22

## 状況

CI とステージングのデプロイでは、GitHub Actions の外部 action と Bun の依存パッケージを使う。参照する版と更新の手順をそろえる。

## 決定

1. 外部 action はコミット SHA で指し、同じ行のコメントに版を書く。`check:static` の `scripts/ci/check-action-pins.ts` で確かめる。
2. Dependabot で月に1回、外部 action と依存パッケージ（minor・patch）の更新をそれぞれ1つの PR にまとめる。版の公開から7日待って更新対象にする。依存パッケージのメジャー更新は手で行い、Dependabot の自動リベースは止める。
3. インストール時のスクリプトは `trustedDependencies` に書いた依存だけに許す。CI では `bun install --frozen-lockfile` を使う。

## 理由

- タグは書き換えられる。コミット SHA で実行する版を固定し、コメントで版を読めるようにする。
- 更新をまとめると PR の数を抑えられ、CI を回す回数も減る。
- Dependabot の PR で動く CI は秘密を使わない。ステージングの自動デプロイは `main` への push の CI が成功したときだけ実行するため、Dependabot の PR からは動かない。

## 却下した案

- **pinact や zizmor などを足す。** 道具が増える。
- **週に1回、依存ごとに PR を出す。** PR と CI の実行が増える。
- **Renovate を使う。** 設定と GitHub App が増える。

## まだ決めていないこと

- mise で入れる Bun と Node.js の版の更新と、`mise.lock` によるハッシュの固定は Dependabot の対象外で、扱いはまだ決めていない。
