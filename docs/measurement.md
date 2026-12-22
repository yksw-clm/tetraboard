# 計測の定義

利用状況の数字を、何からどう数えるかをここにまとめます。決定の経緯は [ADR 0107](adr/0107-usage-measurement.md) にあります。数字の実績はリポジトリに書かず、Notion に控えます。

- 日は日本時間の 0 時で、週は日本時間の月曜 0 時で区切ります。
- 人ごとの数（遊んだ人、続けて来た人）は D1 の業務の表から数えます。Analytics Engine の出来事には ID を入れません。
- 本番では、プライバシーポリシーの改定（TB-78）が出るまで出来事を書きません（[切り替えの手順書](cutover.md#切り替えのあとに確かめること)）。ステージングでは書きます。
- Analytics Engine のデータは 3 か月で消えます。

## 出来事

列の割り当ては ADR 0107 の決定 2 のとおりです。データセットはステージングが `tetraboard_staging_events`、本番が `tetraboard_prod_events`（始めてから）です。

| 出来事                  | 意味                                                                                 | 値                                                         |
| ----------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| `room_created`          | ルームを作った                                                                       | ゲーム、席の数                                             |
| `room_seated`           | 席に着いていなかった人間が席に着いた。待機中に退室して座り直すと、もう一度数える     | ゲーム、席の数                                             |
| `match_started`         | ルームで対局を始めた                                                                 | ゲーム、席の数、人間の数、CPU の数                         |
| `match_ended`           | 終局した対局を D1 に保存した（1 局に 1 回）                                          | 上に加えて、長さ、途中で退室した人間の数、切断で脱落した数 |
| `room_closed_unstarted` | 対局を一度も始めずにルームを片付けた（作ってから 24 時間か、全員がいなくなったとき） | ゲーム、席の数、作ってから片付けるまでの長さ               |
| `guest_created`         | ゲストを作った（ルームを作る・入る・観戦する前）                                     | なし                                                       |
| `login`                 | ログインした                                                                         | 手段（`google`・`discord`・`x`）、結果（下の表）           |

| ログインの結果 | 意味                                   |
| -------------- | -------------------------------------- |
| `new`          | 手段もゲストもない人が、新しく登録した |
| `guest`        | ゲストが、そのアカウントのまま登録した |
| `existing`     | 登録済みの人がログインした             |

ログインを断ったとき（ログイン中に別の未登録の手段で戻ったときなど）は数えません。投了は普通の終わり方なので、「途中で抜けた」に数えません。時間切れも数えません。

## 数字

| 数字                     | 定義                                                                                                                         | 元                      |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 遊んだ人                 | その期間に終局したルームの対局に、人間の席で入っていたアカウントの数。ゲストも数える。退会した人と管理者は除く               | D1 `match_players`      |
| 対局（終局）             | その期間に終局したルームの対局の数                                                                                           | D1 `matches`            |
| CPU 戦だけ               | 人間の席が 1 つの対局                                                                                                        | D1 `match_players.kind` |
| 人間 2 人以上            | 人間の席が 2 つ以上の対局。旧版から移した対局（`matches.origin = 'legacy'`）も同じ定義で入るので、切り替えの前後で比べられる | D1 `match_players.kind` |
| 続けて来た割合           | 前の週に遊んだ人のうち、その週にも遊んだ人の割合                                                                             | D1 `match_players`      |
| 新しい登録               | その期間に、最初のログインの手段が付いたアカウントの数（ゲストからの登録を含む）                                             | D1 `account_identities` |
| ルームの作成・着席・開始 | その期間の `room_created`・`room_seated`・`match_started` の数                                                               | Analytics Engine        |
| 始まらなかったルーム     | その期間の `room_closed_unstarted` の数                                                                                      | Analytics Engine        |
| 途中で抜けた割合         | その期間の `match_ended` の、途中で退室した人間と切断で脱落した人間の合計 ÷ 人間の席の合計                                   | Analytics Engine        |
| ログイン                 | その期間の `login` の数。手段と結果ごとに分ける                                                                              | Analytics Engine        |

D1 の対局は、終局して保存したものだけがあります。始まったまま保存されなかった対局は、見張り 7（[監視](monitoring.md)）が知らせます。

## 問い合わせの例

Analytics Engine は間引きがあるので、件数は `SUM(_sample_interval)` で数えます。

```sql
-- 直近 7 日の出来事ごとの数（Analytics Engine）
SELECT blob1 AS event, SUM(_sample_interval) AS count
FROM tetraboard_staging_events
WHERE timestamp >= NOW() - INTERVAL '7' DAY
GROUP BY event
ORDER BY event
```

```sql
-- 直近 7 日の、途中で抜けた人間の数と人間の席の数（Analytics Engine）
SELECT SUM(_sample_interval * (double4 + double5)) AS quit, SUM(_sample_interval * double1) AS seats
FROM tetraboard_staging_events
WHERE blob1 = 'match_ended' AND timestamp >= NOW() - INTERVAL '7' DAY
```

```sql
-- 日ごとの対局を、CPU 戦だけと人間 2 人以上に分ける（D1）
SELECT date(m.ended_at / 1000 + 9 * 3600, 'unixepoch') AS day,
  SUM(h.humans = 1) AS cpu_only,
  SUM(h.humans >= 2) AS humans
FROM matches m
JOIN (SELECT match_id, SUM(kind = 'human') AS humans FROM match_players GROUP BY match_id) h
  ON h.match_id = m.id
WHERE m.ended_at >= ?
GROUP BY day
ORDER BY day
```
