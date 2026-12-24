# 監視とエラーの知らせ

Cloudflare の Workers Logs では、決まった項目のエラーを見ます。呼び出しごとの自動の記録は切り、失敗の割合や処理時間は Cloudflare の集計で見ます。Monitors が集計とログを定期的に確かめ、Discord の非公開チャンネルとメールに知らせます。決定の経緯は [ADR 0089](adr/0089-monitoring.md) と [ADR 0093](adr/0093-monitor-limit.md) にあります。

ダッシュボードの設定と最後に合わせた日: 2026-12-24（ステージングの見張り 7。A・B・4・6 は 2026-12-22。合わせ直したら、この行と ADR 0093 の同じ行に日付を書きます）

## 記録すること・しないこと

| 記録する                                                                                                        | 記録しない                                 |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Worker の名前、処理の種類、HTTP の状態コード、成功・失敗、かかった時間、CPU 時間（Cloudflare の集計）           | 名前、メール、アイコン、プロフィールの文   |
| 事件の名前（`event`）、入口（`entry`）、ルート ID、メソッド、開いていたページの URL とパス（Cloudflare が足す） | チャットの本文、フィードバックや通報の本文 |
| エラーの種類、メッセージ（300 字まで。SyntaxError は出しません）、スタックのフレーム                            | セッション、Cookie、トークン、秘密の値     |
| ルーム ID、対局 ID、ゲームの種類、席、版、試行回数、件数                                                        | IP、User-Agent、URL の検索部分、ヘッダー   |
| D1 のクエリの時間とエラー（集計。SQL 文だけで値は入りません）                                                   | アカウントの ID                            |
| Stripe の契約 ID（`subscription`）                                                                              | Stripe の顧客 ID、請求 ID、支払い ID       |

開いていたページの URL とパス（`$workers.event.request.url`・`$workers.event.request.path`）は、Cloudflare がカスタムのログ（`console.error`）に自動で足します。止める設定は Workers Logs の公式の文書にありません。`/users/<ID>` のように利用者のページの ID が入ることがありますが、オーナーが受け入れました（2026-12-22。[ADR 0093](adr/0093-monitor-limit.md) の決定 7）。

- URL の検索部分は伏せられます。IP、名前、メールは残りません。
- 残るのは 7 日間で、見られるのは Cloudflare のアカウントの人だけです。
- Tail Worker で項目を選び直して残す案は取りません。Tail Worker が失敗すると、記録ごと消えるおそれがあるためです。
- プライバシーポリシーへの書き足しは TB-78 で行います。

ログはダッシュボードの **Workers & Pages → 対象の Worker → Observability** で開き、`attributes['event']` で絞ります。

対局の入口で捕まえた例外は、項目を絞って記録し、短いメッセージと作り直したスタックを持つ Error として投げ直します。基盤や入口の外で起きる例外は [ADR 0089 の決定 2](adr/0089-monitoring.md#決定) に記載しています。

### 事件の名前と見張り

| 事件                               | 出る所                       | 意味                                                                                                                                                                                                                  | 見張り |
| ---------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `match_archive_failed`             | 対局の保存                   | 終わった対局を D1 に保存できない                                                                                                                                                                                      | 7      |
| `deadline_left_over`               | 期限の処理                   | 処理しても過ぎた期限が残る                                                                                                                                                                                            | 7      |
| `cpu_move_save_failed`             | CPU の着手                   | CPU の着手を保存できない                                                                                                                                                                                              | 7      |
| `rated_cpu_substituted`            | レート戦・大会の CPU の着手  | 代わりの CPU に切り替えた。対局は続く。ステージングで件数を見てから見張りを足すか決める                                                                                                                               | なし   |
| `uncaught_error`                   | realtime と GameRoom の入口  | 入口の失敗として集計に数えられる                                                                                                                                                                                      | A・B   |
| `unexpected_error`                 | 画面の `handleError`         | 予期しない失敗で、5xx として数えられる                                                                                                                                                                                | A      |
| `open_room_index_failed`           | 公開ルームの索引             | 再試行があり、ロビーの一覧の更新が遅れる。続くときはログで見る                                                                                                                                                        | なし   |
| `background_failed`                | Alarm の掛け直し             | 次の入口で掛け直す。続くと対局が止まるので、見直しのときに見張りに入れるか決める                                                                                                                                      | なし   |
| `rated_release_failed`             | レート戦の取りやめ           | 取りやめたルームの印を D1 から消せない。Alarm で繰り返し、そのあいだ本人は同じゲームのレート戦に入れない                                                                                                              | なし   |
| `rated_queue_notice_failed`        | レート戦の待ち行列への知らせ | 開始か取りやめを待ち行列に知らせられない。待ち行列の見切りで片付く                                                                                                                                                    | なし   |
| `rating_error`                     | レート戦の終局               | レートを計算できず、その局をレートから外した                                                                                                                                                                          | なし   |
| `rating_conflict`                  | レート戦の保存               | 控えと今のレートの局数がずれていたので、レートを書かずに対局だけを保存した                                                                                                                                            | なし   |
| `test_error`                       | ステージングの試験ページ     | 届け先を確かめるための試験                                                                                                                                                                                            | 試験   |
| `ws_message_limited`               | ルームの WebSocket           | メッセージ数の上限で閉じた接続の数を、ルームごとに 60 秒に 1 回まで記録する                                                                                                                                           | なし   |
| `usage_event_failed`               | 利用状況の計測               | 計測の出来事を書けなかった。呼んだ処理は止めない（[計測の定義](measurement.md)）                                                                                                                                      | なし   |
| `usage_read_failed`                | 管理画面の「数字」           | 計測の出来事を読めなかった。対局の記録の数だけを出す（[計測の定義](measurement.md)）                                                                                                                                  | なし   |
| `premium_config_invalid`           | Premium の設定・同期         | 決済の設定や Stripe の応答が環境・契約の決まりに合わない                                                                                                                                                              | 7      |
| `premium_stripe_failed`            | Stripe API                   | Stripe の呼び出しに失敗した                                                                                                                                                                                           | なし   |
| `premium_webhook_failed`           | Stripe Webhook               | 処理に失敗し、Stripe に再送を求めた                                                                                                                                                                                   | なし   |
| `premium_duplicate_cancelled`      | Stripe Webhook               | 二重の契約を止めた。契約 ID と成功した返金要求の件数を記録する                                                                                                                                                        | なし   |
| `premium_orphan_cancelled`         | Stripe Webhook               | 本人のいない契約を止めた。契約 ID と成功した返金要求の件数を記録する                                                                                                                                                  | なし   |
| `premium_owner_missing`            | Stripe Webhook               | アカウントは残っているが、Stripe の顧客との対応がない                                                                                                                                                                 | 7      |
| `premium_deletion_refused`         | 退会                         | 退会の前に Stripe の顧客を消せず（設定がない場合も含む）、退会を断った。続くと Premium の顧客がいる人は誰も退会できない                                                                                               | 7      |
| `premium_deletion_checkout_failed` | 退会                         | 退会の前に、開いたままの Checkout を閉じられなかった。退会は続けた                                                                                                                                                    | なし   |
| `guest_cleanup_failed`             | realtime の定期処理          | ゲストの片付けが失敗し、あとの処理（セッションの片付け、毎週の大会の作成）のどれかも失敗したときの、ゲストの片付けの誤り。最後に失敗した処理の誤りは `uncaught_error` で出る（[ADR 0157](adr/0157-guest-cleanup.md)） | なし   |
| `session_cleanup_failed`           | realtime の定期処理          | セッションの片付けが失敗し、あとの毎週の大会の作成も失敗したときの、セッションの片付けの誤り。セッションの片付けが最後に失敗した処理なら `uncaught_error` で出る                                                      | なし   |
| `weekly_tournaments_failed`        | realtime の定期処理          | 毎週の大会の作成の誤り。定期処理の最後に流すので、今は `uncaught_error` で出る。あとに処理を足したときに使う（[ADR 0172](adr/0172-tournaments.md)）                                                                   | なし   |
| `client_error`                     | 画面の受け口                 | ブラウザだけで起きたエラー（[ADR 0205](adr/0205-browser-errors.md)）。見張りは `kind` が `resource` のものを除き、15 分に 20 件以上で鳴る                                                                             | 7      |
| `tournament_finalize_check_failed` | realtime の定期処理          | 終わった大会の確定を起こす処理の誤り。大会ごとの起こしの誤りは `background_failed` で出る（[ADR 0208](adr/0208-tournament-standings-and-finalization.md)）                                                            | なし   |

事件を足すときは、この表に行を足し、見張りに入れるかを決めます。

## ブラウザのエラー

ブラウザで起きた例外、ファイルの読み込みの失敗、CSP の違反は、画面の Worker が `client_error` として残します。種類、ルート ID、例外の名前、伏せたメッセージ、ビルドした JS のファイル（`/_app/` の下）の位置、ブラウザの種類と大きい版、端末の区分を残します。IP、User-Agent そのもの、Cookie、セッション、開いていたページのパス、URL の検索部分とハッシュ、関数の名前は残しません。伏せ方と件数の上限は [ADR 0205](adr/0205-browser-errors.md) にあります。

Workers Logs で画面の Worker を開き、`attributes['event'] = 'client_error'` で絞ります。Query Builder では、次のように `route`・`message`・`browser` でまとめて数えると、多い誤りから並びます。時間範囲は画面で選びます。

```sql
SELECT attributes['route'] AS route, attributes['message'] AS message, attributes['browser'] AS browser, COUNT() AS count
FROM logs.workersLogs
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = '<画面の Worker 名>'
  AND attributes['event'] = 'client_error'
GROUP BY route, message, browser
ORDER BY count DESC
```

元の行をたどるには、デプロイしたものと同じコミットを `git worktree` などで取り出します。`apps/web` で `TB_SOURCEMAP=1 bun run build --mode <mode>` を実行します。モードはデプロイした環境に合わせます。`bun scripts/trace-client-error.ts` に、記録の `source` と `stack` の `path:line:col` を引数か標準入力で渡します。source map は調査用のローカルビルドで作ります。

15 分に 20 件以上になると、見張り 7 が値 2 で鳴ります（[7. 止まると困るエラー](#7-止まると困るエラー)）。部品の読み込みの失敗（`kind` が `resource`）は数えません。

## ログの取り込み上限

アカウントの Workers は有料プランです（2026-12-22 にダッシュボードで確認）。月 50 GB を超えた分に 1 GB あたり $0.25 がかかり、1 日 5 TB が上限です。無料プランに戻すと、1 日 0.5 GB を超えたところで、その日（00:00 UTC まで）は新しいログが入らなくなります。[料金](https://developers.cloudflare.com/observability/pricing/)

取り込みが止まっても、集計を読む見張り A・B・4・6 は動き続けます。ログを読む 7 は新しい失敗を数えられなくなります。見張り A が鳴り続けるときは、ダッシュボードの **Billable Usage** で取り込みの量を確かめます。

## 見張り

見張りは **Observability → モニター** で作ります（[Monitors](https://developers.cloudflare.com/notifications/monitors/)）。作れる見張りはアカウント全体で 5 つまでで、ステージングと本番で共有します（作るときに `this account can have at most 5 custom analytics policies` で止まります）。そのため、同じ集計を読む条件をまとめ、5 つすべてを使っています。決定の経緯は [ADR 0093](adr/0093-monitor-limit.md) にあります。

| 名前                                | 集計                               | 値と条件                                                                                                                                                                                                                                           | しきい値・平均・実行間隔 |
| ----------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| A. 画面と Worker（1 急増・2 割合）  | `events.workersInvocations`        | 1: 画面と対局の Worker で、15 分の失敗が 20 件以上、または 3 件以上かつ失敗の割合が 50% 以上<br>2: 画面の Worker が 15 分で 50 件以上あり、失敗の割合が 2% を超える                                                                                | 1 以上、15m、15m         |
| B. Durable Object（1 急増・2 遅さ） | `events.durableObjectsInvocations` | 1: 15 分の失敗が 20 件以上、または 3 件以上かつ失敗の割合が 50% 以上<br>2: alarm・jsrpc・hibernation が 15 分で 30 件以上あり、95% 点が 2000 ms を超える                                                                                           | 1 以上、15m、15m         |
| 4. 画面の遅さ                       | `events.workersInvocations`        | 画面の Worker の 15 分の 95% 点（ms）。15 分で 50 件未満なら 0                                                                                                                                                                                     | 3000 を超える、15m、15m  |
| 6. D1 のエラー                      | `events.d1Queries`                 | 1 時間のエラーの件数                                                                                                                                                                                                                               | 5 以上、1h、1h           |
| 7. 止まると困るエラー               | `logs.workersLogs`                 | 1: 15 分の `match_archive_failed`・`deadline_left_over`・`cpu_move_save_failed`・`premium_owner_missing`・`premium_config_invalid`・`premium_deletion_refused` が 1 件以上<br>2: 15 分の `client_error`（`kind` が `resource` を除く）が 20 件以上 | 1 以上、15m、15m         |

ステージングでは名前の先頭に `staging` を付けます。どの見張りにも Discord とメールの両方を付け、知らせ直し（通知の繰り返し）は 6h にします。

### 値の読み方

A・B・7 は、満たした条件の番号を値として返します。条件を満たさないときは 0 です。いくつかの条件を同時に満たすときは、小さい番号の値だけが返ります。4 は 95% 点の ms をそのまま返します。知らせを受けたら、ダッシュボードの見張りの画面で値を見て、どの条件で鳴ったかを確かめます。同時に満たしたほかの条件は、集計の画面で確かめます。

A の 2 は、もとの「画面の失敗の割合」（SLO、目標 98%）を 15 分の窓だけで判定します。見張りの画面は SQL に時刻の条件を書けず、時間範囲は実行間隔の長さになります。そのため、長い窓（1 時間）の条件は外しています。

B は、`clientDisconnected` と `responseStreamDisconnected` を失敗に数えません。ダッシュボードの Durable Object の画面では、これらもエラーの数に入るので、見張りより大きく見えます。

- **alarm の `clientDisconnected`:** 対局のルームでは、ふだんから一定の割合で出ます。ルームの Alarm の処理が D1 への保存を待っている間（対局の開始と終局の保存など）に、同じ処理の中で次の Alarm を過ぎた時刻で掛け直すと、もう 1 回の alarm がすぐ呼ばれ、処理中の alarm と重なって打ち切られると見ています。この状態の alarm の時刻が、開始と終局の保存をする alarm と同じ秒に重なることから判断しました。Cloudflare の文書には、この状態の意味が書かれていません。打ち切られた alarm は CPU をほとんど使わず、仕事は処理中の alarm と、その最後に掛け直した次の Alarm が行います。数は手の数ではなく、開始と終局の回数に比べて増えます。これだけなら対処は要りません。alarm の `success` が減る、`exception` が出る、`clientDisconnected` が開始と終局の回数を大きく超える、のどれかがあれば、別の原因を疑います。
- **realtime のデプロイのあと:** 待ちの間に休止しなかったルームが作り直され（[realtime のデプロイ](deploy.md#realtime-のデプロイ)）、その時刻に WebSocket の切断と、作り直しの前に動いていた呼び出しの打ち切りがまとまって出ます。デプロイの時刻と重なるなら、それが理由です。

D1 の集計は標本を取っていて、1 件の行が数件分（`sampleInterval`）を表すことがあります。件数は重みを付けて数えるので、1 回の失敗が 3 件などと数えられます。6 が鳴ったら、集計の行の時刻と文を確かめます。

### ダッシュボードでの入れ方

1. **モニターを作成 → しきい値** を選び、**カスタムSQL** に下の SQL を貼ります。置き換え文字はそのときに入れ替えます。

   | 置き換え文字         | ステージング                    | 本番                       |
   | -------------------- | ------------------------------- | -------------------------- |
   | `<画面の Worker 名>` | `tetraboard-staging-web`        | `tetraboard-prod-web`      |
   | `<対局の Worker 名>` | `tetraboard-staging-realtime`   | `tetraboard-prod-realtime` |
   | `<D1 の ID>`         | `tetraboard-staging-apac` の ID | `tetraboard-prod` の ID    |
   | `<ACCOUNT_TAG>`      | アカウントの ID                 | 同じ                       |

2. **次の場合にトリガー** で演算子を **以上または等しい**（`>=`）にし、しきい値と **平均** を表のとおりにします。4 は **以上** にします。画面の **以上** は `>` の意味です。
3. **実行間隔** を表のとおりにします。1h は **カスタム** を選び、`1h` と入れます。**通知の繰り返し** は 6h にします。
4. **作成** を押し、**アラートの詳細** で名前を入れ、**送信先を設定** で Discord の宛先にチェックを入れ、**メール受信者の追加** でメールを入れて **モニターを作成** を押します。

SQL は見張りの「自動」の時間範囲で使います。次の書き方は、プレビューで通っても **作成** のときの検証で止まるため使いません（2026-12-22 に確認）。

- `timestamp` を使う条件（`countIf` の中も含む）
- `CASE` の結果を整数で返す形（`THEN countIf(…) ELSE 0`）。値が Decimal 型になり止まります。`1.0` と `0.0` のように小数で返します。
- `OR (…)` や `WHEN (…)` のように、かっこで包んだ条件
- かっこで包んだ `CASE` を `+` でつなぐ形

### A. 画面と Worker

```sql
-- A
SELECT CASE WHEN countIf(httpResponseStatus >= 500 OR status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) >= 20 THEN 1.0
  WHEN countIf(httpResponseStatus >= 500 OR status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) >= 3
    AND countIf(httpResponseStatus >= 500 OR status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) * 2 >= COUNT() THEN 1.0
  WHEN countIf(scriptName = '<画面の Worker 名>') >= 50
    AND countIf(scriptName = '<画面の Worker 名>' AND httpResponseStatus >= 500 OR scriptName = '<画面の Worker 名>' AND status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) * 50 > countIf(scriptName = '<画面の Worker 名>') THEN 2.0
  ELSE 0.0 END AS value
FROM events.workersInvocations
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName IN ('<画面の Worker 名>', '<対局の Worker 名>')
```

### B. Durable Object

```sql
-- B
SELECT CASE WHEN countIf(NOT status IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) >= 20 THEN 1.0
  WHEN countIf(NOT status IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) >= 3
    AND countIf(NOT status IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) * 2 >= COUNT() THEN 1.0
  WHEN countIf(invocationType IN ('alarm', 'jsrpc', 'hibernation')) >= 30
    AND quantileWeighted(0.95, wallTimeUs, CASE WHEN invocationType IN ('alarm', 'jsrpc', 'hibernation') THEN sampleInterval ELSE 0 END) / 1000 > 2000 THEN 2.0
  ELSE 0.0 END AS value
FROM events.durableObjectsInvocations
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = '<対局の Worker 名>'
```

### 4. 画面の遅さ

```sql
-- 4
SELECT CASE WHEN COUNT() >= 50 THEN quantileWeighted(0.95, wallTimeUs, sampleInterval) / 1000 ELSE 0.0 END AS value
FROM events.workersInvocations
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = '<画面の Worker 名>'
```

### 6. D1 のエラー

```sql
-- 6
SELECT countIf(error != '') AS value
FROM events.d1Queries
WHERE accountTag = '<ACCOUNT_TAG>' AND databaseId = '<D1 の ID>'
```

### 7. 止まると困るエラー

```sql
-- 7
SELECT CASE WHEN countIf(level != 'warn') >= 1 THEN 1.0
  WHEN countIf(level = 'warn') >= 20 THEN 2.0
  ELSE 0.0 END AS value
FROM logs.workersLogs
WHERE accountTag = '<ACCOUNT_TAG>'
  AND (scriptName = '<対局の Worker 名>'
    AND (attributes['event'] = 'match_archive_failed'
      OR attributes['event'] = 'deadline_left_over'
      OR attributes['event'] = 'cpu_move_save_failed')
  OR scriptName = '<画面の Worker 名>'
    AND (attributes['event'] = 'premium_owner_missing'
      OR attributes['event'] = 'premium_config_invalid'
      OR attributes['event'] = 'premium_deletion_refused')
  OR scriptName = '<画面の Worker 名>' AND attributes['event'] = 'client_error' AND attributes['kind'] != 'resource')
```

- 値で見分けます。1 は止まると困るエラー、2 は 15 分に 20 件以上のブラウザのエラーです。両方を満たすときは 1 だけが返ります。
- `client_error` だけが `console.warn`（`level` が `warn`）で出て、ほかの事件は `console.error` で出ます。それを使い、`level` で 1 と 2 を分けています。`client_error` を出す重さを変えたり、ほかの事件を `console.warn` で出したりすると、数え方が崩れます。そのときはこの SQL も直します。
- `kind` が `resource`（部品の読み込みの失敗）は数えません。デプロイの直後の数秒から数十秒、反映が広がる間に新しい部品が 404 になることがあり、それで鳴るのを避けるためです。反映の時刻はこの SQL から分かりません。起動の部品が読めずに開き直しても直らなかったときは、`kind` が `boot` の記録が 1 件出て、これは数えます（[ADR 0213](adr/0213-deploy-version-skew.md)）。
- `countIf` の中では `attributes[…]` を比べられません（`JSON attributes must be compared, grouped directly…` で断られます。2026-12-24 に確認）。そのため列の `level` を使います。
- `attributes['kind'] != 'resource'` を一番外に書くと、`kind` のない事件の行まで落ちます。そのため `client_error` の枝の中にだけ書きます。
- `accountTag` は一番外に 1 回だけ書きます。`OR` の両側に書くと、保存のときに「`accountTag` は一番外の等号か `IN` の条件でしか使えない」と断られます。Worker ごとの条件をさらに括弧で囲むと、入れ子が深すぎると断られる（`recursion limit exceeded`）ため、`AND` が `OR` より先に結び付くことに任せています。`attributes['event'] IN (…)` も使えません（2026-12-23 に確認）。この段落の決まりは、2026-12-24 にもう一度確かめました。
- ステージングのダッシュボードでの名前は「staging 7. 対局が止まるエラー」です。
- 2026-12-24 に、SQL API で、前からの事件の条件では 1、`client_error` の条件では 2 が返ること、`kind` が `resource` の記録だけでは 0 になることを確かめました。2 の知らせが届くところは試していません。

- 対局の Worker の WebSocket の正常な切断は `clientDisconnected`・`responseStreamDisconnected` として数えられるので、失敗から外しています。
- 対局の Worker の `http` の呼び出しは WebSocket の接続の長さを含むので、B の遅さの条件から外しています。
- D1 の集計はアカウント全体なので、旧版の D1 が入らないよう、必ず D1 の ID で絞ります。D1 を作り直したら、6 の `<D1 の ID>` を新しい ID に替えます。替えないと、6 は消えた D1 を数えて 0 のままになります。
- 7 は Workers Logs を使うので、[`cf deploy --mode staging` の手順](deploy.md#デプロイとマイグレーション)でログの設定を当ててから数えられます。

### 見逃すもの

- 15 分の失敗が 2 件以下では、A と B の 1 は鳴りません。1〜2 件で知らせが増えるのを避け、ログと翌日の見直しで拾います。
- 失敗が 3〜19 件でも、失敗の割合が 50% 未満なら A と B の 1 は鳴りません。この場合はほかの要求が通っています。A の 2 は、画面の要求が 15 分で 50 件以上あるときだけ、2% を超える失敗で鳴ります。
- 知らせ直しは、見張りが鳴り続けているあいだの繰り返しです。値が変わっても、新しくは知らせません。そのため、B の 2（対局の処理の遅さ）が鳴り続けているあいだに B の 1（失敗の急増）が起きても、知らせは次の知らせ直しまで、最大 6 時間遅れます。A の 2（割合）が鳴り続けているあいだの A の 1 も同じです。A か B が鳴ったら、集計の画面で値の変化を見ます。画面の遅さは 4 に分けてあるので、A の知らせを遅らせません。
- ドメイン、route、DNS の設定の誤りや Cloudflare 自体の障害で要求が Worker まで届かなければ、集計に残らず、どの見張りでも気づけません。外から定期的に要求する見張り（Cloudflare の Health Checks や外のサービス）は、費用か外のサービスが要るため、今回は入れません。
- しきい値の見直しでは、この基準より下の失敗を集計で数え、基準を変えるか決めます。

## 届け先と試験

**通知 → 目的地** で、Discord の非公開チャンネルの Webhook の宛先（ステージングは `tetraboard-staging-discord`）を作ります。Webhook の URL はオーナーが入力します。リポジトリ、チャット、報告、スクリーンショットには残しません。メールは宛先として作らず、見張りごとに **通知メール** に入れます。

見張りは 5 つとも使っているので、届くかを試すときは、4（画面の遅さ）を一時的に消して「試験の知らせ」に置き換えます。試験のあいだ、画面の遅さは知らせが来ません。試験が済んだら「試験の知らせ」を消し、4 を作り直します。

```sql
-- 試験の知らせ（ステージングだけ）
SELECT COUNT() AS value
FROM logs.workersLogs
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = '<画面の Worker 名>'
  AND attributes['event'] = 'test_error'
```

しきい値は 1 以上、平均と実行間隔は 15m にします。

1. 4 を消し、「試験の知らせ」を作ります。
2. ステージングの管理者が `/admin/test-error` で「テスト用のエラーを起こす」を押します。画面はエラーの表示になります。
3. 15〜30 分で「試験の知らせ」が Discord とメールの両方に届くことを確かめます。
4. Query Builder で `logs.workersLogs` を開き、試験の時刻に `test_error` と `unexpected_error` があることを確かめます。呼び出しごとの自動の記録（invocation logs）がないこと、カスタムのログに要求のヘッダー（`request.headers`）、`request.cf`、IP がないことも確かめます。
5. 「試験の知らせ」を消し、4 を作り直します。

2026-12-22 の試験では、知らせが両方に届きました。ログには決まった項目と、Cloudflare が足す開いていたページの URL とパスが入っていました。URL の検索部分は伏せられ、ヘッダー、IP、名前、メール、トークンはありませんでした。

## 本番への付け替え

上限は本番と共有なので、ステージングと本番の見張りを同時には持てません。切り替えの前日か当日、[当日の手順](cutover.md#手順)の 1 の前に、ステージングの 5 つを本番に付け替えます。付け替えたあとは、ステージングには見張りがありません。リハーサルを流すあいだもステージングで見張れるよう、早くは付け替えません。

1. 5 つの SQL の置き換え文字を、[置き換え文字の表](#ダッシュボードでの入れ方)の本番の値に替えます。名前の先頭の `staging` は外します。
2. 6 の `<D1 の ID>` は、その時点の `tetraboard-prod` の ID にします。当日の手順や[戻し方](cutover.md#戻し方)で D1 を作り直したら、6 の ID をもう一度替えます。
3. 本番の Worker で届くかを試すときは、4 を一時的に消し、しきい値を 0 以上にした見張りを作ります。Discord とメールに届いたら消し、4 を作り直します。「試験の知らせ」は本番には作りません。本番の試験ページへの要求は 404 になります。
4. 付け替え（S）のあと、要求が流れ始めたら、5 つの SQL のしきい値の部分を緩めた写しを SQL API か見張りの画面のプレビューで流します。A の 1・2、B の 1・2、4、6 が本番の件数を数えていることを確かめます。

## 見直し

ステージングで 1〜2 週間動かしてからしきい値を見直します。見直したら、この文書と ADR 0093 の「ダッシュボードの設定と最後に合わせた日」を更新します。
