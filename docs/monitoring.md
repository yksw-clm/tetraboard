# 監視とエラーの知らせ

Cloudflare の Workers Logs では、決まった項目のエラーを見ます。呼び出しごとの自動の記録は切り、失敗の割合や処理時間は Cloudflare の集計で見ます。Monitors が集計とログを定期的に確かめ、Discord の非公開チャンネルとメールに知らせます。決定の経緯は [ADR 0089](adr/0089-monitoring.md) にあります。

ダッシュボードの設定と最後に合わせた日: まだ作っていません（作ったら、この行と ADR の同じ行に日付を書きます）

## 記録すること・しないこと

| 記録する                                                                                              | 記録しない                                   |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Worker の名前、処理の種類、HTTP の状態コード、成功・失敗、かかった時間、CPU 時間（Cloudflare の集計） | 名前、メール、アイコン、プロフィールの文     |
| 事件の名前（`event`）、ルート ID、メソッド                                                            | チャットの本文、フィードバックや通報の本文   |
| エラーの種類、メッセージ（300 字まで。SyntaxError は出しません）、スタックのフレーム                  | セッション、Cookie、トークン、秘密の値       |
| ルーム ID、対局 ID、ゲームの種類、席、版、試行回数                                                    | IP、User-Agent、URL とその検索部分、ヘッダー |
| D1 のクエリの時間とエラー（集計。SQL 文だけで値は入りません）                                         | アカウントの ID                              |

ログはダッシュボードの **Workers & Pages → 対象の Worker → Observability** で開き、`attributes['event']` で絞ります。

## 見張り

マージ後、ダッシュボードの **Alerts → Monitors** で作ります。実行間隔は既定のままにし、同じ見張りからの知らせ直しはすべて 6 時間ごとにします。

| 名前                                | 種類     | 集計                               | 条件                                                  |
| ----------------------------------- | -------- | ---------------------------------- | ----------------------------------------------------- |
| 1. 画面の失敗の割合                 | SLO      | `events.workersInvocations`        | 短い窓 15 分・長い窓 1 時間、目標 98%、最小件数 50    |
| 2. Worker のエラーの急増            | しきい値 | `events.workersInvocations`        | 15 分で 20 件以上                                     |
| 3. Durable Object のエラーの急増    | しきい値 | `events.durableObjectsInvocations` | 15 分で 20 件以上                                     |
| 4. 画面の遅さ                       | しきい値 | `events.workersInvocations`        | 15 分で 95% 点が 3000 ms を超える（件数 50 未満は 0） |
| 5. 対局の処理の遅さ                 | しきい値 | `events.durableObjectsInvocations` | 15 分で 95% 点が 2000 ms を超える（件数 30 未満は 0） |
| 6. D1 のエラー                      | しきい値 | `events.d1Queries`                 | 1 時間で 5 件以上                                     |
| 7. 対局の保存の失敗                 | しきい値 | `logs.workersLogs`                 | 15 分で 1 件以上                                      |
| 8. 試験の知らせ（ステージングだけ） | しきい値 | `logs.workersLogs`                 | 15 分で 1 件以上                                      |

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

```sql
-- 2
SELECT countIf(httpResponseStatus >= 500 OR status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) AS value
FROM events.workersInvocations
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName IN ('tetraboard-staging-web', 'tetraboard-staging-realtime')
```

### 3. Durable Object のエラーの急増

```sql
-- 3
SELECT countIf(status NOT IN ('success', 'clientDisconnected', 'responseStreamDisconnected')) AS value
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

### 7. 対局の保存の失敗

```sql
-- 7
SELECT COUNT() AS value
FROM logs.workersLogs
WHERE accountTag = '<ACCOUNT_TAG>' AND scriptName = 'tetraboard-staging-realtime'
  AND attributes['event'] = 'match_archive_failed'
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

## 届け先と試験

**Alerts → Destinations** で、Discord の非公開チャンネルの Webhook とメールの届け先を作り、すべての見張りに両方を付けます。Webhook の URL はオーナーが入力します。リポジトリ、チャット、報告、スクリーンショットには残しません。

ステージングの管理者が `/admin/test-error` で「テスト用のエラーを起こす」を押し、15 分以内に「試験の知らせ」が Discord とメールの両方に届くことを確かめます。

## 本番への切り替えと見直し

本番への切り替えでは、Worker 名を `tetraboard-prod-*`、D1 を本番のものに替え、同じ見張りを作ります。「試験の知らせ」は本番には作りません。本番の試験ページへの要求は 404 になります。

ステージングで 1〜2 週間動かしてからしきい値を見直します。見直したら、この文書と ADR の「ダッシュボードの設定と最後に合わせた日」を更新します。
