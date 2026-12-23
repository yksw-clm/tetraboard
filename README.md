# TetraBoard

TetraBoard は、ブラウザですぐに遊べるオンライン対局サービスです（https://tetraboard.net）。四人で遊ぶボードゲームを中心に、人数がそろわなくても CPU と一緒に遊べます。このリポジトリでは、TetraBoard を作り直しています。

## 動かし方

道具のバージョンは [mise](https://mise.jdx.dev/) で固定しています（`mise.toml`）。

```sh
mise install                          # Bun と Node.js を入れる
bun install                           # 依存を入れる
bunx playwright install chromium webkit  # 画面の部品のテストで使うブラウザを入れる（初回だけ）
bun run --filter @tetraboard/web db:migrate  # 開発用の D1 に migration を当てる
bun run dev                           # 画面（5173）と realtime（5174）の 2 つの Worker を起動する
```

初回の起動前と migration が増えたときに `db:migrate` を実行します。画面と realtime の Worker は、同じ開発用の D1 を使います。開発用の D1 は `apps/web/.cloudflare/state/v3` にあります。
開発時の Worker 名は `tetraboard-local-web` と `tetraboard-local-realtime` です。2 つの Worker は `.cloudflare/dev-registry` を通じてつながります。

ローカルでログインを試す場合は、使う手段のクライアント ID とシークレットを `apps/web/.env.local`（git に入れない）に書き、次のように環境変数として読み込んで起動します。`bun run dev` は、`apps/web/.env.local` を自動では Worker に渡しません。両方の値がそろった手段のボタンが出ます。

| 手段    | 環境変数                                     | 登録するリダイレクト先                            |
| ------- | -------------------------------------------- | ------------------------------------------------- |
| Google  | `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`   | `http://localhost:5173/api/auth/callback/google`  |
| X       | `X_CLIENT_ID`、`X_CLIENT_SECRET`             | `http://localhost:5173/api/auth/callback/x`       |
| Discord | `DISCORD_CLIENT_ID`、`DISCORD_CLIENT_SECRET` | `http://localhost:5173/api/auth/callback/discord` |

```sh
(set -a; . apps/web/.env.local; set +a; bun run dev)
```

ローカルで管理画面を試すには、ログインしたブラウザーで `GET /api/session` を開き、`account.id` を確かめます。
`apps/web/.env.local` に `ADMIN_ACCOUNT_IDS=<自分の内部 ID>` を書き、上のコマンドで起動し直して、ログインした状態で `/admin` を開きます。

## よく使うコマンド

| コマンド                                      | すること                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `bun run dev`                                 | 画面（5173）と realtime（5174）の 2 つの Worker を起動する                                 |
| `bun run --filter @tetraboard/web db:migrate` | 開発用の D1 に未適用の migration を当てる                                                  |
| `bun run check`                               | `check:static` のあとにテストを実行する（CI では `static`・`unit`・`browser` の 3 ジョブ） |
| `bun run check:static`                        | 整形・lint・型・ビルドをブラウザなしで確かめる                                             |
| `bun run --filter @tetraboard/web game-art`   | ロビーと OGP の盤の絵の局面を、各ゲームの規則と CPU で作り直す                             |
| `bun run --filter @tetraboard/web ogp:images` | 起動中の開発サーバーを WebKit で撮り、OGP の画像を作り直す                                 |
| `bun scripts/check-csp.ts`                    | 主な画面の CSP の違反を 2 つのブラウザで確かめる（ADR 0094）                               |
| `bun run format`                              | 整形する                                                                                   |
| `bun run lint`                                | lint を実行する                                                                            |
| `bun run typecheck`                           | 型を確かめる                                                                               |
| `bun run test`                                | テストを実行する                                                                           |
| `bun run test:webkit`                         | `.webkit` の印がついたテストを WebKit で実行する                                           |
| `bun run build`                               | ビルドする                                                                                 |

## テストを書くときの決まり

ブラウザで描き方が分かれやすい見た目を確かめるテストは、ファイル名に `.webkit` の印をつけて WebKit でも走らせます。基準と仕組みは [ADR 0019](docs/adr/0019-webkit-component-tests.md) にあります。

## ディレクトリ

| 場所                        | 中身                                                             |
| --------------------------- | ---------------------------------------------------------------- |
| `apps/web`                  | 画面と HTTP の入口（SvelteKit）                                  |
| `apps/realtime`             | 状態を持つ処理（Durable Objects と定期処理）                     |
| `packages/client-address`   | Rate Limiting に使う接続元の正規化                               |
| `packages/short-id`         | ルームと対局の公開 ID                                            |
| `packages/game-core`        | ゲームの共通の型（契約）                                         |
| `packages/account-deletion` | 退会で消す行の SQL（画面と D1 の復旧の道具で共有）               |
| `scripts/d1-restore`        | D1 を戻したあとの退会とロビーの直し（[手順](docs/d1-backup.md)） |
| `packages/rating`           | レートの計算と表示用の換算                                       |
| `packages/realtime-api`     | 2 つの Worker の間の RPC の契約                                  |
| `packages/four-shogi`       | 四人将棋                                                         |
| `packages/ui`               | 画面の共有部品とデザイントークン                                 |
| `packages/shogi-ui`         | 将棋の盤、駒、駒台の共有部品                                     |
| `packages/stone-ui`         | 石の盤、石、席の印の共有部品                                     |
| `packages/reversi`          | リバーシ                                                         |
| `docs/rules/`               | ゲームの規則                                                     |
| `docs/adr/`                 | 技術上の判断とその理由                                           |

## 文書の案内

- 作業の決まり（文書の置き場所、ブランチと PR）: [CLAUDE.md](CLAUDE.md)
- 技術上の判断: [docs/adr/](docs/adr/)
- 表示の速さの測り方と基準: [docs/performance.md](docs/performance.md)
- ルームと観戦の負荷の測り方: [docs/load-check.md](docs/load-check.md)
- 依存の更新: [docs/dependency-updates.md](docs/dependency-updates.md)
- ステージングへのデプロイ: [docs/deploy.md](docs/deploy.md)
- tetraboard.net の切り替え: [docs/cutover.md](docs/cutover.md)
- D1 のバックアップと戻し方: [docs/d1-backup.md](docs/d1-backup.md)
- 切り替えの門番: [docs/gatekeeper.md](docs/gatekeeper.md)
- 監視とエラーの知らせ: [docs/monitoring.md](docs/monitoring.md)
- 運営の手順（通報への対応）: [docs/moderation.md](docs/moderation.md)
- バッジの絵の作り方と足し方: [docs/badge-art.md](docs/badge-art.md)
- ゲームの規則: [docs/rules/](docs/rules/)
