# 監視とエラーの知らせ

Cloudflare の Workers Logs では、決まった項目のエラーを見ます。呼び出しごとの自動の記録は切り、失敗の割合や処理時間は Cloudflare の集計で見ます。Monitors が集計とログを定期的に確かめ、Discord の非公開チャンネルとメールに知らせます。決定の経緯は [ADR 0089](adr/0089-monitoring.md) と [ADR 0093](adr/0093-monitor-limit.md) にあります。

ダッシュボードの設定と最後に合わせた日: 2026-12-22（ステージングの見張り A・B・6・7。合わせ直したら、この行と ADR 0093 の同じ行に日付を書きます）

## 記録すること・しないこと

| 記録する                                                                                              | 記録しない                                 |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Worker の名前、処理の種類、HTTP の状態コード、成功・失敗、かかった時間、CPU 時間（Cloudflare の集計） | 名前、メール、アイコン、プロフィールの文   |
| 事件の名前（`event`）、入口（`entry`）、ルート ID、メソッド、要求の URL のパス（Cloudflare が足す）   | チャットの本文、フィードバックや通報の本文 |
| エラーの種類、メッセージ（300 字まで。SyntaxError は出しません）、スタックのフレーム                  | セッション、Cookie、トークン、秘密の値     |
| ルーム ID、対局 ID、ゲームの種類、席、版、試行回数、件数                                              | IP、User-Agent、URL の検索部分、ヘッダー   |
| D1 のクエリの時間とエラー（集計。SQL 文だけで値は入りません）                                         | アカウントの ID（パスに入る場合を除く）    |

要求の URL のパスは、カスタムのログ（`console.error`）に Cloudflare が自動で足すもので、今の設定では残ります。`/players/[id]` や `/rooms/[roomId]` のように、利用者のページやルームの ID が入ることがあります。

ログはダッシュボードの **Workers & Pages → 対象の Worker → Observability** で開き、`attributes['event']` で絞ります。

対局の入口で捕まえた例外は、項目を絞って記録し、短いメッセージと作り直したスタックを持つ Error として投げ直します。基盤や入口の外で起きる例外は [ADR 0089 の決定 2](adr/0089-monitoring.md#決定) に記載しています。

### 事件の名前と見張り

| 事件                     | 出る所                      | 意味                                                                             | 見張り |
| ------------------------ | --------------------------- | -------------------------------------------------------------------------------- | ------ |
| `match_archive_failed`   | 対局の保存                  | 終わった対局を D1 に保存できない                                                 | 7      |
| `deadline_left_over`     | 期限の処理                  | 処理しても過ぎた期限が残る                                                       | 7      |
| `cpu_move_save_failed`   | CPU の着手                  | CPU の着手を保存できない                                                         | 7      |
| `uncaught_error`         | realtime と GameRoom の入口 | 入口の失敗として集計に数えられる                                                 | A・B   |
| `unexpected_error`       | 画面の `handleError`        | 予期しない失敗で、5xx として数えられる                                           | A      |
| `open_room_index_failed` | 公開ルームの索引            | 再試行があり、ロビーの一覧の更新が遅れる。続くときはログで見る                   | なし   |
| `background_failed`      | Alarm の掛け直し            | 次の入口で掛け直す。続くと対局が止まるので、見直しのときに見張りに入れるか決める | なし   |
| `test_error`             | ステージングの試験ページ    | 届け先を確かめるための試験                                                       | 試験   |
| `ws_message_limited`     | ルームの WebSocket          | メッセージ数の上限で閉じた接続の数を、ルームごとに 60 秒に 1 回まで記録する      | なし   |

事件を足すときは、この表に行を足し、見張りに入れるかを決めます。

## ログの取り込み上限

アカウントの Workers は有料プランです（2026-12-22 にダッシュボードで確認）。月 50 GB を超えた分に 1 GB あたり $0.25 がかかり、1 日 5 TB が上限です。無料プランに戻すと、1 日 0.5 GB を超えたところで、その日（00:00 UTC まで）は新しいログが入らなくなります。[料金](https://developers.cloudflare.com/observability/pricing/)

取り込みが止まっても、集計を読む見張り A・B・6 は動き続けます。ログを読む 7 は新しい失敗を数えられなくなります。見張り A が鳴り続けるときは、ダッシュボードの **Billable Usage** で取り込みの量を確かめます。

## 見張り

見張りは **Observability → モニター** で作ります（[Monitors](https://developers.cloudflare.com/notifications/monitors/)）。作れる見張りはアカウント全体で 5 つまでで、ステージングと本番で共有します（作るときに `this account can have at most 5 custom analytics policies` で止まります）。そのため、同じ集計を読む条件を 1 つの見張りにまとめ、4 つにしています。決定の経緯は [ADR 0093](adr/0093-monitor-limit.md) にあります。

| 名前                                       | 集計                               | 値と条件                                                                                                                                                                                                                                    | しきい値・平均・実行間隔 |
| ------------------------------------------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| A. 画面と Worker（1 急増・2 割合・3 遅さ） | `events.workersInvocations`        | 1: 画面と対局の Worker で、15 分の失敗が 20 件以上、または 3 件以上かつ失敗の割合が 50% 以上<br>2: 画面の Worker が 15 分で 50 件以上あり、失敗の割合が 2% を超える<br>3: 画面の Worker が 15 分で 50 件以上あり、95% 点が 3000 ms を超える | 1 以上、15m、15m         |
| B. Durable Object（1 急増・2 遅さ）        | `events.durableObjectsInvocations` | 1: 15 分の失敗が 20 件以上、または 3 件以上かつ失敗の割合が 50% 以上<br>2: alarm・jsrpc・hibernation が 15 分で 30 件以上あり、95% 点が 2000 ms を超える                                                                                    | 1 以上、15m、15m         |
| 6. D1 のエラー                             | `events.d1Queries`                 | 1 時間のエラーの件数                                                                                                                                                                                                                        | 5 以上、1h、1h           |
| 7. 対局が止まるエラー                      | `logs.workersLogs`                 | 15 分の `match_archive_failed`・`deadline_left_over`・`cpu_move_save_failed` の件数                                                                                                                                                         | 1 以上、15m、15m         |

ステージングでは名前の先頭に `staging` を付けます。どの見張りにも Discord とメールの両方を付け、知らせ直し（通知の繰り返し）は 6h にします。

### 値の読み方

A と B は、満たした条件の番号を値として返します。条件を満たさないときは 0 です。いくつかの条件を同時に満たすときは、小さい番号の値だけが返ります。知らせを受けたら、ダッシュボードの見張りの画面で値を見て、どの条件で鳴ったかを確かめます。同時に満たしたほかの条件は、集計の画面で確かめます。

A の 2 は、もとの「画面の失敗の割合」（SLO、目標 98%）を 15 分の窓だけで判定します。見張りの画面は SQL に時刻の条件を書けず、時間範囲は実行間隔の長さになります。そのため、長い窓（1 時間）の条件は外しています。

D1 の集計は標本を取っていて、1 件の行が数件分（`sampleInterval`）を表すことがあります。件数は重みを付けて数えるので、1 回の失敗が 3 件などと数えられます。6 が鳴ったら、集計の行の時刻と文を確かめます。

### ダッシュボードでの入れ方

1. **モニターを作成 → しきい値** を選び、**カスタムSQL** に下の SQL を貼ります。置き換え文字はそのときに入れ替えます。
2. **次の場合にトリガー** で演算子を **以上または等しい**（`>=`）にし、しきい値と **平均** を表のとおりにします。画面の **以上** は `>` の意味です。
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
  WHEN countIf(scriptName = 'tetraboard-staging-web') >= 50
    AND countIf(scriptName = 'tetraboard-staging-web' AND httpResponseStatus >= 500 OR scriptName = 'tetraboard-staging-web' AND status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) * 50 > countIf(scriptName = 'tetraboard-staging-web') THEN 2.0
  WHEN countIf(scriptName = 'tetraboard-staging-web') >= 50
    AND quantileWeighted(0.95, wallTimeUs, CASE WHEN scriptName = 'tetraboard-staging-web' THEN sampleInterval ELSE 0 END) / 1000 > 3000 THEN 3.0
  ELSE 0.0 END AS value
FROM events.workersInvocations
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName IN ('tetraboard-staging-web', 'tetraboard-staging-realtime')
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
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = 'tetraboard-staging-realtime'
```

### 6. D1 のエラー

```sql
-- 6
SELECT countIf(error != '') AS value
FROM events.d1Queries
WHERE accountTag = '<ACCOUNT_TAG>' AND databaseId = '<ステージングの D1 の ID>'
```

### 7. 対局が止まるエラー

```sql
-- 7
SELECT COUNT() AS value
FROM logs.workersLogs
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = 'tetraboard-staging-realtime'
  AND (attributes['event'] = 'match_archive_failed'
    OR attributes['event'] = 'deadline_left_over'
    OR attributes['event'] = 'cpu_move_save_failed')
```

- 対局の Worker の WebSocket の正常な切断は `clientDisconnected`・`responseStreamDisconnected` として数えられるので、失敗から外しています。
- 対局の Worker の `http` の呼び出しは WebSocket の接続の長さを含むので、遅さの条件から外しています。
- D1 の集計はアカウント全体なので、旧版の D1 が入らないよう、必ず D1 の ID で絞ります。
- 7 は Workers Logs を使うので、[`cf deploy --mode staging` の手順](deploy.md#デプロイとマイグレーション)でログの設定を当ててから数えられます。

### 見逃すもの

- 15 分の失敗が 2 件以下では、A と B の 1 は鳴りません。1〜2 件で知らせが増えるのを避け、ログと翌日の見直しで拾います。
- 失敗が 3〜19 件でも、失敗の割合が 50% 未満なら A と B の 1 は鳴りません。この場合はほかの要求が通っています。A の 2 は、画面の要求が 15 分で 50 件以上あるときだけ、2% を超える失敗で鳴ります。
- ドメイン、route、DNS の設定の誤りや Cloudflare 自体の障害で要求が Worker まで届かなければ、集計に残らず、どの見張りでも気づけません。外から定期的に要求する見張り（Cloudflare の Health Checks や外のサービス）は、費用か外のサービスが要るため、今回は入れません。
- しきい値の見直しでは、この基準より下の失敗を集計で数え、基準を変えるか決めます。

## 届け先と試験

**通知 → 目的地** で、Discord の非公開チャンネルの Webhook の宛先（ステージングは `tetraboard-staging-discord`）を作ります。Webhook の URL はオーナーが入力します。リポジトリ、チャット、報告、スクリーンショットには残しません。メールは宛先として作らず、見張りごとに **通知メール** に入れます。

届くかの試験には、空いている 1 つを使い、試験のあいだだけ「試験の知らせ」を作ります。試験が済んだら消します。

```sql
-- 試験の知らせ（ステージングだけ）
SELECT COUNT() AS value
FROM logs.workersLogs
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = 'tetraboard-staging-web'
  AND attributes['event'] = 'test_error'
```

しきい値は 1 以上、平均と実行間隔は 15m にします。

1. ステージングの管理者が `/admin/test-error` で「テスト用のエラーを起こす」を押します。画面はエラーの表示になります。
2. 15〜30 分で「試験の知らせ」が Discord とメールの両方に届くことを確かめます。
3. Query Builder で `logs.workersLogs` を開き、試験の時刻に `test_error` と `unexpected_error` があることを確かめます。呼び出しごとの自動の記録（invocation logs）がないことも確かめます。
4. 「試験の知らせ」を消します。

2026-12-22 の試験では、知らせが両方に届きました。ログには決まった項目と、Cloudflare が足す要求の URL とパス（`$workers.event.request.url`・`$workers.event.request.path`）だけが入っていました。URL の検索部分は伏せられ、IP、名前、メール、トークンはありませんでした。

## 本番への切り替えと見直し

上限は本番と共有なので、ステージングと本番の見張りを同時には持てません。切り替えのときは、4 つの見張りの Worker 名を `tetraboard-prod-*` に、D1 の ID を本番のものに替えます。名前の先頭の `staging` は外します。そのあと、ステージングには見張りがなくなります。空いた 1 つは、本番で届くかを試すのに使います。「試験の知らせ」は本番には作りません。本番の試験ページへの要求は 404 になるため、しきい値を一時的に 0 以上にした見張りで試します。

ステージングで 1〜2 週間動かしてからしきい値を見直します。見直したら、この文書と ADR 0093 の「ダッシュボードの設定と最後に合わせた日」を更新します。
