# 0107 利用状況の計測

- 状態: 採用
- 一部を [0113](0113-usage-from-pages.md) で変更: `visit` と練習対局を画面から送る形と、それぞれの区分と結果の語。練習対局は `blob3` に CPU の強さを入れる
- 日付: 2026-12-22

## 状況

2027 年 3 月末の切り替えの前後で、人が減っていないか、遊ばれているか、どこでやめているかを見たい。新版はまだ何も数えていない。旧版は Cloudflare Web Analytics、Workers Analytics Engine（1 年の計測用 Cookie の ID 付き）、D1 の業務の表で数えている（旧リポジトリの `docs/inventory/admin-analytics.md`）。

新しい D1 には、数えれば分かる記録がもうある。ルームの対局（`matches`、`match_players`。終局したものだけ）、アカウント（`accounts`）、ログインの手段（`account_identities`）、ゲストの引き継ぎ（`account_merges`）である。TB-94 が、人間が 2 人以上の旧版の対局を元の時刻のまま移す。分からないのは、訪問、ルームの作成と着席、始まらずに閉じたルーム、ブラウザの中だけで動く練習対局（[0061](0061-practice-match.md)）、ログインである。

オーナーは 2026-12-22 に次のことを決めた。

- 集め方: 自分の Worker から Analytics Engine に書き、D1 の集計と合わせる。外の解析サービスと Web Analytics は使わない。
- 訪問: 同じ人かどうかを、その日のうちだけ見分ける。ID のない、その日だけの印の Cookie を使う。
- 見る場所: 管理画面に「数字」のページを足す。
- 旧版: 旧版は変えず、今ある記録を読み取って控える。

Cloudflare について、次のことを確かめた（2026-12-22）。

- Analytics Engine の書き込みは 1 回に blob を 20、double を 20、index を 1 つまで受け付ける。データは 3 か月残る。1 回の呼び出しで 250 件まで書ける。[Limits](https://developers.cloudflare.com/analytics/analytics-engine/limits/)
- 書き込みは待たずに終わり、応答を遅らせない。[Write to Analytics Engine](https://developers.cloudflare.com/workers/examples/analytics-engine/)
- 量が多いと index ごとに間引く。集計では `_sample_interval` の重みを使う。[SQL API](https://developers.cloudflare.com/analytics/analytics-engine/sql-api/)
- 有料プランでは、毎月 1,000 万件の書き込みと 100 万回の読み出しが含まれる。[Pricing](https://developers.cloudflare.com/analytics/analytics-engine/pricing/)
- binding のある Worker のデプロイは、Worker の編集の権限だけで足りる。束ねる資源の権限は別に要らない。[Workers の権限](https://developers.cloudflare.com/workers/authorization/)
- Worker から読むには Analytics SQL の binding を使う。API トークンは要らない。手元の実装はなく、いつもリモートにつながる。[Workers binding](https://developers.cloudflare.com/analytics/sql-api/workers-binding/)

## 決定

### 1. 書き込み口とデータセット

- 共通の書き込み口を `packages/usage-events` に置く。画面と realtime の Worker は、Analytics Engine を直接呼ばずにここを通す。
- データセットは環境ごとに分ける。ステージングは `tetraboard_staging_events`、手元とテストは `tetraboard_local_events` とする。binding の名前は `USAGE_EVENTS` とする。
- **本番は、プライバシーポリシーの改定（TB-78）が出るまでデータセットを持たない。** binding がなければ書き込み口は何もしない。始めるときは `packages/deploy-env` の本番に `tetraboard_prod_events` を入れる PR を出す（[切り替えの手順書](../cutover.md#切り替えのあとに確かめること)）。
- 書き込みの例外は捕まえ、`usage_event_failed` として記録するだけにする（[監視](../monitoring.md)）。対局、入室、ログインは止めず、待たせない。
- 出来事には、アカウント、ブラウザ、ルーム、対局の ID を入れない。IP、User-Agent、URL も入れない。人ごとの数字（遊んだ人、続けて来た人）は D1 の業務の表から数える。

### 2. 列の割り当て

列の意味は、出来事をまたいで同じにする（1 列 1 意味）。出来事は、使う列に値を入れ、使わない列を空文字か 0 にする。

- `blob3`（区分）と `blob4`（結果）に入る語は、出来事ごとに決まった短い語にする。同じ列でも出来事が違えば語の集まりが違うので、集計では必ず `blob1` で出来事を絞ってから読む。
- `double8` は、作ったときの印があり、まだ対局を始めた印がないルームで対局を始めたときに 1 にする。計測を入れる前に作ったルームと、同じルームの 2 局目からは 0 にする。再戦で `match_started` が増えても、「作ったルームのうち始まったルーム」を `room_created` と比べて出せるようにするためである。

| 列        | 意味                                                   | 使う出来事                                               |
| --------- | ------------------------------------------------------ | -------------------------------------------------------- |
| `index1`  | 出来事の名前（間引きの単位）                           | すべて                                                   |
| `blob1`   | 出来事の名前                                           | すべて                                                   |
| `blob2`   | ゲームの ID                                            | ルームの出来事、練習対局                                 |
| `blob3`   | 区分（ログインの手段、画面の種類など）                 | `login`、`visit`                                         |
| `blob4`   | 結果（ログインの結果、練習の終わり方、端末の区分など） | `login`、`visit`、`practice_ended`                       |
| `double1` | 人間の数                                               | `match_started`、`match_ended`、練習対局                 |
| `double2` | CPU の数                                               | `match_started`、`match_ended`、練習対局                 |
| `double3` | 長さ（ms）                                             | `match_ended`、`room_closed_unstarted`、`practice_ended` |
| `double4` | 対局の途中で退室した人間の数                           | `match_ended`                                            |
| `double5` | 対局の途中で切断して脱落した人間の数                   | `match_ended`                                            |
| `double6` | 席の数                                                 | ルームの出来事、練習対局                                 |
| `double7` | その日に初めて来たブラウザなら 1（その日の印がない）   | `visit`                                                  |
| `double8` | ルームの最初の対局なら 1                               | `match_started`                                          |

| 出来事                  | 書く所                              | いつ                                                                                 |
| ----------------------- | ----------------------------------- | ------------------------------------------------------------------------------------ |
| `room_created`          | ルームの Durable Object             | ルームを作ったとき                                                                   |
| `room_seated`           | ルームの Durable Object             | 席に着いていなかった人間が席に着いたとき                                             |
| `match_started`         | ルームの Durable Object             | 対局を始めたとき                                                                     |
| `match_ended`           | ルームの Durable Object             | 終局した対局を D1 に保存できたとき（1 局に 1 回）                                    |
| `room_closed_unstarted` | ルームの Durable Object             | 対局を一度も始めなかったルームを片付けたとき。計測を入れる前に作ったルームは数えない |
| `guest_created`         | 画面の Worker                       | ゲストを作ったとき                                                                   |
| `login`                 | 画面の Worker                       | ログインのコールバックでセッションを出したとき。結果は `new`・`guest`・`existing`    |
| `visit`                 | 画面の Worker（画面から送る、PR 2） | 画面を開いたとき                                                                     |
| `practice_started`      | 画面の Worker（画面から送る、PR 2） | 練習対局を始めたとき                                                                 |
| `practice_ended`        | 画面の Worker（画面から送る、PR 2） | 練習対局が終局したか、途中でやめたとき                                               |

`visit` と練習対局の細かい値（区分と結果に入れる語）は、それを作る PR でこの表の範囲で決め、[計測の定義](../measurement.md)に書く。

### 3. 列と出来事の増やし方

- 新しい意味の値は、使っていない次の列（`blob5`、`double8` から）に割り当て、この ADR に「一部を変更」の行を足して表に書く。
- 使った列の意味は変えない。別の意味で使い回さない。やめた値は空文字か 0 を書き続ける。過去 3 か月のデータと集計の SQL が、同じ列を同じ意味で読めるようにするためである。
- 出来事を足すときは、`packages/usage-events` の型と、[計測の定義](../measurement.md)の表に行を足す。
- 区分と結果の文字列は決まった短い語だけにし、64 文字で切る。利用者が入力した文字は入れない。

### 4. 数字の定義と見る場所

- 数字の定義は [計測の定義](../measurement.md) の 1 か所に書く。管理画面の「数字」のページは、そこから短い説明を出す。
- 「CPU 戦だけ」（人間 1 人と CPU）と「人間 2 人以上」は、Analytics Engine では `double1`、D1 では `match_players` の `kind` で分ける。
- 管理画面は、Analytics Engine を Analytics SQL の binding で読み、D1 は今の binding で読む。新しい秘密は要らない。画面は別の PR で、案をオーナーに見せてから作る。

## 理由

- **自分の Worker から書く理由:** 送り先が自分のサイトなので、CSP（[0094](0094-security-headers.md)）を変えずに済む。広告を止める道具でも止まりにくい。旧版と同じく、委託先は Cloudflare だけになる。
- **ID を書かない理由:** Analytics Engine の行は、退会しても個別に消せない（旧版の見直しの候補）。人ごとの数字は D1 にもうあり、退会の扱い（[0080](0080-account-deletion.md)）にも従う。
- **1 列 1 意味にする理由:** 旧版は列の意味が出来事ごとに違い、集計の SQL が列の番号を出来事ごとに読み替えていた。同じ列が同じ意味なら、出来事を足しても過去の集計を直さずに済む。
- **本番で既定で書かない理由:** 新版のポリシーの下書き（TB-78）は「計測をしていない、始めるときは事前に案内する」と約束している。設定の値 1 つで始められるようにし、改定の前に書き始めることを防ぐ。
- **終局を D1 に保存できたときに数える理由:** 保存済みの印（`archived_at`）を書くのと同じ所で数えれば、Alarm の再試行があっても 1 局に 1 回になり、D1 の `matches` の件数と合う。
- **始まらなかったルームを作成時の印で絞る理由:** 計測を入れる前に作られたルームは、対局を始めたかどうかが分からない。作成時に印を付けたルームだけを数えると、計測を始めた直後の数がずれない。

## 却下した案

- **Cloudflare Web Analytics を使う。** 旧版と同じものさしで訪問を比べられるが、外のスクリプトを読む初めての例になり、CSP とポリシーの約束を変える。オーナーの決定で使わない。
- **出来事ごとに列の意味を決める（旧版の形）。** 列の番号の読み替えが集計の SQL に散らばる。
- **出来事にアカウントの ID を付け、人ごとの流れを Analytics Engine で追う。** 退会で消せない記録が増える。「登録 → 遊ぶ → 続ける → 申し込む」の流れは、D1 の業務の表で数える。
- **対局の途中で抜けた人を D1 の棋譜（`match_events`）から数える。** ゲームごとに出来事の形が違い、JSON を開く重い SQL になる。退室と切断はルームが知っているので、終局の出来事に数を入れる。
- **本番の Worker に計測の印（変数）を置き、binding は常に付ける。** binding があれば書けてしまう。データセットごと外すほうが確か。

## まだ決めていないこと

- 管理画面の「数字」のページの形（PR 3。オーナーに案を見せてから決める）。
- 3 か月より前の数字を残すか（週ごとの集計を D1 に残すなど）。今は、オーナーが週ごとの数字を Notion に控える。
- 「登録 → 遊ぶ → 続ける → 申し込む」の流れ。Premium の申し込みを作るときに、出来事と D1 の集計を足す。
