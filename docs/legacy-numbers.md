# 旧版の数を控える

2027 年 3 月末の切り替えの前後を比べるため、旧版の数を、消える前に控える手順です。新版の数の定義は [計測の定義](measurement.md) にあります。決定の経緯は [ADR 0107](adr/0107-usage-measurement.md)（旧版は変えず、今ある記録を読み取って控える）と [ADR 0113](adr/0113-usage-from-pages.md) にあります。

- 旧版の本番の設定もコードも変えません。読み取るだけです。
- 旧版の D1 へ SELECT を流すのは、オーナーの許可を得たときだけです。オーナーが流すか、許可を得た作業者が旧版の D1 の読み取りトークンで流します。
- 控えるのは週ごとの合計だけです。人ごとの行は書き出しません。
- 控えた数は公開のリポジトリにも PR にも書きません。非公開の場所（オーナーが決める）に置きます。
- 週は日本時間の月曜 0 時で区切ります（新版と同じ）。切り替えの日時は [切り替えの手順書](cutover.md) の T です。

## 控えるもの

| 元                   | 控える数                                                                | 範囲                                           | 消えるまで                                          |
| -------------------- | ----------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------- |
| 旧版の Web Analytics | 週ごとの訪問（Visits）とページビュー（Page views）                      | 2027 年 1 月 4 日（月）の週から T まで         | 保存の期間による（下の「Web Analytics」で確かめる） |
| 旧版の D1            | 週ごとの遊んだ人、次の週にも遊んだ人、対局（CPU 戦だけ・人間 2 人以上） | 2027 年 1 月 4 日（月）の週から T を含む週まで | 切り替えから 30 日後に旧版の D1 を消すまで          |

旧版の Analytics Engine（`tetraboard_usage_events`）と旧版の管理画面の KPI（`kpi_monthly`）は控えません。定義が新版と違い、比べられないためです（下の「比べられない数」）。

## Web Analytics

旧版の Web Analytics のサイトには、`tetraboard.net` のほかの Host の読み込みも入ります（Web Analytics はホスト名の後ろの一致で受け付けるため）。かならず Host で絞って読みます。

1. 【オーナー】2027 年 1 月 8 日（金）までに、Web Analytics の旧版のサイトで、いちばん古く選べる日を確かめる。保存の期間を公式の文書で見つけられなかったためである。
   - 2026 年 10 月 10 日まで選べる（90 日以上）なら、控えるのは T の前日の 1 回でよい。
   - そうでなければ、選べる日数より短い間隔で控える日を決め、[切り替えの手順書](cutover.md#前もってする準備)の行の日付を直す PR を出す。2027 年 2 月 1 日と 3 月 1 日の週に前の月の分を、T の前日に残りを控えるのが目安になる。
2. 【オーナー】控える日に、Web Analytics の旧版のサイトを開き、**Add filter** で次の 2 つを足す（[Filters](https://developers.cloudflare.com/web-analytics/configuration-options/filters/)、[Dimensions](https://developers.cloudflare.com/web-analytics/data-metrics/dimensions/)）。
   - **Host** が `tetraboard.net` に等しい。
   - **Exclude Bots** が `Yes`。
3. 【オーナー】期間を 1 週ずつ選び（月曜 0 時から次の月曜 0 時まで）、Visits と Page views の合計を控える。グラフの時刻が日本時間で出ていることを、最初の 1 週で確かめる。違えば、区切りの時刻をずらして選ぶ。
4. 【オーナー】控えた表に、控えた日と、絞った条件（Host と Exclude Bots）を書き添える。

T のあとは、旧版のサイトに新版の読み込みは入りません（新版は Web Analytics の beacon を止めている。[ADR 0110](adr/0110-no-transform-html.md)）。

## 旧版の D1

新版の管理画面の「遊んだ人」「続けて来た割合」「対局」と同じ定義で数える SELECT です。旧版の管理画面の KPI とは定義が違います（下の「比べられない数」）。

- 対局は、旧版の `matches` のうち、期間に終局した局を数える。人間の席とアカウントは `record_json` の参加者から読み、移行の道具の `convert-matches` と同じ決まりにする（[旧版からのデータ移行](legacy-migration.md)）。
  - 参加者の `kind` が `human` の席を人間の席とする。`accountId` がなければ、`match_participant_accounts` の `applied` の行のアカウントを使う。
  - BOT の一覧にあるアカウントの席は、CPU の席に数える。
  - 人は、アカウントを `guest_account_merges` で統合先に読み替えて数える。アカウントのない席と退会した席（`retired`）は、参加者 ID ごとに 1 人と数える。
- テストのアカウントも、退会した人も除かない（新版と同じ）。
- 人間の席が 1 つの局を「CPU 戦だけ」、2 つ以上の局を「人間 2 人以上」とする。人間の席がない局（BOT どうし）はどちらにも数えない。
- `kept` は、その週に遊んだ人のうち、次の週にも遊んだ人の数。続けて来た割合は、次の週の行で `前の週の kept ÷ 前の週の players` として出す。いちばん新しい週の `kept` は、次の週がないので使わない。

### 流し方

1. 【オーナー】流してよいかを決める。流すのは、T の 1 週間前と、切り替えから 30 日以内（旧版の D1 を消す前）の 2 回とする。2 回目の結果で 1 回目を置き換える。2 回目は、T のあとに旧版の DO が書いた行も入る。
2. 【作業者】下の 2 つの SELECT の `params` の 2 つの日付を直す。`from_ms` は 2027 年 1 月 4 日のまま、`to_ms` は T を含む週の次の月曜にする。どちらも日本時間の 0 時になる（`- 9 * 3600`）。
3. 【作業者】`bots` を BOT の一覧に直す。一覧は移行の道具に渡すものと同じリポジトリの外のファイルを使い、`bots(id) AS (VALUES ('<内部 ID>'), ('<内部 ID>'))` の形にする。一覧の中身は PR にも控えにも書かない。
4. 【オーナー、または許可を得た作業者】直した SELECT をリポジトリの外のファイルに置き、旧版の D1 に 1 つずつ流す。オーナーは旧版のアカウントのダッシュボードの D1 のコンソールに貼って流す。作業者は、移行の道具の `export` と同じ読み取りトークンと環境変数で、D1 の API に送る。

   ```sh
   jq -Rs '{sql: .}' <ファイル> | curl -sS \
     "https://api.cloudflare.com/client/v4/accounts/$LEGACY_CF_ACCOUNT_ID/d1/database/$LEGACY_D1_DATABASE_ID/query" \
     -H "Authorization: Bearer $LEGACY_D1_TOKEN" -H "Content-Type: application/json" --data @- \
     | jq '.result[0].results'
   ```

   `matches` に終局の時刻の索引がないので、期間の局をすべて読む。時間切れになったら、期間を月曜で区切って分けて流す。分けた期間は 1 週ずつ重ねる。重ねた週の `kept` は、次の週を含む後ろの期間の結果を使う。`from_ms` を動かすと週の番号は 0 から振り直しになるので、控えるときは週の始まりの日付に直す。

5. 【オーナー】週ごとの結果を、週の始まりの日付と一緒に非公開の場所に控える。週の番号 0 が `from_ms` の週である。控えた日と、流した回（1 回目か 2 回目か）を書き添える。

### 遊んだ人と、次の週にも遊んだ人

```sql
-- 週ごとの遊んだ人と、次の週にも遊んだ人（旧版の D1。読み取りだけ）
WITH params AS (
  SELECT (strftime('%s', '2027-01-04') - 9 * 3600) * 1000 AS from_ms,
    (strftime('%s', '2027-04-05') - 9 * 3600) * 1000 AS to_ms
),
bots(id) AS (SELECT NULL WHERE 0),
seats AS (
  SELECT m.id AS match_id,
    CAST((m.ended_at_ms - params.from_ms) / 604800000 AS INTEGER) AS week,
    json_extract(p.value, '$.id') AS player_id,
    json_extract(p.value, '$.kind') AS kind,
    COALESCE(json_extract(p.value, '$.retired'), 0) AS retired,
    COALESCE(
      NULLIF(json_extract(p.value, '$.accountId'), ''),
      (SELECT a.account_id FROM match_participant_accounts a
        WHERE a.match_id = m.id AND a.player_id = json_extract(p.value, '$.id')
          AND a.state = 'applied')
    ) AS account_id
  FROM params, matches m, json_each(m.record_json, '$.participants') p
  WHERE m.ended_at_ms >= params.from_ms AND m.ended_at_ms < params.to_ms
),
humans AS (
  SELECT DISTINCT s.week,
    CASE WHEN s.retired = 1 OR s.account_id IS NULL THEN 'participant:' || s.player_id
      ELSE 'account:' || COALESCE(g.account_id, s.account_id) END AS who
  FROM seats s
  LEFT JOIN guest_account_merges g ON g.guest_id = s.account_id
  WHERE s.kind = 'human'
    AND NOT (s.retired = 0 AND EXISTS (SELECT 1 FROM bots b WHERE b.id = s.account_id))
)
SELECT a.week AS week, COUNT(*) AS players, COUNT(b.who) AS kept
FROM humans a
LEFT JOIN humans b ON b.who = a.who AND b.week = a.week + 1
GROUP BY a.week
ORDER BY a.week;
```

### 対局

```sql
-- 週ごとの対局を、CPU 戦だけと人間 2 人以上に分ける（旧版の D1。読み取りだけ）
WITH params AS (
  SELECT (strftime('%s', '2027-01-04') - 9 * 3600) * 1000 AS from_ms,
    (strftime('%s', '2027-04-05') - 9 * 3600) * 1000 AS to_ms
),
bots(id) AS (SELECT NULL WHERE 0),
seats AS (
  SELECT m.id AS match_id,
    CAST((m.ended_at_ms - params.from_ms) / 604800000 AS INTEGER) AS week,
    json_extract(p.value, '$.kind') AS kind,
    COALESCE(json_extract(p.value, '$.retired'), 0) AS retired,
    COALESCE(
      NULLIF(json_extract(p.value, '$.accountId'), ''),
      (SELECT a.account_id FROM match_participant_accounts a
        WHERE a.match_id = m.id AND a.player_id = json_extract(p.value, '$.id')
          AND a.state = 'applied')
    ) AS account_id
  FROM params, matches m, json_each(m.record_json, '$.participants') p
  WHERE m.ended_at_ms >= params.from_ms AND m.ended_at_ms < params.to_ms
),
per_match AS (
  SELECT match_id, week,
    SUM(kind = 'human'
      AND NOT (retired = 0 AND EXISTS (SELECT 1 FROM bots b WHERE b.id = account_id))) AS humans
  FROM seats
  GROUP BY match_id, week
)
SELECT week, SUM(humans = 1) AS cpu_only, SUM(humans >= 2) AS humans
FROM per_match
GROUP BY week
ORDER BY week;
```

### 確かめたこと

2026-12-22 に、旧版のマイグレーション（`apps/worker/migrations` の 0058〜0085。旧版のリポジトリの `develop`、`85d18215`）を当てた手元の SQLite に作り物の局を入れて流し、次を確かめた。旧版の本番の D1 には流していない。

- 期間の前の局を数えない。日本時間の日曜 23 時 59 分の局をその週に数える。
- 統合したゲストと統合先を 1 人と数える。`match_participant_accounts` の `applied` の行でアカウントを読む。
- アカウントのない席と退会した席を、席ごとに 1 人と数える。
- BOT の席を、人間の席に数えない。`bots` が空でも文として通る。

## 比べられない数

| 数                                            | 旧版                                                                                       | 新版                                                                     | 比べられない理由                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| 訪問                                          | Web Analytics の Visits（ほかのサイトから来たページの読み込み。広告を止める道具で落ちる）  | その日の最初の `visit`（ブラウザーごとに 1 日 1 回。自分のサイトへ送る） | 数える単位が違う。旧版はサイトの外から来た読み込みの数、新版は 1 日に来たブラウザーの数。増え方の向きを見るだけにする |
| ページの読み込み                              | Web Analytics の Page views（画面の中の移動も数える。広告を止める道具で落ちる）            | `visit` の数（ページの読み込みだけ。管理画面と開発用の画面を除く）       | 画面の中の移動を数えるかどうかと、落ちる分が違う                                                                      |
| 1 日に来たブラウザーの数                      | Analytics Engine の `visit_started` の、1 年の計測用 Cookie の ID の数（テストの人を除く） | その日の最初の `visit`                                                   | ID の持ち方とテストの人の除き方が違う。旧版の記録は 3 か月で消える                                                    |
| 旧版の管理画面の週ごとの遊んだ人              | `account_match_history` のアカウント（テストの人と退会した人を除く。統合を読み替えない）   | 統合先に読み替え、テストの人も退会した人も除かない                       | 定義が違う。比べるのは、上の旧版の D1 の SELECT で数えた数にする                                                      |
| 旧版の管理画面の 7 日以内にもう一度遊んだ割合 | 初めて遊んだ人が 7 日以内にまた遊んだ割合                                                  | 前の週に遊んだ人のうち、その週にも遊んだ割合                             | 分母と期間が違う                                                                                                      |
| T を含む週の続けて来た割合                    | 旧版の D1 には T のあとの局がない                                                          | 新版の D1 には旧版の CPU 戦だけの局と、移さなかった局がない              | T の前の週に遊んだ人が T のあとにも遊んだかを、どちらの D1 だけでも数えられない。この 1 週は比べない                  |
| 新しい登録、ログイン                          | 旧版の Analytics Engine の `registration`                                                  | `account_identities` と `login`                                          | 旧版は登録の段階ごとに数え、新版は手段が付いた数とログインの結果で数える。控えない                                    |
| 練習対局                                      | Analytics Engine の `local_cpu_match_started`・`local_cpu_match_ended`                     | `practice_started`・`practice_ended`                                     | 始まりと終わりの数え方（もう一局、続きから開いたとき）が違う。控えない                                                |

同じ定義で比べられるのは、旧版の D1 の SELECT で数えた「遊んだ人」「対局（CPU 戦だけ・人間 2 人以上）」と、T を含む週を除いた「続けて来た割合」です。「人間 2 人以上」は、旧版から移した局が新版の D1 にも入るので、新版の管理画面でも T の前の週を見られます。
