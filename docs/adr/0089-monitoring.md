# 0089 Cloudflare で監視し、エラーを知らせる

- 状態: 提案
- 日付: 2026-12-22

## 状況

ステージングの Workers Logs が切れていて、エラーが残っていない。[0011](0011-match-archive.md) では、D1 に長く書けないときの知らせを決めていなかった。

CI のデプロイ（`versions create`）では `observability` が反映されない。設定を反映するのは `cf deploy` で、設定に `observability` がない場合はログが切れる。

## 決定

1. Cloudflare の中で監視する。画面と対局の両 Worker で Workers Logs を有効にして保存し、URL の検索部分を伏せる。自動の呼び出しごとの記録は切る。自動の記録には接続元の IP、位置、ヘッダー、URL が入るため。Traces と Issues は有効にしない。[Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
2. エラーは `@tetraboard/error-log` を通し、事件の名前と許可した項目を 1 件のオブジェクトで記録する。画面の予期しないエラーはルート ID、メソッド、状態コードを記録する。対局の Worker では公開ルームの索引、期限、CPU の着手、対局の保存の失敗を記録する。エラーのメッセージは 300 字までで、SyntaxError のメッセージとスタックの先頭行は記録しない。
3. Cloudflare の集計と、決まった項目だけのエラーログで Monitors の条件を判定する。見張りは、画面の失敗の割合、Worker と Durable Object のエラーの急増、画面と対局の処理の遅さ、D1 のエラー、対局の保存の失敗、試験の知らせの 8 つとする。対局の保存の失敗は 15 分に 1 件以上で知らせる。この決定で、0011 の「D1 に長く書けないときの知らせ」を決める。SQL としきい値は [監視とエラーの知らせ](../monitoring.md) に置く。[Monitors](https://developers.cloudflare.com/notifications/monitors/)
4. マージ後に見張りと届け先を作る。Discord の非公開チャンネルとメールに届け、同じ見張りからの知らせ直しは 6 時間ごとにする。
5. ステージングの管理者だけが `/admin/test-error` で試験を実行できる。試験の事件を記録し、500 を返す。「試験の知らせ」の見張りはステージングにだけ置く。
6. ステージングで 1〜2 週間動かしてからしきい値を見直す。ダッシュボードに反映したら、この ADR と手順書に日付を書く。

ダッシュボードの設定と最後に合わせた日: まだ作っていない（作ったら、この行と [docs/monitoring.md](../monitoring.md) の同じ行に日付を書く）

## 費用

2026-12-22 に公式の文書で確認した。

- Workers Logs は無料プランで 1 日 0.5 GB、7 日保存まで。有料プランでは月 50 GB の取り込みと 10 GB-month の保存まで含まれる。この枠はほかの Observability 製品と共通。[料金](https://developers.cloudflare.com/observability/pricing/)
- Monitors と SQL の読み取りに追加の費用はかからない。[データセット](https://developers.cloudflare.com/observability/logs/datasets/)
- Webhook は全プランで使える。有料ゾーンのないアカウントでは 100 か所まで。[Webhook の設定](https://developers.cloudflare.com/notifications/get-started/configure-webhooks/)

## 選ばなかった案

- 呼び出しごとの自動の記録をすべて残す。IP や位置が残る。
- Sentry など外のサービスを使う。データが外部に渡る。
- Issues を使う。記録に要求の詳細が入るおそれがある。
- Worker から自前で Webhook を呼ぶ。秘密の値を Worker に置くことになる。
