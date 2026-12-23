# 計測の定義

利用状況の数字を、何からどう数えるかをここにまとめます。決定の経緯は [ADR 0107](adr/0107-usage-measurement.md) と、画面から送る出来事の [ADR 0113](adr/0113-usage-from-pages.md) にあります。数字の実績はリポジトリに書かず、Notion に控えます。

- 日は日本時間の 0 時で、週は日本時間の月曜 0 時で区切ります。
- 人ごとの数（遊んだ人、続けて来た人）は D1 の業務の表から数えます。Analytics Engine の出来事には ID を入れません。
- 本番では、プライバシーポリシーの改定（TB-78）が出るまで出来事を書きません（[切り替えの手順書](cutover.md#切り替えのあとに確かめること)）。ステージングでは書きます。
- Analytics Engine のデータは 3 か月で消えます。
- 切り替えの前後を比べるための旧版の数は、[旧版の数を控える](legacy-numbers.md) の手順で控えます。

## 出来事

列の割り当ては ADR 0107 の決定 2 のとおりです。データセットはステージングが `tetraboard_staging_events`、本番が `tetraboard_prod_events`（始めてから）です。

| 出来事                      | 意味                                                                                 | 値                                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `room_created`              | ルームを作った                                                                       | ゲーム、席の数                                                                                 |
| `room_seated`               | 席に着いていなかった人間が席に着いた。待機中に退室して座り直すと、もう一度数える     | ゲーム、席の数                                                                                 |
| `rated_aborted`             | レート戦を始める前に取りやめた                                                       | ゲーム、理由（`blob4` に `deadline`、`left`、`paused`）、待ち行列に戻した人数（`double10`）    |
| `match_started`             | ルームで対局を始めた                                                                 | ゲーム、席の数、人間の数、CPU の数、ルームの最初の対局か、レート戦か                           |
| `match_ended`               | 終局した対局を D1 に保存した（1 局に 1 回）                                          | ゲーム、席の数、人間の数、CPU の数、長さ、途中で退室した人間の数、切断で脱落した数、レート戦か |
| `room_closed_unstarted`     | 対局を一度も始めずにルームを片付けた（作ってから 24 時間か、全員がいなくなったとき） | ゲーム、席の数、作ってから片付けるまでの長さ                                                   |
| `guest_created`             | ゲストを作った（ルームを作る・入る・観戦する前）                                     | なし                                                                                           |
| `login`                     | ログインした                                                                         | 手段（`google`・`discord`・`x`）、結果（下の表）                                               |
| `visit`                     | ページを読み込んだ（画面の中の移動は数えない）。管理画面と開発用の画面は数えない     | 画面の種類とゲーム（下の表）、端末の区分、その日の最初か                                       |
| `premium_checkout_started`  | Checkout の Session を作り、Stripe へ送った                                          | プラン（`blob3` に `month`、`year`）                                                           |
| `premium_checkout_returned` | Checkout から戻った                                                                  | 結果（`blob4` に `done`、`pending`、`canceled`）                                               |
| `practice_started`          | 練習対局を始めた（もう一局を含む。続きから開いたときは数えない）                     | ゲーム、CPU の強さ、席の数、人間の数（1）、CPU の数                                            |
| `practice_ended`            | 練習対局が終わった                                                                   | 上に加えて、終わり方（下の表）、長さ                                                           |

| ログインの結果 | 意味                                   |
| -------------- | -------------------------------------- |
| `new`          | 手段もゲストもない人が、新しく登録した |
| `guest`        | ゲストが、そのアカウントのまま登録した |
| `existing`     | 登録済みの人がログインした             |

| 画面の種類 | パス                                                                    |
| ---------- | ----------------------------------------------------------------------- |
| `lobby`    | `/`                                                                     |
| `game`     | `/games/<ゲーム>`                                                       |
| `practice` | `/games/<ゲーム>/practice`                                              |
| `rules`    | `/games/<ゲーム>/rules`                                                 |
| `room`     | `/rooms/…`                                                              |
| `match`    | `/matches/…`                                                            |
| `player`   | `/users/…`、`/players/…`                                                |
| `account`  | `/account`、`/settings/…`                                               |
| `login`    | `/login/…`                                                              |
| `premium`  | `/premium`                                                              |
| `other`    | そのほか（規約、遊び方の一覧など）。`/admin`、`/dev`、`/api` は数えない |

Premium の Checkout は、`premium_checkout_started` を Stripe へ送るたびに、`premium_checkout_returned` を戻りの URL を開き直すたびに数えます。重複を含むため、申し込みや戻りの件数の上限として読みます。

| 練習の終わり方 | 意味                                               |
| -------------- | -------------------------------------------------- |
| `finished`     | 終局した（投了と時間切れを含む）                   |
| `abandoned`    | 終局の前に、退室のボタンで出たか、もう一局を始めた |

練習対局で、タブを閉じたりほかのページへ移ったりした局は、続きから再開できるので終わりを数えません。続きから開いた局の長さは 0 です。

訪問は、ブラウザーらしい User-Agent の要求だけを数えます。その日の最初かどうかは、ID のない Cookie `seen`（中身は日本時間の日付だけ）で見分けます。Cookie を消したブラウザーや、複数のブラウザーを使う人は、同じ日に 2 回以上数えます。

ログインを断ったとき（ログイン中に別の未登録の手段で戻ったときなど）は数えません。投了は普通の終わり方なので、「途中で抜けた」に数えません。時間切れも数えません。

レート戦では、作成・着席・未開始の片付けを記録しません。開始と終局は `double9` にレート戦なら 1、ふつうの対局なら 0 を書きます。レート戦の開始は `double8`（ルームの最初の対局）を 0 にします（ADR 0121 決定 10）。

## 数字

| 数字                     | 定義                                                                                                                                                                             | 元                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 遊んだ人                 | その期間に終局したルームの対局に、人間の席で入っていた人の数（下の「人の数え方」）                                                                                               | D1 `match_players`      |
| 対局（終局）             | その期間に終局したルームの対局の数                                                                                                                                               | D1 `matches`            |
| CPU 戦だけ               | 人間の席が 1 つの対局。旧版の CPU 戦は一部しか新版に移らないので、切り替えの前後では比べられない                                                                                 | D1 `match_players.kind` |
| 人間 2 人以上            | 人間の席が 2 つ以上の対局。旧版から移した対局（`matches.origin = 'legacy'`）も同じ定義で入るので、切り替えの前後で比べられる                                                     | D1 `match_players.kind` |
| 続けて来た割合           | 前の週に遊んだ人のうち、その週にも遊んだ人の割合（人の数え方は「遊んだ人」と同じ）                                                                                               | D1 `match_players`      |
| 新しい登録               | その期間に、最初のログインの手段が付いたアカウントの数（ゲストからの登録を含む）。退会すると行が消えるので、過去の数が後から減る。最初の手段を外すと、残った手段の時刻で数え直す | D1 `account_identities` |
| ルームの作成・着席・開始 | その期間の `room_created`・`room_seated`・`match_started` の数                                                                                                                   | Analytics Engine        |
| 始まらなかったルーム     | その期間の `room_closed_unstarted` の数                                                                                                                                          | Analytics Engine        |
| 始まったルーム           | その期間の、ルームの最初の対局の `match_started`（`double8 = 1`）の数。`room_created` と比べる                                                                                   | Analytics Engine        |
| 途中で抜けた割合         | その期間の `match_ended` の、途中で退室した人間と切断で脱落した人間の合計 ÷ 人間の席の合計                                                                                       | Analytics Engine        |
| ログイン                 | その期間の `login` の数。手段と結果ごとに分ける                                                                                                                                  | Analytics Engine        |
| 訪問                     | その期間の、その日の最初の `visit`（`double7 = 1`）の数。日ごとに来たブラウザーの数を足したもの                                                                                  | Analytics Engine        |
| ページの読み込み         | その期間の `visit` の数。画面の種類と端末の区分ごとに分ける                                                                                                                      | Analytics Engine        |
| 練習対局                 | その期間の `practice_started` の数と、`practice_ended` の終わり方ごとの数                                                                                                        | Analytics Engine        |

切り替えの前後で比べられるのは「人間 2 人以上」です。「CPU 戦だけ」は、切り替えの日に段差が出ます。

### 人の数え方

- 人間の席のアカウントを、`account_merges` で統合先に読み替えて数えます（`COALESCE(account_merges.target_account_id, match_players.account_id)`）。統合しても `match_players` の `account_id` は書き換えないので（[ADR 0029](adr/0029-login-and-guest-merge.md)）、読み替えないと、ゲストで遊んでから今のアカウントに統合した人を 2 人と数えてしまいます。
- ゲストも 1 人と数えます。
- 退会した人も除きません。`match_players` の行は退会しても残るので（[ADR 0080](adr/0080-account-deletion.md)）、退会した人も 1 人と数えます。除くと、退会が起きるたびに過去の週の数が減り、控えた数と比べられなくなるためです。
- 管理者も除きません。管理者の決め方が変わっても、過去の数が変わらないようにするためです。

D1 の対局は、終局して保存したものだけがあります。始まったまま保存されなかった対局は、見張り 7（[監視](monitoring.md)）が知らせます。

## 管理画面

管理画面の「数字」（`/admin/numbers`）は、今週を含む 8 週の、訪問・遊んだ人・対局・ログイン・続けて来た割合を、表とグラフで出します（[ADR 0116](adr/0116-admin-numbers.md)）。

- 訪問とログインは、ステージングと本番の Worker が Analytics SQL の binding で読みます。ローカルでは読まず「—」になります。
- 何かの出来事がある最初の日を含む週を数え始めた週とし、それより前の週は「—」にします。数え始めた日が月曜でなければ、その週の訪問とログインに「途中から」と添えます。
- 出来事の読み取りは 3 秒まで待ち、過ぎたら対局の記録の数だけを出します。
- 画面は Analytics SQL API の書き方で読みます。Analytics SQL API は間引きの重みを `COUNT`・`SUM`・`AVG` に自分で掛けるので（[関数の「Adaptive sampling」](https://developers.cloudflare.com/analytics/sql-api/sql-reference/functions/#adaptive-sampling)）、件数は `COUNT(*)` で数えます。下の例は Analytics Engine の SQL API の書き方で、こちらは重みを自分で掛けます（[SQL API の「Sampling」](https://developers.cloudflare.com/analytics/analytics-engine/sql-api/#sampling)）。Analytics SQL API には `_sample_interval` の列がありません。

## 問い合わせの例

Analytics Engine の SQL API（ダッシュボードや API で手で打つとき）は間引きがあるので、件数は `SUM(_sample_interval)` で数えます。

```sql
-- 直近 7 日の出来事ごとの数（Analytics Engine）
SELECT blob1 AS event, SUM(_sample_interval) AS count
FROM tetraboard_staging_events
WHERE timestamp >= NOW() - INTERVAL '7' DAY
GROUP BY event
ORDER BY event
```

```sql
-- 直近 7 日の、日ごとの訪問（Analytics Engine。日本時間で区切る）
SELECT toStartOfInterval(timestamp, INTERVAL '1' DAY, 'Asia/Tokyo') AS day,
  SUM(_sample_interval * double7) AS visits
FROM tetraboard_staging_events
WHERE blob1 = 'visit' AND timestamp >= NOW() - INTERVAL '7' DAY
GROUP BY day
ORDER BY day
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
