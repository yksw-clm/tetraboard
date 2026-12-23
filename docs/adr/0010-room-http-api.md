# 0010 ルームの作成・参加と入室券の HTTP API、ルームの ID と URL の形

- 状態: 採用
- 一部を [0011](0011-match-archive.md) で変更: 片付けでは作った印を残さず、ストレージを丸ごと消す
- 一部を [0016](0016-staging-deploy.md) で変更: 決定 7 の Vitest の auxiliary Worker の名前（`tetraboard-realtime` → `tetraboard-local-realtime`）
- 一部を [0026](0026-room-game-slots.md) で変更: 決定 4 の上限の表に、読み込み用の形の取得の上限（`ROOM_SHAPE_RATE_LIMITER`、`room-shape:<接続元>`）を足す。参加と券の上限（`ROOM_ACCESS_RATE_LIMITER`）では数えない
- 一部を [0033](0033-room-list.md) で変更: 公開ルームの一覧（まだ決めていないこと）。`POST /api/rooms` の体に任意のルーム名を足す（決定 3）
- 一部を [0039](0039-room-leave.md) で変更: 決定 3 の API に退室（`POST /api/rooms/:roomId/leave`）を足す。回数の上限は参加と券と同じ `ROOM_ACCESS_RATE_LIMITER`
- 一部を [0184](0184-one-match-at-a-time.md) で変更: ルームごとに席を持てるのは待っているルームだけ。指している間は、ほかのルームの席に着けず、ルームを作れない（`playing_elsewhere`）
- 日付: 2026-12-16

## 状況

対局ルーム（[0006](0006-game-room.md)）は、RPC と WebSocket（[0007](0007-room-websocket.md)）で動く。ブラウザから入る道がまだない。0007 で、画面の Worker が入室券を出す API は、ゲストとログインのタスクに回していた。[0009](0009-guest-account-session.md) でゲストとセッションができ、ルームの `playerId` にはアカウントの内部 ID をそのまま使うと決めた。

このとき、次のことを決める必要がある。

- ルームの ID（Durable Object の名前）の形と、ルームの画面と招待の URL の形。URL は共有されて外に残るので、後から変えにくい。
- 画面の Worker の API の道と、応答の形。
- API の回数の上限。0008 の「まだ決めていないこと」で、画面の Worker の API の上限は、その道を作るタスクで決めることにしていた。
- 観戦者の入室券を、セッションのない人にも出すか。

旧版（旧リポジトリ `yksw-clm/tetraboard-2026` の `docs/inventory/play.md`、`findings.md`）について、次のことが分かっている。

- 部屋番号は 0〜99999 の 5 桁の乱数で、閉じた部屋の番号を使い回す。使い回しで古い招待が新しい部屋を指さないように、招待 URL は `/rooms/:id?invite=<instanceId>`（部屋の世代）にしていた。空き番号が見つからなければ `code_unavailable`（503）で断る。
- 「部屋番号で参加」の入力欄は画面になく、参加は公開一覧と招待 URL からだった。番号を人が打つ場面はなかった。
- すべてのルームが公開で、観戦者は名前の入力も認証もなしで入れた。
- ルームの作成と WebSocket の接続に、回数と数の制限がなかった（`findings.md` の「守りと不具合の候補」）。
- 作成した人は、そのまま席に着いた。

テストについて、次のことを確かめた。

- `@cloudflare/vitest-plugin` では、テストする Worker のほかに、別の Worker を「auxiliary Worker」として同じ workerd の中で動かせる（[Configuration](https://developers.cloudflare.com/workers/testing/vitest-integration/configuration/)）。
  > Auxiliary Workers are configured using the `workers` array, containing regular Miniflare `WorkerOptions` objects.
- auxiliary Worker は、ビルドした JavaScript でなければならない（同じページ）。
  > Cannot have TypeScript entrypoints. You must compile auxiliary Workers to JavaScript first.
- Cloudflare の例（[multiple-workers](https://github.com/cloudflare/workers-sdk/tree/main/fixtures/vitest-plugin-examples/multiple-workers)）は、`globalSetup` で auxiliary Worker をビルドし、`scriptPath` でその出力を指す。`cloudflare.config.ts` は auxiliary Worker では読めない（例の `vitest.config.ts` のコメント: "Auxiliary Workers can't load their `cloudflare.config.ts` yet"）。
- 試したところ、画面の Worker のテストの組に `apps/realtime` のビルドの出力（`.cloudflare/output/v1/workers/default/bundle/index.js`）を auxiliary Worker として足すと、画面の Worker の設定の `GAME_ROOM`（`worker: "tetraboard-realtime"`）がそのまま本物の `GameRoom` につながった。テストだけの service binding で realtime の Worker の `fetch` を呼び、入室券で WebSocket がつながることも確かめた。
  - ただし、`scriptPath` を `modules: true` で読ませると、モジュールの置き場所がテストの作業ディレクトリ（`apps/web`）からの相対パスになり、`../realtime/…` が外に出て、workerd が `internal error` で起動しない。auxiliary Worker に `modulesRoot` としてリポジトリのルートを渡すと動く。

## 決定

### 1. ルームの ID は、使い回さない 10 文字の乱数にする

- ルームの ID は、`0123456789abcdefghjkmnpqrstvwxyz`（Crockford の base32 を小文字にしたもの。`i`、`l`、`o`、`u` を含まない）から 10 文字を選んだ文字列にする（50 ビット）。`crypto.getRandomValues` から作る。
- ID は画面の Worker が作り、そのまま `GAME_ROOM.getByName(roomId)` の名前にする。
- 作るときに、ほかのルームが同じ ID を持っていれば（`create` が `room_exists` を返せば）、新しい ID で作り直す。3 回まで試し、それでも作れなければ `503` を返す。50 ビットでは、ふつうは起きない。
- ID の照合は `/^[0-9a-hjkmnp-tv-z]{10}$/` にする。形が合わない ID の API は、Durable Object を呼ばずに `404`（`room_not_found`）を返す。
- ID は資格ではない。知っていれば誰でも観戦と参加ができる（今は旧版と同じく、すべてのルームが公開）。

### 2. ルームの画面と招待の URL は、同じ `/rooms/:roomId` にする

- ルームの画面の URL は `/rooms/:roomId`。招待の URL も同じで、世代や招待の値を付けない。
- 画面そのものは、画面のタスクで作る。ここで決めるのは URL の形だけ。

### 3. API の道と形

すべて `POST` で、本文は JSON（`Content-Type: application/json`、8 KiB まで）。応答には `Cache-Control: no-store` を付ける。Origin の確認は 0009 の決定 6 のとおり `hooks.server.ts` が行う。

| 道                                | 本文                                       | 本人     | 成功                         | 呼ぶ RPC                                 |
| --------------------------------- | ------------------------------------------ | -------- | ---------------------------- | ---------------------------------------- |
| `POST /api/rooms`                 | `{ gameId, settings?, seatCount?, seat? }` | 要る     | `201` `{ roomId, snapshot }` | `create`（ホストは本人）→ `join`（本人） |
| `POST /api/rooms/:roomId/join`    | `{ seat? }`（省いてよい）                  | 要る     | `200` `{ snapshot }`         | `join`                                   |
| `POST /api/rooms/:roomId/tickets` | なし                                       | 要らない | `201` `{ ticket }`           | `issueTicket`                            |

- `playerId` とホストには、セッションのアカウントの内部 ID（`locals.session.accountId`）をそのまま使う（0009 の決定 1）。本文に `playerId` を書かせない。
- `POST /api/rooms` は、作った人をそのまま席に着かせる（`seat` を省けば番号が最小の席）。0006 の `create` は作った人を座らせないが、それは RPC の形で、マッチングのように座らない人が作る場合のためである。HTTP の API で作るのは、自分で遊ぶ人だけなので、作成と着席を 1 回の呼び出しにする。`join` が断られたら（新しいルームでは `invalid_seat` だけが起こりうる）、その理由を返す。作ったルームは、席の空いた待ちのルームとして残る。
- `POST /api/rooms/:roomId/join` は、0007 の WebSocket の `join` と同じ RPC を呼ぶ。画面は、入室券を取る前に HTTP で座っても、つないでから WebSocket で座ってもよい。
- `POST /api/rooms/:roomId/tickets` は、セッションがあれば本人の内部 ID の券を、なければ観戦者（`playerId: null`）の券を出す。席に着いていない本人の券でつないでも観戦者として見え、あとで座れば同じ接続のまま席の参加者になる（0007 の決定 2）。
- 対局の開始、操作、投了は、今までどおり WebSocket だけで行う（0007）。HTTP の API は足さない。

失敗の応答は、本文を `{ error: { code, … } }` にする（`429` だけは本文なし）。ルームが返した `RoomError`（0006 の決定 5）は、そのまま `error` に入れる。

| 状況                                                                                      | 状態  | `code`                    |
| ----------------------------------------------------------------------------------------- | ----- | ------------------------- |
| 本文が JSON でない、形が合わない、大きすぎる                                              | `400` | `invalid_request`         |
| セッションがない（作成と参加）                                                            | `401` | `unauthenticated`         |
| ID の形が合わない、ルームがない                                                           | `404` | `room_not_found`          |
| `unknown_game`、`invalid_settings`、`invalid_seat_count`、`invalid_seat`                  | `400` | ルームの値のまま          |
| ほかのルームの拒否（`seat_taken`、`room_full`、`already_seated`、`already_started` など） | `409` | ルームの値のまま          |
| 回数の上限を超えた                                                                        | `429` | なし（`Retry-After: 60`） |
| 3 回試しても ID がぶつかった                                                              | `503` | `room_id_unavailable`     |

### 4. 回数の上限を、接続元ごとに 2 つかける

0008、0009 と同じ Workers の Rate Limiting の binding で、画面の Worker に 2 つ足す。キーは 0008 と同じ作り方（`packages/client-address`）の接続元に、前置きを付ける。

| binding                    | namespace | 値            | 数える道            | キー                   |
| -------------------------- | --------- | ------------- | ------------------- | ---------------------- |
| `ROOM_CREATE_RATE_LIMITER` | `"1003"`  | 60 秒に 10 回 | `POST /api/rooms`   | `room-create:<接続元>` |
| `ROOM_ACCESS_RATE_LIMITER` | `"1004"`  | 60 秒に 60 回 | `join` と `tickets` | `room-access:<接続元>` |

- 数えるのは、本文と ID の形、セッションを確かめたあと、RPC を呼ぶ前にする。形の合わない要求とセッションのない作成は Durable Object を呼ばないので、数えない。
- **作成を別にする理由:** 作ったルームは Durable Object のストレージに残る（片付けはまだない。「まだ決めていないこと」）。参加や券と違い、1 回ごとに消えないものが増える。1 人がふつう 60 秒に作るルームは 1〜2 個で、学校や携帯の回線（CGNAT）で数人が 1 つのアドレスを分け合うことを見込んで 10 回にする。
- **参加と券を 60 回にする理由:** 券は WebSocket の接続ごとに 1 枚要るので、券の回数は接続の回数（0008 の 60 秒に 60 回）とほぼ同じになる。同じ値にして、接続の上限より先に券の上限で断られないようにする。参加は 1 つのルームで 1 回で、数に響かない。
- ゲストの作成の上限（0009、`GUEST_RATE_LIMITER`）とは別に数える。

### 5. 置き場所

- API の判断は `apps/web/src/lib/server/room/` に、SvelteKit に依存しない関数として置く（0009 の決定 7 と同じ形）。`Request`、セッション、ルームの namespace（`getByName` を持つもの）、上限、ID を作る関数を受け取り、`Response` を返す。
- ルート（`src/routes/api/rooms/…/+server.ts`）は、`locals`、`params`、`env` を渡すだけにする。
- 応答の本文の型は、画面からも使えるように `apps/web/src/lib/room-api.ts` に型だけで置く。

### 6. 開発用の `ping` を消す

- `/api/realtime/ping`（0005）と、`GameRoomRpc` の `ping` を消す。画面の Worker から対局ルームを呼ぶ道（決定 3）ができたため。0005、0006、0007、0009 で「この道ができたら消す」としていたものである。

### 7. テスト

- 画面の Worker の Workers のテストの組（0009 の決定 9）に、`apps/realtime` を auxiliary Worker として足す。
  - `globalSetup` で `apps/realtime` を `vite build` し、出力（`apps/realtime/.cloudflare/output/v1/workers/default/bundle/index.js`）を `scriptPath` で読ませる。`modulesRoot` にリポジトリのルートを渡す（「状況」）。
  - auxiliary Worker は `cloudflare.config.ts` を読めないので、名前（`tetraboard-realtime`）、互換の日付、`GameRoom`（SQLite）、`WS_RATE_LIMITER` を、テストの設定に Miniflare の形で書く。`apps/realtime/cloudflare.config.ts` とずれないよう、テストの設定にその旨を書く。
  - テストだけの service binding（`REALTIME`）で realtime の Worker の `fetch` を呼び、`/ws/rooms/:roomId` へつなぐ。本番の設定には足さない。
- 受け入れ条件のテスト: ゲスト 2 人を API（`guestResponse`）で作り、1 人目がルームを作って座り、2 人目が参加し、2 人がそれぞれ入室券を取り、realtime の Worker の `/ws/rooms/:roomId` に WebSocket でつなぐ。それぞれ自分の席の `snapshot` を受け取る。
- ほかに確かめること: セッションのない作成と参加は `401` で Durable Object を呼ばない、形の合わない ID は `404` で呼ばない、上限を超えたら `429` で呼ばない、ID がぶつかったら作り直す、ルームの拒否の状態の振り分け、セッションのない券は観戦者として入る、本文の形が合わなければ `400`。

## 理由

- **使い回さない乱数の ID にする理由:**
  - 旧版は 5 桁の番号を使い回したので、古い招待が新しい部屋を指さないように世代の値（`instanceId`）を URL に足し、空き番号を探す処理と `code_unavailable` が要った。使い回さない ID にすれば、URL は ID だけで済み、世代も空き番号の検索も要らない。
  - 番号を人が打つ場面は旧版にもなかった（参加は一覧と招待 URL から）。短さの利点がない。
  - 50 ビットあれば、ID を当て推量で叩いても既存のルームに当たらない。知らない ID への接続はストレージに何も書かない（0007）ので、叩かれて残るものもない。
  - 小文字と数字だけにするのは、URL の大文字と小文字の違いで迷わないようにするため。読み違えやすい `i`、`l`、`o`、`u` を外す。
- **作成と着席を 1 回にする理由:** 画面の「ルームを作る」は、いつも「作って座る」である。分けると、作って座る前に失敗したときに、誰も座らないルームが残りやすく、往復も 1 回増える。RPC の形（0006）は変えない。
- **HTTP にも `join` を置く理由:** 画面が、つなぐ前に席を決めたいとき（作成の直後に招待の URL から入るなど）に、接続を待たずに座れる。処理は WebSocket の `join` と同じ RPC で、規則は 1 か所のまま。
- **セッションのない人にも観戦者の券を出す理由:**
  - 見るだけの人にアカウントを作ると、ルームの URL を開いただけの人やボットの分だけ `accounts` の行が増える。0009 で、ゲストを最初のアクセスで作らないと決めた理由と同じ。
  - 観戦者の券は `playerId` を持たないので、本人を確かめる意味がない。旧版も、観戦は名前も認証もなしだった。
  - 観戦を制限するときは、この API の確認を変えるだけで済む（0007 の「観戦者にも券を要るようにしておく理由」）。
- **上限を接続元でかける理由:** 0008 と同じく、アカウントの ID をキーにすると、ゲストを作り直せば逃れられる。ゲストの作成にも上限はあるが、接続元のほうが逃れにくい。

## 却下した案

- **旧版と同じ 5 桁の番号と、世代の値つきの招待 URL。** 上のとおり、世代と空き番号の検索が要り、URL が 2 つの値になる。
- **ID に UUID を使う。** 36 文字で URL が長くなる。50 ビットで足りる。
- **作成の API では座らせない（RPC と同じ形）。** 画面がいつも続けて `join` を呼ぶことになり、その間の失敗で空のルームが残る。
- **`create` の RPC に、作った人を座らせる指定を足す。** 0006 の RPC の形を変えることになる。2 回の RPC は同じ Durable Object への呼び出しで、新しいルームの `join` が断られるのは席の番号を誤ったときだけなので、1 回にする利点が小さい。
- **券を出すにもセッションを要る（0009 の決定 5 の「観戦する」前にゲストを作る）。** 上のとおり、見るだけの人の行が増える。
- **上限を 1 つの binding にまとめる。** 消えずに残るものが増える作成と、残らない参加・券では、ふさわしい値が違う。
- **ID の形の照合を `packages/realtime-api` に置き、realtime の Worker の `/ws/*` でも使う。** 0005 で、このパッケージは型だけにしている。`/ws/*` は 0008 の上限で守っている。

## まだ決めていないこと

- **始まらないまま放置されたルームの片付け:** 作ったルームは、片付けがないので Durable Object のストレージに残る。旧版は、最後の活動から 24 時間で閉じていた。0006 の「終わったルームのデータを消す時期」とあわせて、対局の保存（TB-10）か退室のタスクで決める。それまでは、決定 4 の作成の上限で増え方を抑える。
  - 片付けは、ルームを作った印（`room` の行に当たるもの）を残し、同じ ID への `create` が `room_exists` を返し続ける形にする。決定 1 の「使い回さない」は、`room_exists` が返ることだけで保たれている。旧版のように Durable Object のストレージを丸ごと消すと、消した ID への `create` がまた成功し、まれに古い招待や共有した URL が新しいルームを指す（決定 2 で URL に世代の値を持たないので、ほかに防ぐ手段がない）。
- **1 つのアカウントが同時に座れる席の数:** 旧版は全体で 1 席だった。今はルームごとに座れる。マッチングのタスクで決める。
- **非公開のルーム:** 旧版にはなかった。足すときは、`tickets` と `join` で確かめる。
- **公開ルームの一覧（ロビー）:** ルームの一覧をどこに持つか（D1 の索引など）は、ロビーのタスクで決める。
- **ルームの画面と、つなぎ直し:** 画面のタスクで、決定 2 の URL に作る。
