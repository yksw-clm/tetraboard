# 0116 管理画面の「数字」のページ

- 状態: 提案
- 日付: 2026-12-22

## 状況

[0107](0107-usage-measurement.md) で、利用状況を D1 の業務の表と Workers Analytics Engine の出来事から数えると決めた。数字の定義は [計測の定義](../measurement.md) にある。今は、数字を見るたびに SQL を手で打つ必要がある。

オーナーは 2026-12-22 に、管理画面に週ごとの数字を 1 つの表にまとめて出し、グラフもタブで切り替えて見られるようにすると決めた。

## 決定

1. 管理画面のメニューに「数字」（`/admin/numbers`）を足す。表とグラフの 2 つのタブを、ほかの管理画面と同じリンクのタブで出す。開いたときは表で、見ているタブは URL の `?view=chart` に持つ。読み込み直しても同じタブのままになる。
2. 出すのは、今週（途中まで）を含む 8 週の、訪問・遊んだ人・対局（CPU 戦だけと人間 2 人以上）・ログイン・続けて来た割合である。週は日本時間の月曜 0 時で区切る。いちばん古い週の続けて来た割合を出すため、その 1 つ前の週も読む。数字の定義と、それぞれをどの記録から数えたかは、ページの「数字の定義」の欄にも書く。訪問はおおよその数だと書く。
3. 遊んだ人・対局・続けて来た割合は、D1 の `match_players` を終局の時刻の範囲で読む。そのため `match_players(ended_at)` の索引を足す（migration 0022）。
4. 訪問とログインは、Worker から Analytics SQL の binding（`USAGE_SQL`）で読む。API トークンは持たない。binding はローカルでは動かず、いつも本物のサービスを読む。そのため、計測のデータセットがあるステージングと本番の Worker にだけ付け、データセットの名前は `USAGE_DATASET` で渡す。
   - binding は、Analytics Engine の SQL API ではなく Analytics SQL API の書き方で読む（[Workers binding](https://developers.cloudflare.com/analytics/sql-api/workers-binding/)）。Analytics SQL API は、間引きのある出来事のデータセットでは、間引きの重みを `COUNT`・`SUM`・`AVG` に自分で掛ける（[関数の「Adaptive sampling」](https://developers.cloudflare.com/analytics/sql-api/sql-reference/functions/#adaptive-sampling)、[データセットの「Workers Analytics Engine datasets」](https://developers.cloudflare.com/analytics/sql-api/datasets/#workers-analytics-engine-datasets)）。このため件数は `COUNT(*)` で数え、重みは掛けない。訪問は、`visit` の出来事だけの「その日の最初」（`double7`）を `SUM` で足す。Analytics Engine の SQL API では、`SUM(_sample_interval)` のように自分で掛ける（[SQL API の「Sampling」](https://developers.cloudflare.com/analytics/analytics-engine/sql-api/#sampling)）。
   - Analytics SQL API には `_sample_interval` の列がなく、使うと「unknown column」で断られる。重みの列は `sampleInterval` という名前である（2026-12-22 にステージングで確かめた）。
   - 何かの出来事がある最初の日を含む週を、数え始めた週とする。それより前の週は 0 ではなく「—」にする。数え始めた日が月曜でなければ、その週の訪問とログインは途中からの数なので、表では「途中から」と添え、グラフでは今週と同じく点を白抜きにする。
   - 読み取りは 3 秒まで待つ。読めないとき（binding がない環境、読み取りの失敗、3 秒を過ぎたとき）は「—」にし、対局の記録の数だけを出す。失敗と時間切れは `usage_read_failed` として記録する（[監視](../monitoring.md)）。
5. グラフは、数字ごとに小さな線グラフを 1 つずつ描き、軸を共有しない。対局だけは、CPU 戦だけと人間 2 人以上の 2 本の線にする。ライブラリを使わず SVG を直接書く。
   - 古い週を左にする。縦の軸は 0 から始め、割合は 0〜100% にする。
   - 途中の今週は、点を白抜きにし、先週からの線を点線で薄く描く。数え始める前の週は線を切る。
   - 2 本目の線は、色に加えて破線にし、凡例に名前と最新の週の値を文字で出す。色は、グラフ用のトークン `--c-chart-1`（アクセントの緑）と `--c-chart-2`（紫）を使う。
   - グラフごとに、最新の週の値を述べる短い説明を付ける。細かい数字は表のタブで読む。

## 理由

- 週ごとの数を並べて見れば、切り替えの前後の動きを追える。表と同じ数字をグラフで見ると、増えたか減ったかがすぐ分かる。
- 遊んだ人と続けて来た割合は人ごとの数なので、ID を持つ D1 からしか数えられない（0107 の決定）。終局の時刻の範囲で読むので、索引がないと `match_players` を全部読むことになる。
- Analytics SQL の binding なら、API トークンを秘密の値として持たずに済む。
- 数を 1 つの軸に重ねると、桁の違う数字の動きが見えなくなる。線と値を文字でも出せば、色を見分けにくい人にも読める。

## 却下した案

- Analytics Engine の SQL API を、API トークンを使って `fetch` で呼ぶ。秘密の値が増え、トークンの期限と権限を管理する必要がある。
- ローカルでも Analytics SQL の binding を付ける。開発のたびに本物のデータを読みに行く。
- グラフのライブラリを使う。線グラフ 5 つのために画面の読み込みが重くなる。
- 数え始める前の週を 0 として描く。計測を始めた週に急に増えたように見える。
