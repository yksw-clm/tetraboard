# 0007 ブラウザの WebSocket を realtime の Worker で受け、入室券で参加者を結びつける

- 状態: 採用
- 一部を [0014](0014-room-cpu-seats.md) で変更: ブラウザから送る操作に `addCpu`、`removeCpu` を足す
- 一部を [0015](0015-room-page.md) で変更: ブラウザへの `snapshot` のメッセージに、送ったときのルームの時刻 `serverNow` を足す
- 一部を [0016](0016-staging-deploy.md) で変更: 決定 1 の WebSocket の route と Worker 名（ステージングでは `next.tetraboard.net/ws/*` を `tetraboard-staging-realtime` に向ける。本番の route は切り替えのときに決める）
- 一部を [0055](0055-room-chat.md) で変更: ブラウザからの `chat`、`stamp` とサーバーからの `chat` を足す
- 一部を [0085](0085-ready-start-and-rematch.md) で変更: ブラウザから送る操作の `start` をなくし、`ready`（準備完了を付けるか外す）と `removePlayer`（ホストが待機中の人を席から外す）を足す
- 一部を [0117](0117-connection-count-limit.md) で変更: 「まだ決めていないこと」の、同じ人が多くの接続を開くことの制限を決める
- 一部を [0147](0147-ticket-subprotocol.md) で変更: 決定 1 の道の形と決定 2 の券の渡し方（券を URL のクエリではなく WebSocket のサブプロトコルで渡す）
- 日付: 2026-12-16

## 状況

対局ルーム（[0006](0006-game-room.md)）をブラウザにつなぐ。次のことが、それぞれ前の ADR で後回しになっている。

- [0003](0003-durable-objects-worker.md) と [0005](0005-realtime-worker.md): ブラウザの WebSocket を、画面の Worker で受けて Durable Object へつなぐか、`/ws/*` のような道を realtime の Worker に直接向けるか。
- 0006: 画面の Worker が確かめた `playerId` を、WebSocket の接続にどう結びつけるか。
- 0006: 古い局面からの操作を断る照合を、見る人ごとの版でどう表すか。出来事の通し番号をそのまま見せると、隠れた出来事（人狼の夜の行動など）があったことが番号の進みで分かってしまう。

あわせて、次のことが分かっている。

- 開発中の画面の Worker は Node.js の上の SvelteKit で動く（0005）。WebSocket の upgrade を SvelteKit の経路で受けても、Durable Object の応答（`webSocket` を持つ 101）を Node.js の接続へつなぐ方法がない。画面の Worker で受ける形は、本番では動いても開発では動かない。
- アカウント（ゲストとログイン）の仕組みはまだない。後で入れるときに、ルームの側を作り直さずに済む形にしたい。
- Durable Object は、WebSocket Hibernation（`ctx.acceptWebSocket`）を使うと、接続を保ったままメモリから追い出され、メッセージや Alarm が来たときにコンストラクタから起き直す。0006 のルームは、起動のたびに出来事を再生して状態を作るので、起き直しても同じ状態になる。

## 決定

### 1. ブラウザの WebSocket は、realtime の Worker が `/ws/*` で直接受ける

- 道は `GET /ws/rooms/:roomId?ticket=...`。realtime の Worker の `fetch` が受け、`roomId` を名前にした `GameRoom` の `fetch` へそのまま渡す。それ以外の道は今までどおり 404 を返す。
- 本番では、同じドメインの `/ws/*` を `tetraboard-realtime` に向ける（Workers の route）。route の設定は、最初にデプロイするとき（0005 の「デプロイ」）に書く。
- 開発では、画面の Vite（5173）の `server.proxy` で `/ws` を realtime の Vite（5174）へ回す。ブラウザから見ると、本番と同じく画面と同じ origin になる。
- 画面の Worker は WebSocket を中継しない。
- 知らないルーム（`create` していない名前）への接続では、ストレージに何も書かない。公開の道から任意の名前で叩かれても、Durable Object のストレージが残らないようにするため。
  - そのため、表の移行を当てる時期を変える（[0006](0006-game-room.md) の決定 1 の「起動時に足りない移行を順に当てる」を変える）。表がすでにあれば起動時に足りない移行を当て、まだ無ければ起動時には当てず、`create` のときに初めて当てる。
  - ルームが無いときの接続、`snapshot`、`issueTicket` などは、今までどおり `room_not_found`（接続は 404 または 401）で断り、ストレージに書かない。
  - Cloudflare の文書（[Access Durable Objects Storage の「Remove a Durable Object's storage」](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/#remove-a-durable-objects-storage)）に、次のとおりある。ストレージに書かなかった Durable Object は、止まったあとに何も残らず、消す作業も保存の費用も要らない。
    > A Durable Object fully ceases to exist if, when it shuts down, its storage is empty.
    > If you never write to a Durable Object's storage at all (including setting alarms), then storage remains empty
  - 同じ節によれば、一度書いたストレージは、キーや表を消しても情報が残り、`deleteAll()` を呼ぶまで消えない。そのため、書いてから消すのではなく、はじめから書かない形にする。

### 2. 参加者は、画面の Worker が RPC で発行した「入室券（ticket）」で接続に結びつける

- `GameRoomRpc` に `issueTicket({ playerId: PlayerId | null })` を足す。ルームは、推測できない使い捨ての文字列（32 バイトの乱数）を作り、`playerId` と期限（発行から 60 秒）と一緒にストレージに書いて返す。`playerId` が `null` の券は観戦者として入る。
- 画面の Worker は、本人を確かめてから（今はまだ仕組みがない）`issueTicket` を呼び、券をブラウザに渡す。ブラウザは券を付けて `/ws/rooms/:roomId` につなぐ。
- ルームは、接続のときに券を 1 度だけ使えるものとして消し、期限内なら接続を受け付けて、`playerId` を接続に結びつける（Hibernation の `serializeAttachment`）。券がない、知らない、期限切れ、使用済みのときは 401 で断る。
- 結びつけるのは `playerId` だけで、席は結びつけない。席は毎回 `seats` から引く。そのため、つないだあとに座っても、同じ接続のまま席の参加者になる。
- 券はルームのストレージ（`ctx.storage.kv`、`ticket:` で始まるキー）に置き、発行のときに期限切れの券を消す。表を足さない。

### 3. WebSocket Hibernation を使う

- 接続は `ctx.acceptWebSocket` で受け、メッセージは `webSocketMessage`、切断は `webSocketClose` と `webSocketError` で受ける。
- 接続ごとの値（`playerId`）は attachment に持ち、メモリの `Map` には持たない。配るときは `ctx.getWebSockets()` で接続を数える。

### 4. 変化は、ルームが接続ごとの状態（`RoomSnapshot`）を丸ごと配る

- ルームの状態が変わったら（RPC からでも WebSocket からでも、将来の Alarm からでも）、保存したあとに、つながっているすべての接続へ、その接続の `playerId` から見た `RoomSnapshot` を送る。0002 の決まり 4 のとおり、出来事ではなく見る人ごとの状態を配る。
- 配るのは、保存の処理（`#save`）の最後の 1 か所にする。状態を変える道が増えても、配る処理は増やさない。
- 接続したときにも、まず今の `RoomSnapshot` を送る。

### 5. メッセージの形

ブラウザからルームへ（JSON の文字列）:

| `type`   | 中身                             | 同じ RPC |
| -------- | -------------------------------- | -------- |
| `join`   | `requestId`、`seat?`             | `join`   |
| `start`  | `requestId`                      | `start`  |
| `act`    | `requestId`、`action`、`version` | `act`    |
| `resign` | `requestId`                      | `resign` |

- `playerId` はメッセージに書かせず、接続に結びつけた値を使う。観戦者の接続からの操作は、RPC と同じく `not_seated` などで断る。
- ルームを作る（`create`）と券を出す（`issueTicket`）は RPC だけにする。どちらも画面の Worker（やマッチング）が決めることのため。
- 処理は RPC と同じ関数（`room.ts`）を通す。WebSocket だけの規則を足さない。

ルームからブラウザへ:

| `type`     | 中身                                                                                    |
| ---------- | --------------------------------------------------------------------------------------- |
| `snapshot` | `snapshot`（`RoomSnapshot`）。接続したときと、ルームが変わるたびに送る                  |
| `result`   | `requestId`、`result`（`{ ok: true }` か `{ ok: false, error }`）。送った本人にだけ返す |

- 形が読めないメッセージには、`requestId` が読めなくても `result` で `invalid_message` を返す（`requestId` は `null`）。
- 変化を起こした操作では、`snapshot` を配ったあとに `result` を返す。

メッセージの型は `packages/realtime-api` に置く（0005 の 2 つの Worker の間の契約と同じ場所）。ブラウザの画面もこの型を使う。

### 6. 古い局面からの操作は、見る人ごとの「版」で断る

- `RoomSnapshot` に `version`（文字列）を足す。中身は、その人に見せる `game`（ゲームの `view`）を JSON にしたもののハッシュ（同期で計算できる 64 ビット程度のもの。暗号のハッシュでなくてよい）。始まる前（`game` が `null`）も同じ方法で計算する。
- `act` は `version` を受け取り、ルームはその人の今の `view` から計算した版と比べる。違えば `stale` で断り、`decide` を呼ばない。
- WebSocket の `act` では `version` を必須にする。RPC の `act` では省いてよい（省けば照合しない）。CPU やマッチングのように、サーバーの中から今の状態を読んで操作するものがあるため。
- `resign` は照合しない。投了は局面にかかわらず意図した操作のため。

## 理由

- **realtime の Worker で直接受ける理由:**
  - 開発でも本番と同じ形で動く。画面の Worker で受ける形は、開発中の SvelteKit が Node.js で動くため、Durable Object の WebSocket をつなげない（上の「状況」）。
  - 画面の Worker が接続を中継しないので、1 本の接続に Worker が 2 つ挟まらない。中継すると、画面の Worker の実行時間と、Durable Object への 2 本目の接続が、接続の続く間ずっとかかる。
  - SvelteKit のアダプタが作る入口（0003）に手を入れずに済む。
- **入室券にする理由:**
  - 0006 の「本人の確認は画面の Worker の 1 か所だけ」を保てる。ルームは、画面の Worker が RPC で渡した `playerId` を信じるだけで、ログインやゲストの資格を知らない。後でアカウントを入れても、変わるのは画面の Worker が `issueTicket` を呼ぶ前の確認だけで、ルームの側は作り直さない。
  - 2 つの Worker で秘密の鍵を分け合わずに済む。署名した券（HMAC など）にすると、両方の Worker に同じ鍵と、署名と検証のコードが要る。0005 で、2 つの Worker の間の共有は型だけ（`packages/realtime-api`）にしている。
  - 使い捨てで期限が短いので、URL に載せても、ログなどから漏れたときの害が小さい。
  - 観戦者にも券を要るようにしておくと、非公開のルームや観戦の制限を足すときに、画面の Worker の確認を変えるだけで済む。
- **券をストレージに置く理由:** 発行してから接続するまでの間に、ルームがメモリから追い出されることがある（Hibernation を使うと特に）。`kv` に置けば、表の移行も要らない。
- **Hibernation を使う理由:** 対局ルームは、考えている間など、メッセージの来ない時間が長い。Hibernation を使えば、その間の実行時間の課金が止まる。0006 で、起き直すたびに出来事を再生しても重くならない形にしてある。
- **接続に席ではなく `playerId` を結びつける理由:** 席は、座る、将来の退室や CPU の席への交代で変わる。接続のほうに席を持つと、席が変わるたびに接続の値を書き直すことになる。
- **状態を丸ごと配る理由:** 0002 のとおり。差分は、重くなったら足す。
- **版を `view` のハッシュにする理由:**
  - その人に見えるものだけから作るので、隠れた出来事があったことが版から分からない。出来事の通し番号を使うと分かってしまう。
  - 保存が要らない。`view` は状態から作る純粋な関数なので、起き直したあとも同じ版になる。見る人ごとの通し番号にすると、見る人ごと、席ごとに数えて保存するか、起動のたびに出来事ごとの `view` を作り直すことになる。
  - ゲームの契約（0002）を変えずに済む。出来事ごとに「誰に見えるか」をゲームに答えさせる形は、契約に関数を足すことになる。
  - 版が同じなら、その人が見ていたものと今が同じなので、その操作を受け付けてよい。見え方が一度変わって元に戻った場合も、同じ情報で決めた操作なので、受け付けて困らない。ハッシュがたまたま一致しても、`decide` が規則を確かめるので、規則に反する操作は通らない。
- **ハッシュを同期で計算する理由:** `crypto.subtle` のように `await` を挟むと、照合と保存の間にほかのメッセージの処理が割り込める。
- **版を `game` だけから作る理由:** `RoomSnapshot` の、ゲームの外の値（席、在室、将来のチャットなど）が変わっただけで、操作が断られないようにするため。

## 却下した案

- **画面の Worker で受けて、Durable Object へ中継する。** 開発で動かない。中継の分の実行時間がかかる。
- **画面の Worker が `playerId` を署名した券を出し、realtime の Worker が検証する。** 2 つの Worker に同じ鍵とコードが要る。ルームが券を覚えなくてよい利点はあるが、券を書くのは接続のたびに 1 回だけで、重くない。
- **券を使わず、`playerId` をそのまま URL に付ける。** `playerId` は資格ではなく、ほかの人に見せる値（0006）なので、誰でもなりすませる。
- **観戦者は券なしでつなげるようにする。** 観戦を制限するときに、ルームに別の確認を足すことになる。
- **WebSocket では操作の結果として `RoomSnapshot` を返す（RPC と同じ形）。** 同じ人の別のタブにも配るので、配る `snapshot` と重なる。結果は `result` の可否だけにする。
- **出来事の通し番号を版にする。** 上のとおり、隠れた出来事があったことが分かる。
- **Hibernation を使わない。** 待つ間も実行時間がかかる。使わない形にしても、ルームのコードはほぼ同じで、得るものがない。

## まだ決めていないこと

- **画面の Worker が券を出す道:** ゲストとログインの仕組みを作るタスクで、画面の Worker の API として作る。今は RPC だけがある。
- **切断の猶予と、在室の表示:** 0002 で対局ルームが持つことにした切断の猶予（猶予が切れたら `forfeit`）は、`webSocketClose` を受けるようになったので足せる。切断のタスクで決める。
- **生きているかの確かめ（ping と pong）:** `setWebSocketAutoResponse` を使うかは、画面を作るときに、つなぎ直しの方法とあわせて決める。
- **同じ人が多くの接続を開くことの制限:** 公開する前に決める。
- **差分で送ること:** `RoomSnapshot` が重くなったら決める。
- **開発用の `ping`（0005、0006）:** 画面の Worker が券を出す道ができたら消す。
