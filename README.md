# TetraBoard

TetraBoard は、ブラウザですぐに遊べるオンライン対局サービスです（https://tetraboard.net）。四人で遊ぶボードゲームを中心に、人数がそろわなくても CPU と一緒に遊べます。このリポジトリでは、TetraBoard を作り直しています。

## 動かし方

道具のバージョンは [mise](https://mise.jdx.dev/) で固定しています（`mise.toml`）。

```sh
mise install                          # Bun と Node.js を入れる
bun install                           # 依存を入れる
bunx playwright install chromium      # 画面の部品のテストで使うブラウザを入れる（初回だけ）
bun run dev                           # 画面（5173）と realtime（5174）の 2 つの Worker を起動する
```

## よく使うコマンド

| コマンド            | すること                                                      |
| ------------------- | ------------------------------------------------------------- |
| `bun run dev`       | 画面（5173）と realtime（5174）の 2 つの Worker を起動する    |
| `bun run check`     | 整形・lint・型・テスト・ビルドをまとめて確かめる（CI と同じ） |
| `bun run format`    | 整形する                                                      |
| `bun run lint`      | lint を実行する                                               |
| `bun run typecheck` | 型を確かめる                                                  |
| `bun run test`      | テストを実行する                                              |
| `bun run build`     | ビルドする                                                    |

## ディレクトリ

| 場所                    | 中身                                         |
| ----------------------- | -------------------------------------------- |
| `apps/web`              | 画面と HTTP の入口（SvelteKit）              |
| `apps/realtime`         | 状態を持つ処理（Durable Objects と定期処理） |
| `packages/game-core`    | ゲームの共通の型（契約）                     |
| `packages/realtime-api` | 2 つの Worker の間の RPC の契約              |
| `packages/reversi`      | リバーシ                                     |
| `docs/rules/`           | ゲームの規則                                 |
| `docs/adr/`             | 技術上の判断とその理由                       |

## 文書の案内

- 作業の決まり（文書の置き場所、ブランチと PR）: [CLAUDE.md](CLAUDE.md)
- 技術上の判断: [docs/adr/](docs/adr/)
- ゲームの規則: [docs/rules/](docs/rules/)
