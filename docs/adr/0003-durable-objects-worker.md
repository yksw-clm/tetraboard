# 0003 Durable Objects を画面とは別の Worker に置く

- 状態: 採用
- 一部を [0005](0005-realtime-worker.md) で変更: Worker の名前（`apps/game-server` → `apps/realtime`）、テストの道具（`@cloudflare/vitest-pool-workers` → `@cloudflare/vitest-plugin`）
- 日付: 2026-12-14

## 状況

対局ルームとマッチングは、旧版と同じく Durable Objects で動かす。定期処理（cron）も要る。Durable Objects の class と定期処理の関数は、Worker の入口のモジュールから書き出す必要がある。

画面の Worker は `@sveltejs/adapter-cloudflare`（10.0.0）が作る。このアダプタは入口のモジュールを自分で生成し（`files/worker.js`）、HTTP の `fetch` だけを書き出す。自分の class や `scheduled` を足す設定はない（`index.d.ts` の `AdapterOptions` は `persistState`、`remoteBindings`、`worker` だけ）。

## 決定

- Durable Objects と定期処理は、画面とは別の Worker（`apps/game-server`）に置く。
- 画面の Worker（`apps/web`）は、Durable Objects の binding に `script_name` で `game-server` を指定して呼び出す。
- `apps/game-server` は、ゲームの契約（[0002](0002-game-contract.md)）を通してゲームを動かす。ゲームの名前で処理を分けない。

## 理由

- アダプタの生成する入口に手を入れると、アダプタを更新するたびに壊れるおそれがある。
- 対局の処理と画面の処理を分けると、対局の Worker を Vitest の `@cloudflare/vitest-pool-workers` で、画面なしにテストできる。

## まだ決めていないこと

- **ブラウザの WebSocket をどちらで受けるか:** 画面の Worker で受けて Durable Objects へつなぐか、`/ws/*` のような道を `game-server` に直接向けるか。対局ルームを作るときに決める。
- **開発のときに 2 つの Worker をどう起動するか:** `apps/game-server` を作るときに決める。
