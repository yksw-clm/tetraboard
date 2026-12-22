# 監視とエラーの知らせ

Cloudflare の Workers Logs では、決まった項目のエラーを見ます。呼び出しごとの自動の記録は切り、失敗の割合や処理時間は Cloudflare の集計で見ます。Monitors が集計とログを定期的に確かめ、Discord の非公開チャンネルとメールに知らせます。決定の経緯は [ADR 0089](adr/0089-monitoring.md) にあります。

ダッシュボードの設定と最後に合わせた日: まだ作っていません（作ったら、この行と ADR の同じ行に日付を書きます）

## 記録すること・しないこと

| 記録する                                                                                              | 記録しない                                   |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Worker の名前、処理の種類、HTTP の状態コード、成功・失敗、かかった時間、CPU 時間（Cloudflare の集計） | 名前、メール、アイコン、プロフィールの文     |
| 事件の名前（`event`）、入口（`entry`）、ルート ID、メソッド                                           | チャットの本文、フィードバックや通報の本文   |
| エラーの種類、メッセージ（300 字まで。SyntaxError は出しません）、スタックのフレーム                  | セッション、Cookie、トークン、秘密の値       |
| ルーム ID、対局 ID、ゲームの種類、席、版、試行回数                                                    | IP、User-Agent、URL とその検索部分、ヘッダー |
| D1 のクエリの時間とエラー（集計。SQL 文だけで値は入りません）                                         | アカウントの ID                              |

ログはダッシュボードの **Workers & Pages → 対象の Worker → Observability** で開き、`attributes['event']` で絞ります。

対局の入口で捕まえた例外は、項目を絞って記録し、短いメッセージと作り直したスタックを持つ Error として投げ直します。基盤や入口の外で起きる例外は [ADR 0089 の決定 2](adr/0089-monitoring.md#決定) に記載しています。

### 事件の名前と見張り

| 事件                     | 出る所                      | 意味                                                                             | 見張り |
| ------------------------ | --------------------------- | -------------------------------------------------------------------------------- | ------ |
| `match_archive_failed`   | 対局の保存                  | 終わった対局を D1 に保存できない                                                 | 7      |
| `deadline_left_over`     | 期限の処理                  | 処理しても過ぎた期限が残る                                                       | 7      |
| `cpu_move_save_failed`   | CPU の着手                  | CPU の着手を保存できない                                                         | 7      |
| `uncaught_error`         | realtime と GameRoom の入口 | 入口の失敗として集計に数えられる                                                 | 2・3   |
| `unexpected_error`       | 画面の `handleError`        | 予期しない失敗で、5xx として数えられる                                           | 1・2   |
| `open_room_index_failed` | 公開ルームの索引            | 再試行があり、ロビーの一覧の更新が遅れる。続くときはログで見る                   | なし   |
| `background_failed`      | Alarm の掛け直し            | 次の入口で掛け直す。続くと対局が止まるので、見直しのときに見張りに入れるか決める | なし   |
| `test_error`             | ステージングの試験ページ    | 届け先を確かめるための試験                                                       | 8      |
| `ws_message_limited`     | ルームの WebSocket          | メッセージ数の上限で閉じた接続の数を、ルームごとに 60 秒に 1 回まで記録する      | なし   |

事件を足すときは、この表に行を足し、見張りに入れるかを決めます。

## ログの取り込み上限

アカウントのプランは未確認です。無料プランでは 1 日 0.5 GB を超えると、その日（00:00 UTC まで）は新しいログが入りません。有料プランでは月 50 GB を超えた分に 1 GB あたり $0.25 がかかり、1 日 5 TB が上限です。[料金](https://developers.cloudflare.com/observability/pricing/)

取り込みが止まっても、集計を読む見張り 1〜6 は動き続けます。ログを読む 7・8 は新しい失敗を数えられなくなります。見張り 2 が鳴り続けるときは、ダッシュボードの **Billable Usage** で取り込みの量を確かめます。

## 見張り

マージ後、ダッシュボードの **Alerts → Monitors** で作ります。実行間隔は既定のままにし、同じ見張りからの知らせ直しはすべて 6 時間ごとにします。

| 名前                                | 種類     | 集計                               | 条件                                                              |
| ----------------------------------- | -------- | ---------------------------------- | ----------------------------------------------------------------- |
| 1. 画面の失敗の割合                 | SLO      | `events.workersInvocations`        | 短い窓 15 分・長い窓 1 時間、目標 98%、最小件数 50                |
| 2. Worker のエラーの急増            | しきい値 | `events.workersInvocations`        | 15 分で失敗が 20 件以上、または 3 件以上かつ失敗の割合が 50% 以上 |
| 3. Durable Object のエラーの急増    | しきい値 | `events.durableObjectsInvocations` | 15 分で失敗が 20 件以上、または 3 件以上かつ失敗の割合が 50% 以上 |
| 4. 画面の遅さ                       | しきい値 | `events.workersInvocations`        | 15 分で 95% 点が 3000 ms を超える（件数 50 未満は 0）             |
| 5. 対局の処理の遅さ                 | しきい値 | `events.durableObjectsInvocations` | 15 分で 95% 点が 2000 ms を超える（件数 30 未満は 0）             |
| 6. D1 のエラー                      | しきい値 | `events.d1Queries`                 | 1 時間で 5 件以上                                                 |
| 7. 対局が止まるエラー               | しきい値 | `logs.workersLogs`                 | 15 分で 1 件以上                                                  |
| 8. 試験の知らせ（ステージングだけ） | しきい値 | `logs.workersLogs`                 | 15 分で 1 件以上                                                  |

SQL は Monitors の「自動」の時間範囲で使います。時刻の条件は書きません。置き換え文字は、ダッシュボードで見張りを作るときに入れ替えます。2026-12-22 に SQL API で実行できることを確認しています。

### 1. 画面の失敗の割合

悪い件数を数えます。

```sql
-- 1. 悪い件数
SELECT countIf(httpResponseStatus >= 500 OR status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) AS value
FROM events.workersInvocations
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = 'tetraboard-staging-web'
```

全体の件数を数えます。

```sql
-- 1. 全体の件数
SELECT COUNT() AS value
FROM events.workersInvocations
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = 'tetraboard-staging-web'
```

### 2. Worker のエラーの急増

条件を満たすと失敗の件数を返し、それ以外は 0 を返します。見張りのしきい値は 1 以上です。

```sql
-- 2
SELECT CASE WHEN countIf(httpResponseStatus >= 500 OR status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) >= 20
  OR (countIf(httpResponseStatus >= 500 OR status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) >= 3
    AND countIf(httpResponseStatus >= 500 OR status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) * 2 >= COUNT())
  THEN countIf(httpResponseStatus >= 500 OR status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) ELSE 0 END AS value
FROM events.workersInvocations
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName IN ('tetraboard-staging-web', 'tetraboard-staging-realtime')
```

### 3. Durable Object のエラーの急増

条件を満たすと失敗の件数を返し、それ以外は 0 を返します。見張りのしきい値は 1 以上です。

```sql
-- 3
SELECT CASE WHEN countIf(status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) >= 20
  OR (countIf(status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) >= 3
    AND countIf(status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) * 2 >= COUNT())
  THEN countIf(status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) ELSE 0 END AS value
FROM events.durableObjectsInvocations
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = 'tetraboard-staging-realtime'
```

### 4. 画面の遅さ

```sql
-- 4
SELECT CASE WHEN COUNT() >= 50 THEN quantileWeighted(0.95, wallTimeUs, sampleInterval) / 1000 ELSE 0.0 END AS value
FROM events.workersInvocations
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = 'tetraboard-staging-web'
```

### 5. 対局の処理の遅さ

```sql
-- 5
SELECT CASE WHEN COUNT() >= 30 THEN quantileWeighted(0.95, wallTimeUs, sampleInterval) / 1000 ELSE 0.0 END AS value
FROM events.durableObjectsInvocations
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = 'tetraboard-staging-realtime'
  AND invocationType IN ('alarm', 'jsrpc', 'hibernation')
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

### 8. 試験の知らせ

```sql
-- 8
SELECT COUNT() AS value
FROM logs.workersLogs
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = 'tetraboard-staging-web'
  AND attributes['event'] = 'test_error'
```

- 対局の Worker の WebSocket の正常な切断は `clientDisconnected`・`responseStreamDisconnected` として数えられるので、失敗から外しています。
- 対局の Worker の `http` の呼び出しは WebSocket の接続の長さを含むので、遅さの見張りから外しています。
- D1 の集計はアカウント全体なので、旧版の D1 が入らないよう、必ず D1 の ID で絞ります。
- 7 と 8 は Workers Logs を使うので、オーナーが [`cf deploy --mode staging` の手順](deploy.md#デプロイとマイグレーション)でログの設定を当ててから数えられます。

### 見逃すもの

- 15 分の失敗が 2 件以下では、見張り 2・3 は鳴りません。1〜2 件で知らせが増えるのを避け、ログと翌日の見直しで拾います。
- 失敗が 3〜19 件でも、失敗の割合が 50% 未満なら見張り 2・3 は鳴りません。この場合はほかの要求が通っています。
- ドメイン、route、DNS の設定の誤りや Cloudflare 自体の障害で要求が Worker まで届かなければ、集計に残らず、どの見張りでも気づけません。外から定期的に要求する見張り（Cloudflare の Health Checks や外のサービス）は、費用か外のサービスが要るため、今回は入れません。
- しきい値の見直しでは、この基準より下の失敗を集計で数え、基準を変えるか決めます。

## 届け先と試験

**Alerts → Destinations** で、Discord の非公開チャンネルの Webhook とメールの届け先を作り、すべての見張りに両方を付けます。Webhook の URL はオーナーが入力します。リポジトリ、チャット、報告、スクリーンショットには残しません。

ステージングの管理者が `/admin/test-error` で「テスト用のエラーを起こす」を押し、15 分以内に「試験の知らせ」が Discord とメールの両方に届くことを確かめます。

ボタンを押したときの 500 応答に合わせて、ステージングの画面の Worker の **Query Builder** で `logs.workersLogs` を 1 回開きます。試験の時刻のログに `unexpected_error` があり、呼び出しごとの自動の記録（invocation logs）がないことを確かめます。

## 本番への切り替えと見直し

本番への切り替えでは、Worker 名を `tetraboard-prod-*`、D1 を本番のものに替え、同じ見張りを作ります。「試験の知らせ」は本番には作りません。本番の試験ページへの要求は 404 になります。

ステージングで 1〜2 週間動かしてからしきい値を見直します。見直したら、この文書と ADR の「ダッシュボードの設定と最後に合わせた日」を更新します。
