# 0005 状態を持つ Worker（apps/realtime）の名前と設定、開発で 2 つの Worker を起動する方法

- 状態: 採用
- 一部を [0016](0016-staging-deploy.md) で変更: Worker の名前（mode ごとに `tetraboard-<環境>-<部品>`。開発とテストは `tetraboard-local-web`、`tetraboard-local-realtime`）
- 日付: 2026-12-16

## 状況

[0003](0003-durable-objects-worker.md) で、Durable Objects と定期処理を画面とは別の Worker（`apps/game-server`）に置くことにした。そのとき「開発のときに 2 つの Worker をどう起動するか」は、この Worker を作るときに決めることにしていた。

この Worker を作るにあたって、次のことが分かった。

- 0003 の境界（Durable Objects と定期処理はこの Worker、HTTP の API は画面の Worker）に従うと、この Worker には対局ルームのほかに、マッチングの待ち行列、大会の進行、ロビーの在室や通知、定期処理（掃除、集計）が入る。アカウント、認証、棋譜や大会の閲覧と登録のような HTTP の API は入らない。`game-server` という名前は、対局以外のものが入ると合わなくなる。
- 画面の Worker のアダプタ（`@sveltejs/adapter-cloudflare` 10.0.0）は、設定を `cloudflare.config.ts`（または Wrangler の設定ファイル）から読む。開発中の SvelteKit は Node.js で動き、binding は Wrangler の `getPlatformProxy` が用意する。そのため、Cloudflare の Vite プラグインの `auxiliaryWorkers`（1 つの Vite の中で別の Worker も動かす機能）は、画面の Worker では使えない。アダプタにもその設定はない。
- 別のプロセスで動いている Worker の Durable Object を呼ぶには、ローカルの「dev registry」を使う。各プロセスが、自分の Worker の名前と接続先をそこに書き、ほかのプロセスがそれを読む。
- dev registry の置き場所の既定値が、道具によって違う。Cloudflare の Vite プラグインは `~/Library/Preferences/cloudflare/dev-registry`（macOS の場合）、Wrangler の `getPlatformProxy` は `~/Library/Preferences/.wrangler/registry` を使う。既定のままでは、画面の Worker からもう 1 つの Worker が見つからない（`Worker "..." not found`）。どちらも、環境変数 `CLOUDFLARE_DEV_REGISTRY_PATH` があれば、そちらを使う。
- 画面の Worker の設定から、もう 1 つの Worker の設定（`cloudflare.config.ts`）を読み込むと、binding に Durable Object の型がそのまま付く。ただ、試したところ、画面の Worker の型チェックが、もう 1 つの Worker のソースとその依存までたどった。実行時の bundle には入らない。
- 0001 と 0003 で使うことにしていた `@cloudflare/vitest-pool-workers` は、`@cloudflare/vitest-plugin` に名前が変わった。古い名前のパッケージは更新されず、Vitest 5 に対応していない。

## 決定

### 1. 名前を `realtime` にする

0003 の `apps/game-server` を `apps/realtime` と呼ぶ。0003 の判断（Durable Objects と定期処理を画面とは別の Worker に置く）は変えない。

| もの                     | 名前                                                  |
| ------------------------ | ----------------------------------------------------- |
| 場所                     | `apps/realtime`（`@tetraboard/realtime`）             |
| Worker                   | `tetraboard-realtime`                                 |
| 2 つの Worker の間の契約 | `packages/realtime-api`（`@tetraboard/realtime-api`） |

画面の Worker の名前は `tetraboard-web` にする。

### 2. 2 つの Worker の設定は、どちらも `cloudflare.config.ts` に書く

- `apps/realtime` は、Durable Object の class（今は空の `GameRoom`）を `exports.durableObject({ storage: "sqlite" })` で書き出す。
- 画面の Worker は、`bindings.durableObject({ worker: "tetraboard-realtime", exportName: "GameRoom" })` で binding（`GAME_ROOM`）を作る。これが Wrangler の設定の `script_name` にあたる。`worker` には名前の文字列を渡し、`apps/realtime` の設定やコードは読み込まない。
- 設定の型と、型の生成（`cf workers types`）には、`cf` パッケージを使う。生成した型は `.cloudflare/types/`（Git に入れない）に置く。

### 3. 2 つの Worker の間の RPC の契約（型）は、`packages/realtime-api` に置く

- `packages/realtime-api` に、Durable Object が RPC で受け付けるメソッドを interface で書く（今は `GameRoomRpc` の `ping(): Promise<string>` だけ）。型だけで、実行するコードと Cloudflare への依存は持たない。
- `apps/realtime` は `class GameRoom extends DurableObject implements GameRoomRpc` と書く。契約を満たしていなければ、`apps/realtime` の型チェックで落ちる。
- 画面の Worker は、`src/app.d.ts` で `Cloudflare.Env` の `GAME_ROOM` を `DurableObjectNamespace<GameRoomRpc & Rpc.DurableObjectBranded>` と書き直す。契約にないメソッドを呼ぶと、画面の Worker の型チェックで落ちる。
- 画面の Worker が読み込んでよいのは契約のパッケージだけにする。`apps/web` から `apps/realtime` のファイルと `@tetraboard/realtime` を import することを、oxlint の `no-restricted-imports` で禁じる。
- ゲームの契約（[0002](0002-game-contract.md)、`packages/game-core`）とは別のパッケージにする。0002 はゲームと対局ルームの間の契約、この契約は 2 つの Worker の間の契約で、変わる理由が違う。

### 4. 開発では、2 つの Vite を別のプロセスで同時に起動し、dev registry でつなぐ

- `apps/realtime` も Vite と `@cloudflare/vite-plugin` で動かす（`vite dev`）。ポートは 5174 にする。画面の Worker は今までどおり 5173。
- ルートの `bun run dev` は、`apps/*` の `dev` を `bun run --filter` で同時に起動する。
- 各アプリの `vite.config.ts` で、`CLOUDFLARE_DEV_REGISTRY_PATH` が未設定ならリポジトリの `.cloudflare/dev-registry` の絶対パスを設定する。ルートからまとめて起動しても、アプリごとに起動しても同じ場所を見る。
- 起動の順番は問わない。あとから起動した Worker も、dev registry を通して見つかる。

### 5. `apps/realtime` のテストは `@cloudflare/vitest-plugin` で、Workers のランタイムの中で動かす

- `apps/realtime/vite.config.ts` に `cloudflareTest({ config: true })` を入れ、`cloudflare.config.ts` をそのまま読ませる。開発とテストで設定を 2 重に書かない。
- テストは `apps/realtime/test/` に置く。Durable Object には `cloudflare:workers` の `exports.GameRoom` から触る。
- `bun run check` の `test` で、ほかのパッケージと一緒に動く。CI の変更は要らない。

## 理由

- **`realtime` にする理由:** この Worker に入るものは、対局ルーム、マッチング、大会の進行、通知、定期処理と、ゲーム以外にも広がる。共通しているのは「状態を持ち、接続を保ち、時間で動く」ことで、その性質を名前にした。
- **`cloudflare.config.ts` にする理由:** アダプタ 10 と、Cloudflare の Vite プラグイン、Vitest のプラグインが、どれもこの形を読む。2 つの Worker を同じ形で書ける。
- **契約のパッケージにする理由:** 画面の Worker が知るのは RPC の形だけになる。`apps/realtime` の中身や依存を変えても、画面の Worker の型チェックに響かない。増える手間は、契約の interface を手で書くことと、`app.d.ts` の 1 行だけで、ずれは両側の型チェックで見つかる。
- **別のプロセスにする理由:** 上の「状況」のとおり、画面の Worker は開発中に workerd の中で動かないので、1 つのプロセスにまとめる方法がない。
- **各アプリの設定で dev registry の既定値を決める理由:** 起動方法や道具にかかわらず、同じリポジトリ内の場所を使うため。作業ツリー（worktree）ごとに置き場所が分かれるので、同時に開発しても Worker の名前がぶつからない。
- **`apps/realtime` も Vite で動かす理由:** テスト（Vitest のプラグイン）と開発（Vite のプラグイン）で、同じ `vite.config.ts` と `cloudflare.config.ts` を使える。`wrangler dev` を使うと、設定の読み方が 2 通りになる。

## 却下した案

- **`game-server` のままにする。** 対局以外のもの（大会、通知、定期処理）が入ると、名前と中身が合わなくなる。
- **画面の Worker の設定から、`apps/realtime` の設定を読み込んで型を付ける。** 画面の Worker の型チェックが、`apps/realtime` のソースと依存までたどる。
- **`auxiliaryWorkers` で 1 つの Vite にまとめる。** 画面の Worker のアダプタが、この設定を持たない。開発中の SvelteKit は workerd の中で動かないので、まとめられない。
- **dev registry の既定の場所を使う。** 上のとおり、2 つのプロセスが別の場所を見るので、つながらない。
- **`@cloudflare/vitest-pool-workers` を使う。** 名前が変わり、Vitest 5 に対応していない。

## まだ決めていないこと

- **ブラウザの WebSocket をどちらで受けるか:** 0003 のとおり、対局ルームをブラウザにつなぐタスクで決める。
- **デプロイ:** 2 つの Worker を反映する順番（`tetraboard-realtime` が先に要る）と手順は、最初にデプロイするときに決める。
- **画面から `apps/realtime` を呼ぶ確認用の道（`/api/realtime/ping`）:** 開発のときだけ応える。対局ルームの API ができたら消す。
