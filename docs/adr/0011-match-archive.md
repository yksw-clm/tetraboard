# 0011 終わった対局を D1 に保存し、ルームを片付ける

- 状態: 採用
- 一部を [0187](0187-count-ranking.md) で変更: 終局の保存に集計の文と `matches.tallied` を追加
- 一部を [0188](0188-tactics-dex.md) で変更: `match_players` に席ごとの戦法を持つ `tactics` 列を足す
- 一部を [0089](0089-monitoring.md) で変更: D1 に長く書けないときの知らせ
- 一部を [0014](0014-room-cpu-seats.md) で変更: D1 の `match_players` に `cpu_level` を足し、CPU の席を `kind = 'cpu'` で保存する。Alarm で CPU の手も打つ
- 一部を [0016](0016-staging-deploy.md) で変更: 決定 1 の `DB` の D1 の名前（`staging` は `tetraboard-staging`、`production` は `tetraboard-prod`。開発とテストは `tetraboard` のまま）
- 一部を [0028](0028-legacy-data-migration.md) で変更: 旧版から移す対局に、人間 1 人のレート戦を加える。`matches` に出どころの列 `origin`（`'room'` か `'legacy'`）を足し、移した対局は `room_id IS NULL` ではなく `origin` で見分ける
- 一部を [0030](0030-lobby.md) で変更: `match_players` に終局の時刻 `ended_at` を足し、席の行にも書く
- 一部を [0039](0039-room-leave.md) で変更: 決定 5 の片付けに、つながっている人間が 0 人になったルームをすぐ消す道を足す（退室と保存の直後に確かめる）
- 一部を [0047](0047-match-replay.md) で変更: `matches` に公開用の短い ID `public_id`（一意）を足す。`matches` の INSERT は、衝突先を `id` に絞った `ON CONFLICT (id) DO NOTHING` にする
- 一部を [0085](0085-ready-start-and-rematch.md) で変更: 1 つのルームで対局を重ねる。保存が済んだら、ルームの `match` の行を消して待機に戻す
- 一部を [0111](0111-d1-location-apac.md) で変更: 決定 1 の `DB` のステージングの D1 の名前を `tetraboard-staging-apac` にする
- 一部を [0133](0133-detailed-stats.md) で変更: `match_players` に手番の順 `turn_order` を足し、終局の保存で書く
- 一部を [0144](0144-fewer-room-writes.md) で変更: ルームの `updated_at` を、対局中の手では書かず、終局の手で書く
- 一部を [0176](0176-stats-scope-and-knockouts.md) で変更: `match_players` に `knockouts` を足し、終局の保存で書く
- 日付: 2026-12-16

## 状況

対局は、ルームの Durable Object（[0006](0006-game-room.md)）の中にしかない。戦績、公開棋譜、リプレイ、レート、旧版の棋譜の移行は、どれも D1 の対局の記録の上に乗る。次のことが、前の ADR で後回しになっている。

- 0006: 終わったルームのデータを消す時期。
- [0010](0010-room-http-api.md): 始まらないまま放置されたルームの片付け。0010 の「まだ決めていないこと」では、片付けでもルームを作った印（`room` の行に当たるもの）を残し、同じ ID への `create` が `room_exists` を返し続ける形にするとしていた（0010 の決定 1 の「使い回さない」は、これだけで保たれている）。
- [0009](0009-guest-account-session.md): realtime の Worker が D1 を使うか。期限切れのセッションを消す定期処理も、これを決めるときにあわせて作るとしていた。

旧版（旧リポジトリ `yksw-clm/tetraboard-2026` の `docs/inventory/play.md`、`data.md`、`realtime.md`、`findings.md`）について、次のことが分かっている。

- 終局と同時に「保存待ち」をルームの Durable Object に書き、D1 への保存に失敗したら 5 秒後に再送していた。同じ対局を再送しても重複や上書きを起こさない。保存待ちは部屋を閉じても残した。
- 保存していたのは、開始と終了の時刻、部屋番号、ゲームと設定、開始時の参加者（人間か CPU か、内部 ID）、結果、棋譜。棋譜のイベントは、別の表に分けて保存していた（`match_event_chunks`）。
- 部屋は、最後の活動（入退室、設定、着手、チャットなど）から 24 時間で閉じ、Durable Object の状態を消していた。閲覧と再接続は活動に数えない。
- 期限で消さないデータが増え続けた（`findings.md` の「増え続けるデータと掃除」）。

Cloudflare について、次のことを確かめた。

- Alarm は少なくとも 1 回は動き、`alarm()` が例外を投げると 2 秒から倍々で最大 6 回まで再試行する。再試行は 6 回で終わるので、文書は `alarm()` の中で例外を捕まえて自分で次の Alarm を合わせることを勧めている（[Alarms](https://developers.cloudflare.com/durable-objects/api/alarms/)）。
  > Alarms have guaranteed at-least-once execution and are retried automatically when the `alarm()` handler throws.
- Alarm は 1 つの Durable Object に 1 つだけで、`setAlarm()` は前の Alarm を置き換える（同じページ）。
  > Each Durable Object is able to schedule a single alarm at a time by calling `setAlarm()`.
- Durable Object の中で、`getByName()` で呼ばれたときの名前（ルームの ID）を `ctx.id.name` で読める（[Durable Object ID の name](https://developers.cloudflare.com/durable-objects/api/id/#name)）。ただし、別の Worker からの binding で入るかは書かれていない。Alarm で起きたときの `ctx.id.name` は、その Alarm を合わせたときの値になる（同じページ）。試したところ、開発で 2 つの Worker を別のプロセスで動かす（0005）と、画面の Worker から dev registry を通して呼んだルームでは取れなかった。
  > The `name` property is also available on `ctx.id` inside the Durable Object when the caller uses `idFromName()` or `getByName()`.
- ストレージを消し切るには `deleteAll()` しかなく、キーや表を消しても情報が残る。ストレージが空になれば、Durable Object は止まったあとに何も残らない（[Remove a Durable Object's storage](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/#remove-a-durable-objects-storage)）。
  > A Durable Object fully ceases to exist if, when it shuts down, its storage is empty.
- 互換の日付が `2026-02-24` 以後なら、`deleteAll()` は Alarm も消す（[SQLite-backed Durable Object Storage の deleteAll](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#deleteall)）。realtime の Worker の互換の日付は `2026-12-01`。
  > For Workers with a compatibility date of `2026-02-24` or later, `deleteAll()` also deletes any active alarm.
- D1 の上限は、1 行（文字列、BLOB を含む）が 2 MB、SQL の文が 100 KB、1 つの文の bound parameter が 100 個（[D1 Limits](https://developers.cloudflare.com/d1/platform/limits/)）。
- D1 の `batch()` は 1 つのトランザクションで書く（0009 に引いたとおり）。

## 決定

### 1. realtime の Worker も D1 を使う。対局はルームの Durable Object が D1 に直接書く

- realtime の Worker の `cloudflare.config.ts` に、画面の Worker と同じ D1（`name: "tetraboard"`、binding は `DB`）を足す。開発では、画面の Worker と同じローカルの D1（同じ固定の UUID、同じ保存場所の `apps/web/.cloudflare/state`）を使う。
- migration は、0009 の決定 8 のとおり `apps/web/migrations/` の 1 か所に置く。realtime の Worker のテストも、ここから当てる。
- 対局を D1 に書くのは、ルームの Durable Object だけにする。画面の Worker は、対局の記録を読むだけにする（読む API は範囲の外）。

### 2. D1 の表

migration `0002_matches.sql` で、次の 3 つの表を足す。どれも `STRICT`。時刻はミリ秒の整数。

| 表              | 列                                                                                                                                                                                                                                                          |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `matches`       | `id` TEXT 主キー、`room_id` TEXT（NULL 可）、`game_id` TEXT、`rules_version` INTEGER、`settings` TEXT（JSON）、`seat_count` INTEGER、`started_at` INTEGER、`ended_at` INTEGER、`outcome_detail` TEXT（JSON）                                                |
| `match_players` | `match_id` TEXT（`matches.id`、削除で連鎖）、`seat` INTEGER、`kind` TEXT（`'human'` か `'cpu'`）、`account_id` TEXT（NULL 可）、`rank` INTEGER、`team` INTEGER（NULL 可）。主キーは `(match_id, seat)`。`kind = 'human'` と `account_id IS NOT NULL` が同じ |
| `match_events`  | `match_id` TEXT 主キー（`matches.id`、削除で連鎖）、`events` TEXT（出来事の JSON の配列）                                                                                                                                                                   |

- **対局の ID** は、対局を始めたときにルームが `crypto.randomUUID()` で作る。旧版の対局の ID（UUID）も、そのまま `matches.id` に入る（0009 の決定 1 と同じく、形に頼らない）。
- **`room_id`** は、ルームの ID。旧版から移す対局は、部屋番号を使い回していて目印にならないので NULL にする。
  - ルームは自分の ID を `ctx.id.name` に頼らず、作るときに受け取って保存する（決定 3）。上の「状況」のとおり、`ctx.id.name` は別の Worker からの呼び出しで入るかが文書にない。取れないと、すべての対局の `room_id` が黙って NULL になり、ルームを消したあとは埋め直せない。
- **結果** は、席ごとの順位とチーム（0002 の `Outcome` の `placements`）を `match_players` の `rank`、`team` に、ゲームごとの終わり方（`detail`）を `matches.outcome_detail` に置く。順位を JSON の中だけに置くと、戦績やランキングを SQL で数えられない。同じ値を 2 か所には置かない。
- **棋譜** は、0002 の `GameRecord`（ゲーム、規則の版、設定、席の数、出来事の列）が `matches` と `match_events` からそのまま組み立てられる形にする。出来事の列は 1 つの JSON の配列にする。
- **参加者** は、対局を始めたときの席ごとの参加者（0006 の `match_players`）。
  - 人間は `kind = 'human'` で、`account_id` にアカウントの内部 ID（0010 の `playerId`）を入れる。
  - CPU（BOT）は `kind = 'cpu'` で、`account_id` は NULL。CPU の席はまだないが、旧版の棋譜を移すとき（「人間が 2 人以上の対局だけを移し、BOT は人間に数えない」）と CPU の席を足すときに、この列で人間を数える。CPU の強さなどの列は、CPU の席のタスクで足す。
  - `account_id` は `accounts.id` への外部キーにしない。0009 の決定 1 のとおり、記録の中の内部 ID は退会や統合のあとも書き換えず、読み出すときに引き直す。外部キーにすると、アカウントの行を消すときに記録も消える（連鎖）か、消せなくなる。旧版から移す記録には、旧版で消えたアカウントの ID も入りうる。
- 名前やアイコンは記録に入れない。読み出すときに内部 ID から引く（0009 の決定 1）。
- 読むための索引（本人の履歴、最近の対局、ゲームごとの一覧）は、読み方が決まる戦績や公開棋譜のタスクで足す。
- 対局の種別（レート戦、大会など）の列は、それぞれのタスクで足す。

### 3. 終局したら、ルームの中に「保存待ち」を書き、Alarm で D1 に書く

ルームの Durable Object のストレージの表の版を 2 にし、次を足す。

| 表      | 足すもの                                                                                                                                                                   |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `room`  | `room_id` TEXT（ルームの ID。`create` で受け取る。版 1 のルームは NULL）、`updated_at` INTEGER（最後にルームの状態が変わった時刻。作成、着席、開始、出来事のたびに書く）   |
| `match` | 新しい表。`id` TEXT 主キー（対局の ID）、`started_at`、`ended_at`（NULL 可）、`archived_at`（NULL 可。D1 に書けた時刻）、`archive_retry_at`（NULL 可）、`archive_attempts` |

- `create` の入力（`CreateRoomInput`、0006 の決定 4）に `roomId`（必須）を足す。画面の Worker は、自分で決めて `getByName(roomId)` に渡した ID（0010 の決定 1）を、そのまま `roomId` に入れる。ルームはこれを `room.room_id` に保存し、D1 の `matches.room_id` にはこの列を書く。`ctx.id.name` が取れて `roomId` と違うときは、呼び出し側の誤りとして例外を投げる（0006 の決定 5）。
- `start` のときに、`match_players` と同じトランザクションで `match` の行を書く。
- 出来事を足して終局した（`outcome` が NULL でなくなった）ときに、出来事と同じトランザクションで `ended_at` と `archive_retry_at`（今の時刻）を書く。これが保存待ちになる。終局したのに保存待ちがない、という状態は起きない。
- D1 に書くのは `alarm()` だけにする。終局したら Alarm を今の時刻に合わせ、最初の書き込みも再試行も同じ道を通す。
- D1 には、1 つの `batch()` で `matches`、`match_players`、`match_events` を書く。どの文も `ON CONFLICT DO NOTHING` にする。Alarm は少なくとも 1 回は動くので、同じ対局を 2 回書いても 1 回分しか残らない。`INSERT OR IGNORE` は `NOT NULL` や `CHECK` の違反も黙って捨てるので使わない。
- 書けたら `archived_at` を書く。失敗したら（例外を捕まえて）`archive_attempts` を 1 増やし、`archive_retry_at` を「今 + 10 秒 × 2^(回数 − 1)、最長 1 時間」にしてエラーを記録する。成功するまで続ける。`alarm()` からは例外を投げない（Cloudflare の再試行は 6 回で終わり、自分の再試行の時刻とずれるため）。
- 再試行の時刻をストレージに持つので、Durable Object が追い出されて起き直しても、同じ時刻に Alarm を合わせ直せる。

### 4. ルームの Alarm は、ゲームの期限、保存の再試行、片付けのうち最も早い時刻に合わせる

- Alarm は 1 つしかない（「状況」）。保存したあと、起動時、`alarm()` の最後に、次の 3 つのうち最も早い時刻に合わせる。どれもなければ消す。
  - ゲームの期限（今までどおり、対局中だけ）
  - 保存の再試行の時刻（`ended_at` があり `archived_at` がないとき）
  - 片付けの時刻（決定 5）
- `alarm()` は、起きた理由を持たず、3 つの時刻を見て、過ぎているものを順に（期限 → 保存 → 片付け）処理する。

### 5. 待っているルームと終わったルームは、最後に状態が変わってから 24 時間で、ストレージを丸ごと消す

- 片付けるのは、次のどちらかのルーム。
  - 始まっていない（待っている）ルームで、`updated_at` から 24 時間たったもの。
  - 終局して D1 に書けたルームで、`updated_at`（終局の時刻）から 24 時間たったもの。D1 に書けるまでは片付けない。
- 対局中のルームは片付けない。今のゲーム（リバーシ）はいつも持ち時間があり、放っておいても時間切れで終わる（「まだ決めていないこと」）。
- 活動に数えるのは、ルームの状態が変わったとき（`updated_at` を書くとき）だけ。入室券の発行、接続、`snapshot` は数えない（旧版と同じく、閲覧と再接続は活動に数えない）。
- 片付けは `alarm()` の中で、次の順に行う。
  1. つながっている WebSocket を、コード 1000、理由 `room_closed` で閉じる。
  2. メモリのルームを「ない」（`null`）にする。
  3. `ctx.storage.deleteAll()` でストレージを丸ごと消す。互換の日付により Alarm も消える（「状況」）が、念のため `deleteAlarm()` も呼び、`alarm()` の最後で Alarm を合わせ直さない。
- 0010 の「まだ決めていないこと」の「片付けでは作った印を残す」は、この決定で変える。作った印は残さない。
- 片付けたルームは、作っていないルームと同じになる。RPC は今までどおり `room_not_found`、WebSocket の接続は 401 か 404、画面の Worker の API は `404`（0010 の決定 3）を返す。新しい拒否の理由や状態の番号は作らない。
- 片付けたあとに同じ ID への `create` が来れば、新しいルームとして作れる。そのため、D1 の `matches.room_id` は一意にしない。同じ `room_id` の対局が、別々のルームのものでありうる。対局を指す目印は `matches.id` だけにする。

### 6. テスト

- realtime の Worker のテストに D1 を足し、`apps/web/migrations` を当てる。
- 受け入れ条件のテスト:
  - リバーシを終局まで進める（投了と、着手で終わる局）と、Alarm のあと、D1 に `matches`、`match_players`、`match_events` が入り、`match_events` を `replay` すると、ルームの最後の状態と同じ結果になる。
  - 待っているルームと、保存の済んだ終わったルームが、`updated_at` から 24 時間で片付き、ストレージが空になり（表も入室券も残らない）、Alarm も残らない。
- ほかに確かめること: D1 に書けないときは保存待ちが残り、再試行の時刻に Alarm が合い、直ったら書ける。同じ対局を 2 回書いても行が増えない。保存が済むまでは片付けない。対局中のルームは片付けない。24 時間たっていなければ片付けない。片付けたルームの RPC は `room_not_found` で、接続していた WebSocket は閉じる。片付けたあとの同じ ID への `create` は成功し、前の対局の D1 の行はそのまま残る。Durable Object を追い出しても保存待ちと Alarm が戻る。
- 時刻を進めるテストは、ストレージの `updated_at` や `archive_retry_at` を書き換えてから Alarm を動かす（`runInDurableObject`、`runDurableObjectAlarm`）。

## 理由

- **ルームが D1 に直接書く理由:**
  - 終局を知っているのはルームだけで、保存待ちもルームのストレージにある。書く側が 1 か所なら、保存待ちと書き込みを同じ Durable Object の中で順に扱える。
  - 画面の Worker に書かせると、realtime の Worker から画面の Worker を呼ぶ道が要る。画面の Worker は SvelteKit のアダプタが入口を作り、RPC の入口を書き出せない（0003）。HTTP の内部 API にすると、その API の守りが要る。
  - Queues に送る形は、送ることにも失敗があり、結局ルームに保存待ちが要る。製品が 1 つ増えるわりに、得るものがない。
- **保存待ちを出来事と同じトランザクションで書く理由:** 終局の出来事を書いたあと、保存待ちを書く前に止まると、その対局は D1 に入らないまま誰も気づかない。同じトランザクションなら、終局したルームにはいつも保存待ちがある。
- **書き込みを Alarm だけにする理由:** 最初の書き込みと再試行が同じ道になり、Durable Object が追い出されても Alarm で起き直して続けられる。RPC の応答の中で書くと、D1 を待つ間、操作の応答が遅れる。
- **出来事の列を 1 つの JSON にする理由:** 0002 の棋譜の形（出来事の列）そのままで、再生は JSON を読んで `apply` を順に呼ぶだけになる。1 行 2 MB に対し、リバーシは 1 局数 KB、将棋でも数百の出来事で 100 KB 程度の見込みである。出来事ごとの行にすると、1 局で数百の文になり、bound parameter の上限（100）のため複数の行をまとめても分割が要る。2 MB に近づくゲームを足すときは、分けて書く表を migration で足す。
- **出来事を `matches` と別の表にする理由:** 一覧や戦績のように、出来事の列を読まない問い合わせが多い。別の表にしておけば、一覧の行が小さく、旧版から移すときも同じ 2 つの表に分けて入れるだけになる。
- **24 時間にする理由:** 旧版と同じ。終わったルームを終局のあと 24 時間残すのは、リプレイの画面ができるまで、ルームの画面で結果を見られるようにするため。結果は D1 にあるので、リプレイの画面ができたら短くできる。
- **待っているルームも片付ける（0010 の後回しを、このタスクで扱う）理由:** 片付けのしかた（ストレージを丸ごと消す）と Alarm の合わせ方は、終わったルームと同じ道でできる。別のタスクに回すと、Alarm の合わせ方を 2 回作り直すことになる。
- **作った印を残さず、丸ごと消す理由（0010 の前提を変える理由）:**
  - 印を残すと、片付けたルームの Durable Object とストレージ（空の SQLite で約 12 KB）が、作ったルームの数だけ消えずに残り続ける。旧版で問題になった「増え続けるデータ」を、形を変えて持ち込むことになる。
  - 丸ごと消すと、片付けた ID への `create` がまた成功するので、ルームの ID の使い回しが理論上ありうる。ただ、ID は 50 ビットの乱数（0010 の決定 1）で、新しく作るルームが過去のどれかの ID と重なる確率は、それまでに作ったルームの数を n として 1 回あたり n / 2^50 である。仮に累計で 100 万個のルームを作っても、1 回あたり約 10 億分の 1、100 万回の作成を通して 1 回でも重なる確率が約 0.04%（n² / 2^51）である。
  - さらに、重なった ID の古い招待 URL を、その新しいルームが生きている間（最長でも最後の活動から 24 時間）に誰かが開かなければ、取り違えは起きない。何日も前に使った URL から間違えて入ることも、まずない。
  - 取り違えが起きても、入れるのは公開のルーム（0010 の決定 1 のとおり、今はすべて公開）に観戦か参加するだけで、ほかの人の記録や資格には触れない。記録は `matches.id` で指すので、D1 の対局の記録は混ざらない。
  - この小さな可能性を受け入れて、消えないデータを持たないほうを選ぶ（オーナーが 2026-12-16 に決めた）。

## 却下した案

- **画面の Worker が D1 に書く（ルームが画面の Worker を呼ぶ）。** 上のとおり、画面の Worker に RPC の入口がなく、内部 API の守りが要る。
- **Queues で D1 に書く。** 上のとおり、送る前の保存待ちが結局要る。
- **RPC の応答の前に D1 に書き、失敗したときだけ Alarm で再試行する。** 応答が D1 を待つ。道が 2 つになる。
- **Cloudflare の Alarm の再試行（例外を投げる）に任せる。** 6 回で終わり、D1 が長く止まると保存待ちが置き去りになる。
- **出来事を 1 行ずつ D1 に書く（旧版の分割に近い形）。** 上のとおり、文の数が増え、上限に合わせた分割が要る。今のゲームでは 1 つの JSON で足りる。
- **順位を `outcome` の JSON の中だけに置く。** 戦績やランキングを SQL で数えられない。
- **`match_players.account_id` を `accounts.id` の外部キーにする。** 退会や統合で、記録が消えるかアカウントを消せなくなる。
- **片付けでも作った印（`room` の行）を残す（0010 の前提）。** ID を使い回さない保証は保てるが、片付けたルームの Durable Object とストレージが作った数だけ残り続ける。上のとおり、使い回しで困る確率は小さい。
- **片付けたルームに、新しい拒否の理由（`room_closed`、HTTP の `410`）を作る。** 印を残さないので、片付けたルームと作っていないルームを区別できない。区別のために何かを残すと、上と同じく残り続ける。
- **終局したらすぐ片付ける。** リプレイの画面がまだなく、ルームの画面で結果を見られなくなる。
- **D1 に書けていなくても 24 時間で片付ける。** 保存待ちが消え、対局を失う。
- **対局中のルームも、最後の活動から 24 時間で片付ける（旧版の形）。** 片付けるときに、その対局を打ち切るか、結果をどう決めるかを決める必要がある。今のゲームは持ち時間で必ず終わるので、要らない。

## まだ決めていないこと

- **持ち時間のないゲームで、対局中のまま放置されたルーム:** 持ち時間のないゲームを足すか、切断の猶予（0007）を作るときに、打ち切りの規則とあわせて決める。
- **再戦:** 1 つのルームで続けて対局するなら、`match` の表に行を足す形にできる。再戦のタスクで決める。
- **退会と統合:** 記録の内部 ID は書き換えない。読み出すときの引き直しは、それぞれのタスクで作る。
- **期限切れのセッションを消す定期処理（0009）:** このタスクでは作らず、別のタスクで扱う。realtime の Worker に D1 を足したので、そのタスクでは Cron と文を足すだけで済む。
- **使われなくなったゲストのアカウント（0009）:** 対局の記録がなく、セッションも切れたアカウントを消すかは、退会のタスクで決める。
- **本番での D1 の binding:** 最初のデプロイの手順（0005 の「デプロイ」）に、realtime の Worker の D1 を書く。
- **D1 に長く書けないときの知らせ:** 今はエラーを記録するだけ。監視を作るときに決める。
