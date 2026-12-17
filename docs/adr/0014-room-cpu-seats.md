# 0014 ルームの CPU の席

- 状態: 提案
- 日付: 2026-12-17

## 状況

公開ルームの空いた席に CPU を座らせ、人間 1 人と CPU 3 人でも四人将棋を指せるようにする。CPU はゲームのパッケージにあり（[0013](0013-four-shogi-cpu.md)）、ゲームの型（[0002](0002-game-contract.md)）の `cpu.levels` と `cpu.choose` で呼べる。ルームは、ゲームの名前で処理を分けずに CPU を動かしたい。

次のことが決まっていない。

- 席と参加者の表し方（[0006](0006-game-room.md) の `seats`、`match_players`）に CPU をどう入れるか。誰が CPU を座らせ、外せるか。
- CPU の手をいつ打つか。Alarm は 1 つで、時計の期限、D1 への保存の再試行、片付け（[0011](0011-match-archive.md)）と共有している。
- 0013 の「まだ決めていないこと」: 最低の待ち時間、CPU と引分の提案、`no_humans`（[0012](0012-four-shogi-port.md) の決定 6）、ルームの Durable Object が isolate をほかのルームと共有するか。

旧版（旧リポジトリ `yksw-clm/tetraboard-2026` の `docs/inventory/play.md`、`games.md`、`cpu-ai-tools.md`）では、次のとおりだった。

- ホストが待機中に CPU を足し、外し、レベルを変えた（1 ルームに最大 3 体）。CPU は常に準備完了で、参加資格を持たない。対局の開始後に人間を CPU へ置き換えない。
- CPU は手番の開始から最低 2,000 ms 待ってから手を確定した（ブラウザの練習は 1,000 ms）。考える時間も持ち時間に含めた。候補を保存し、次の Alarm で局・版・手番・期限を確かめてから当てはめ、期限を過ぎていれば時間切れを先にした。
- 四人将棋のシングルスでは、生存する人間が 0 人になると `no_humans` で終局し、残った CPU を全員 1 位にした。人間の席がなくなったルームは閉じた。

Cloudflare の公式文書（Durable Objects の What are Durable Objects? と Architecture guidance、どちらも 2026-11-21 更新）では、次のとおりである。

> Multiple instances of the same Durable Object class can share an isolate. Only one thread can execute JavaScript in that isolate at a time, so synchronous work in one object can delay others sharing it.

> Different object IDs do not guarantee separate isolates.

> Staying within the per-request CPU limit does not prevent this contention.

同じページは、たいていのアカウントでは 1 つの isolate に Durable Object は 1 つだけ（"a Durable Object is typically the only Durable Object in its isolate"）とも書いている。対策としては、同期の処理を短くすること、多くの Durable Object を同時に動かして負荷を試すことを挙げ、CPU の重い処理を別の Worker へ移す方法は挙げていない。

## 決定

### 1. 席に座るものを「人間」か「CPU」で表す

- `seats` と `match_players` の 1 行を、人間（`playerId`）か CPU（レベル）にする。CPU には `playerId` を作らない。RPC と WebSocket で返す席も同じ形にする。

  ```ts
  type SeatOccupant =
    | { readonly kind: "human"; readonly playerId: PlayerId }
    | { readonly kind: "cpu"; readonly level: unknown }; // ゲームの cpuLevel。JSON に通しても変わらない値
  ```

- `RoomSnapshot.seats` を `(SeatOccupant | null)[]` に、`RoomRecord.players` を `SeatOccupant[]` に変える。ルームのストレージの表は版 3 にし、`seats` と `match_players` に `kind` と `cpu_level`（JSON）を足す。`player_id` は CPU の行では NULL にする。
- D1 の `match_players`（0011）に `cpu_level` TEXT（JSON、NULL 可）を足す（migration `0003`）。`kind = 'cpu'` の行は `account_id` が NULL で `cpu_level` が NULL でない。
- CPU は席の数に数え、`start` の「全部の席が埋まっている」を満たす。人間が 1 人もいないルームは始められない（`no_humans_seated`）。

### 2. CPU を座らせ、外すのは、待機中のホストだけにする

- RPC と WebSocket に `addCpu({ playerId, seat?, level })` と `removeCpu({ playerId, seat })` を足す。どちらもホストだけ（`not_host`）、対局の前だけ（`already_started`）。
- `addCpu` は、指定の席か番号が最小の空き席に座らせる。`level` は、そのゲームの `cpu.levels` のどれかと JSON で同じ値でなければ断る（`invalid_cpu_level`）。`cpu` を持たないゲームでは `cpu_unavailable`。
- レベルを変えるときは、外してから座らせ直す。人間が座っている席を CPU に替えることはしない（その人が席を立ってから）。
- 対局の開始後は CPU の席を変えない。人間の席を途中で CPU に替えることもしない（退室と切断のタスクで、必要なら決める）。

### 3. CPU の手番は Alarm で打つ。最低の待ち時間はルームが持つ

- 対局中に CPU の席が `pendingSeats` に入ったら、その時刻から最低の待ち時間（決定 3 の値）のあとを「CPU が打つ時刻」とする。Alarm は、時計の期限、CPU が打つ時刻、保存の再試行、片付けのうち最も早い時刻に合わせる（1 つの Alarm のまま）。
- Alarm では、次の順に処理する。
  1. 過ぎた時計の期限（`onDeadline`）。期限を過ぎていれば時間切れが先になる（旧版と同じ）。
  2. 打つ時刻を過ぎた CPU の席のうち 1 席について、その席の `view` を作って `cpu.choose(view, seat, level, random)` を呼び、返った操作を人間の `act` と同じ道（`parseAction` → `decide` → 出来事の保存 → 配信）で足す。
  3. 保存の再試行と片付け（0011 のまま）。
  4. 次の Alarm を合わせる。まだ打つ CPU の席が残っていれば、すぐの時刻に合わせる。
- 1 回の Alarm で打つのは 1 席の 1 手だけにする。CPU の席が続けて手番になる四人将棋でも、人狼のように何席も同時に待たれるゲームでも、Alarm の間にほかのメッセージ（チャット、投了、観戦者の入室）を処理できる。
- 「CPU が打つ時刻」は、メモリにだけ持つ。CPU の席が待たれ続けている間は時刻を動かさず、待たれなくなったら消す。ルームが追い出されて起き直したときは、待たれている CPU の席を「すぐ打つ」として扱う（起き直すのは Alarm が鳴ったときか、人の操作が来たときで、どちらも待ち時間は過ぎている見込みが高い）。
- `choose` が `null` を返したか、`decide` が断ったときは、エラーを記録し、その局面ではその席を呼び直さない（状態が変わったら呼び直す）。時計があるゲームでは、時間切れで抜ける。
- 考える時間は持ち時間に含める（旧版と同じ）。待ち時間 1 秒と考える時間（重い局面で 0.6 秒ほど、0013 の決定 8）の合計は、四人将棋の秒読みの中に収まる。
- 待ち時間の値は、realtime の Worker の設定（環境変数）で変えられるようにし、テストでは 0 にする。

### 4. CPU はルームの Durable Object の中で考える

- `cpu.choose` は同期で動く（0013）。ルームの Durable Object の中で、Alarm の中から呼ぶ。
- 公式文書のとおり、同じ isolate にほかのルームがいれば、そのルームも最大 0.6 秒ほど待たされうる。ただ、たいていのアカウントでは 1 つの isolate に Durable Object は 1 つだけで、今の利用の規模では起きにくい。
- CPU を呼ぶ所を 1 つの関数（`Promise` を返す）にまとめ、呼んだあとに局面の版（0007 の `version`）を照らし合わせてから当てはめる。別の Worker で考える形に移すときは、この関数の中身だけを替えればよいようにする。
- 移す判断は、公開のあとに負荷を試して（多くのルームで CPU を同時に動かし、ほかのルームの応答の遅れを測る）決める。

### 5. 人間が全員抜けたら、ゲームが終局を決める（`no_humans`）

- ゲームの型に、省いてよい入口を足す。

  ```ts
  /**
   * 人間が座る席の一覧を受け取り、人間がもう誰も操作しない（全員が抜けた）なら、
   * 対局を終える出来事を返す。終えないなら空。
   */
  readonly endWithoutHumans?: (state, humanSeats: readonly Seat[], ctx: DecideContext) => readonly T["event"][];
  ```

- ルームは、CPU の席がある対局で出来事を保存したあと、終局していなければこれを呼び、返った出来事を同じ道で足す。誰が人間かは `match_players` から決める。
- 四人将棋は、人間の席の陣営がすべて脱落していれば、`noHumans` の出来事を返す。終局の理由は `no_humans`、残った陣営（CPU）は同率 1 位にする（旧版と同じ）。ダブルスは、人間が脱落した時点でチームの負けで終局するので、この入口では何も起きない。出来事の種類と終局の理由を足すだけで、過去の棋譜の再生は変わらないので、規則の版は上げない。
- リバーシ（2 人）は、人間が抜けると対局が終わるので、入口を持たない。

### 6. CPU と引分の提案

（オーナーの判断待ち。下の「決めてほしいこと」の 2。案 A で書く）

- 案 A: CPU は引分を提案せず、人間の提案にも応じない（0013 の決定 6 のまま）。四人将棋の合意の引分は「生存者全員の提案」なので、CPU が生き残っている間は合意の引分にならない。引分は千日手だけになる。

### 7. 受け入れのテスト

- realtime の Worker のテスト（`@cloudflare/vitest-plugin`）で、人間 1 人と CPU（Lv1）3 人の四人将棋のシングルスを、終局まで進める。待ち時間は 0 にし、Alarm は `runDurableObjectAlarm` で鳴らす。人間の手は、テストの中で Lv1 の `choose` で選んで WebSocket（または RPC）の `act` で送る。決めた手数を過ぎたら人間が投了し、`no_humans` で終局させる。終局したら、D1 に `kind = 'cpu'` の行と `cpu_level` が入ることを確かめる。
- ほかに、`addCpu`、`removeCpu` の断り方、待ち時間より前には打たないこと、時計の期限が CPU の手より先に処理されること、CPU が `null` を返したときに Alarm が回り続けないことを確かめる。

## 理由

- **CPU に `playerId` を作らない理由:** `playerId` はアカウントの内部 ID（0010）で、D1 の `account_id` に入る。CPU に作り物の ID を与えると、戦績やランキングで人間と混ざる。席の種類を型で分ければ、人間を数える処理（`no_humans`、戦績の対人戦・CPU 戦の分け方）が ID の形に頼らない。
- **ホストだけ、待機中だけにする理由:** 旧版と同じ。始めたあとに席が変わると、`match_players`（変えない記録）との食い違いを扱うことになる。
- **Alarm で打つ理由:** ルームの時間の仕組みは Alarm だけで、時計の期限と同じ道で順番を決められる（期限が先）。人の操作への応答の中で考えると、人が自分の手の応答を CPU の思考の分だけ待つ。
- **1 回の Alarm で 1 手にする理由:** CPU が 3 席あると、まとめて打てば 1 回で最大 1.8 秒ほど同じルームのほかの処理が止まる。分ければ、間に人の投了やチャットが入る。
- **待ち時間をメモリに持つ理由:** 失っても、困るのは「少し早く打つ」ことだけで、規則も記録も変わらない。保存すると、手を足すたびに書く値が 1 つ増える。
- **ルームの中で考える理由:** 別の Worker で考えると、Worker を 1 つ増やし、配布と開発の手順、テストの準備（0010 の auxiliary Worker のビルド）が増える。公式文書のとおり、ほかのルームが待たされるのは同じ isolate にいるときだけで、今の規模では起きにくい。呼ぶ所を 1 つにまとめ、版を照らし合わせる形にしておけば、あとで移せる。
- **`no_humans` をゲームに決めさせる理由:** 「人間が抜けた」はゲームの中の脱落で、ルームは誰が抜けたかを知らない。ルームが人間の席をゲームに渡し、終えるかと残った席の順位はゲームが決めれば、ルームはゲームの名前で分けずに済む。人間が抜けたあとも CPU だけで指し続けると、だれも見ていない対局のために CPU の時間を使い、終局まで数百手かかることがある。

## 却下した案

- **CPU に `cpu:1` のような `playerId` を与え、`seats` の形を変えない。** 上の理由のとおり、人間と CPU を ID の形で見分けることになる。
- **人の操作への応答の中で、続けて CPU の手を打つ。** 人が待たされ、最低の待ち時間も守れない。
- **CPU の候補を先に考えて保存し、待ち時間のあとの Alarm で確かめて当てはめる（旧版の形）。** 考える時間を待ち時間に隠せるが、候補の保存と照合の手順が増える。待ち時間が 1 秒なら、考える時間（多くは 0.3 秒以下）を足しても差は小さい。
- **ゲームに人間の席を渡し、`no_humans` を `decide` の中で判断させる。** `decide` の引数が増え、どのゲームにも関わる。省いてよい入口を 1 つ足すほうが小さい。

## 確かめ方

- 決定 7 のテストを CI で回す。

## まだ決めていないこと

- **CPU を別の Worker で考えるか:** 公開のあとに負荷を試して決める（決定 4）。
- **途中で人間の席を CPU に替える（退室、切断のあと）:** 退室と切断のタスクで決める。
- **CPU の席の画面:** TB-12 の画面に、あとで足す。
- **戦績で CPU 戦を分ける:** 戦績のタスクで、`match_players.kind` から決める。
