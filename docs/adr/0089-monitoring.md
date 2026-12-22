# 0089 Cloudflare で監視し、エラーを知らせる

- 状態: 提案
- 日付: 2026-12-22

## 状況

ステージングの Workers Logs が切れていて、エラーが残っていない。[0011](0011-match-archive.md) では、D1 に長く書けないときの知らせを決めていなかった。

CI のデプロイ（`versions create`）では `observability` が反映されない。設定を反映するのは `cf deploy` で、設定に `observability` がない場合はログが切れる。

## 決定

1. Cloudflare の中で監視する。画面と対局の両 Worker で Workers Logs を有効にして保存し、URL の検索部分を伏せる。自動の呼び出しごとの記録は切る。自動の記録には接続元の IP、位置、ヘッダー、URL が入るため。Traces と Issues は有効にしない。[Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
2. エラーは `@tetraboard/error-log` を通し、事件の名前と許可した項目を 1 件のオブジェクトで記録する。画面の予期しないエラーはルート ID、メソッド、状態コードを記録する。対局の Worker では公開ルームの索引、期限、CPU の着手、対局の保存の失敗を記録する。エラーのメッセージは 300 字までで、SyntaxError のメッセージとスタックの先頭行は記録しない。

   メッセージを決まった文の一覧で制限する方式は取らない。メッセージの多くは D1 や実行環境が作るため一覧にできず、一覧で絞ると、どの制約に当たったかなど調査に要る文が消える。D1 の型エラーが束ねた値を含むことがあるように、ライブラリの文に値が入ることは許す。値を残せなくなったら、`errorRecord` でメッセージを出す種類を絞る。

   捕まえていない例外は基盤にも記録される。realtime と GameRoom の入口では例外を捕まえ、記録したうえで新しい Error を投げ直す。基盤が記録するのは、元の name、絞った message（300 字まで。SyntaxError の元の文は含めない）、包む関数で作り直したスタックになる。Alarm の再試行、RPC の失敗、fetch の例外としての失敗は続く。

   CPU やメモリの上限、DO の基盤の例外、コードの更新による再起動など、実行環境が作る失敗の文は残りうる。これらは実行環境の固定の文で、利用者の値は入らない見込み。入口の外にあるモジュール読み込み時の例外や、画面の Worker で SvelteKit が捕まえない `handle` より前の例外の文も残りうる。画面のアダプターでは、サーバーの初期化と静的ファイルの取得が `handle` の外で動く。

3. Cloudflare の集計と、決まった項目だけのエラーログで Monitors の条件を判定する。見張りは、画面の失敗の割合、Worker と Durable Object のエラーの急増、画面と対局の処理の遅さ、D1 のエラー、対局が止まるエラー、試験の知らせの 8 つとする。対局が止まるエラー（`match_archive_failed`・`deadline_left_over`・`cpu_move_save_failed`）は 15 分に 1 件以上で知らせる。Worker と Durable Object のエラーの急増は、15 分で失敗が 20 件以上、または失敗が 3 件以上かつ失敗の割合が 50% 以上なら知らせる。条件を満たすときの値は失敗の件数、それ以外の値は 0 とし、しきい値は 1 以上にする。この決定で、0011 の「D1 に長く書けないときの知らせ」を決める。SQL としきい値は [監視とエラーの知らせ](../monitoring.md) に置く。[Monitors](https://developers.cloudflare.com/notifications/monitors/)

   失敗が 2 件以下のときや、3〜19 件で割合が 50% 未満のときは見張り 2・3 は鳴らない。しきい値の見直しでは、この基準より下の失敗も集計で数える。Worker に届かない停止は集計に残らない。外から定期的に要求する見張りは、費用か外のサービスが要るため、今回は入れない。

4. マージ後に見張りと届け先を作る。Discord の非公開チャンネルとメールに届け、同じ見張りからの知らせ直しは 6 時間ごとにする。
5. ステージングの管理者だけが `/admin/test-error` で試験を実行できる。試験の事件を記録し、500 を返す。「試験の知らせ」の見張りはステージングにだけ置く。
6. ステージングで 1〜2 週間動かしてからしきい値を見直す。ダッシュボードに反映したら、この ADR と手順書に日付を書く。

ダッシュボードの設定と最後に合わせた日: まだ作っていない（作ったら、この行と [docs/monitoring.md](../monitoring.md) の同じ行に日付を書く）

## 費用

2026-12-22 に公式の文書で確認した。

- Workers Logs は無料プランで 1 日 0.5 GB、7 日保存まで。有料プランでは月 50 GB の取り込みと 10 GB-month の保存まで含まれる。アカウントのプランは未確認。この枠はほかの Observability 製品と共通。無料プランは 1 日 0.5 GB を超えると 00:00 UTC まで新しいログが入らない。有料プランは月 50 GB を超えた分に 1 GB あたり $0.25 がかかり、1 日 5 TB が上限。取り込みが止まっても見張り 1〜6 は集計を読むので動き続け、ログを読む 7・8 は新しい失敗を数えられなくなる。見張り 2 が鳴り続けるときは、ダッシュボードの **Billable Usage** で取り込みの量を確かめる。[料金](https://developers.cloudflare.com/observability/pricing/)
- Monitors と SQL の読み取りに追加の費用はかからない。[データセット](https://developers.cloudflare.com/observability/logs/datasets/)
- Webhook は全プランで使える。有料ゾーンのないアカウントでは 100 か所まで。[Webhook の設定](https://developers.cloudflare.com/notifications/get-started/configure-webhooks/)

## 選ばなかった案

- 呼び出しごとの自動の記録をすべて残す。IP や位置が残る。
- Sentry など外のサービスを使う。データが外部に渡る。
- Issues を使う。記録に要求の詳細が入るおそれがある。
- Worker から自前で Webhook を呼ぶ。秘密の値を Worker に置くことになる。
