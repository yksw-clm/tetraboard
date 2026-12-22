# 0086 本番の構成と、tetraboard.net の切り替えの方式

- 状態: 提案
- 日付: 2026-12-22

## 状況

[ADR 0016](0016-staging-deploy.md) の「まだ決めていないこと」では、本番の構成と 2027 年 3 月の切り替えを別の ADR で決めるとしていた。[ADR 0028](0028-legacy-data-migration.md) の決定 12 では、旧リポジトリで旧版にメンテナンス表示の切り替えを足すとしていた。

旧版の本番は 1 つの Worker `tetraboard-2026` で動き、`tetraboard.net` をカスタムドメインとして持つ。ルームの WebSocket は `/api/rooms/<ルーム番号>/ws` にあり、新版の `/ws/*` と重ならない。旧版の `workers.dev` と `http://tetraboard.net` は `https://tetraboard.net` へ 308 で転送する。旧版の定期処理は毎時 0 分（UTC）に動き、退会の外部の解除や保存待ちの対局の引き継ぎなどを進める。退会は受付から外部の解除が終わるまで「処理中」になる。出典は旧リポジトリの `docs/inventory/operations.md`、`docs/inventory/realtime.md`、`docs/inventory/account-auth.md`。

Cloudflare では、同じホスト名に route とカスタムドメインがあると route が先に動く。route の Worker は `fetch()` でカスタムドメインの Worker を呼べる。[Cloudflare の Routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)

同じ route パターンはゾーン内で 1 つの Worker に割り当てる。ダッシュボードの Workers Routes で割り当て先を変えられる。

新版の `production` の mode には Worker `tetraboard-prod-web`、`tetraboard-prod-realtime`、D1 `tetraboard-prod` の名前がある。カスタムドメインも route もなく、D1 の ID も渡していない（0016 の決定 2）。新版はまだ R2 を使っていない。

## 決定

1. **本番の資源。** 0016 の決定 2 と同じく、Worker は `tetraboard-prod-web` と `tetraboard-prod-realtime`、D1 は `tetraboard-prod`、Durable Object は `GameRoom` とする。`production` の mode でも環境変数 `D1_DATABASE_ID` を必須にする。`--provision` による D1 の自動作成は使わない。切り替え時に R2 を使う機能があれば、オーナーが `tetraboard-prod-<用途>` を先に作る。Rate Limiting の namespace は `1001`〜`1009` のままにする。
2. **本番の秘密と Environment。** GitHub に Environment `production` を作る。デプロイできるブランチは `main` に絞り、Required reviewers でオーナーの承認を必須にする。Secrets に本番用の `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID`、Variables に `D1_DATABASE_ID` を置く。トークンの権限は Workers Scripts の編集と D1 の編集だけに絞る。ゾーンの権限は付けない。`main` の CI が成功したコミットを承認後にデプロイする。順はステージングと同じく、マイグレーション、realtime、画面とする。オーナーが `cf workers secrets update` で、ログイン 3 手段のクライアント ID とシークレット、`ADMIN_ACCOUNT_IDS` を本番の画面の Worker に置く。旧版の秘密は持ち込まない（0028 の決定 10）。
3. **旧版を止める門番。** 新版のリポジトリに小さな Worker `tetraboard-prod-gate` を置く。当日、オーナーが `tetraboard.net/*` の route に張る。旧版のコード、D1、カスタムドメインはそのままにする。門番は段階を文字列の設定で持ち、Worker の版を上げて切り替える。
   - 段階 1（受付の停止）では、新しいルームの作成、レート戦の待機、退会の確定を断り、お知らせを出す。それ以外は進行中の対局の WebSocket も含めて `fetch()` で旧版へ通す。
   - 段階 2（読み取り専用）では、GET と HEAD だけを旧版へ通す。それ以外と WebSocket の昇格は 503 とメンテナンスの表示で断る。
   - 旧版の定期処理は続ける。段階 1 で残った退会と保存待ちを片付ける。段階 2 では新しい書き込みの入口が閉じるため、定期処理が書くのは片付けだけになる。書き出しの直前と直後に、保存待ち（棋譜、レート）と退会の未完了がないことを SELECT で確かめる。
   - 断る要求の正確なパスは、旧リポジトリの `docs/inventory/api.md` を参照して決める。門番のコードは別のタスクで作る。
4. **route の付け替え。**
   - 新版の realtime には、切り替え前に `tetraboard.net/ws/*` の route を張ってよい。旧版の WebSocket のパスとは重ならず、段階 2 では門番が旧版の WebSocket を断る。
   - 検算が通ったら、オーナーが Workers Routes で `tetraboard.net/*` の Worker を門番から `tetraboard-prod-web` に変える。割り当て先を 1 回の操作で変えるので、旧版が書き込みを受ける隙間ができない。
   - 本番の画面の Worker は route なしで先に作る。`tetraboard.net/*` は門番と同じパターンになる。付け替え後、`production` の mode の設定に route を足す。`cf deploy --mode production --dry-run` の結果をダッシュボードと見比べ、設定とゾーンが一致することを確かめる。route を当てる時期の設定方法は、本番の設定を作るタスクで決める。
   - `www.tetraboard.net` はゾーンの規則で `tetraboard.net` へ 301 で転送している。その規則はそのまま使う。旧版の開発用の `dev.tetraboard.net` は、旧版を消すときに扱う。
   - 旧版のカスタムドメインは戻すために 30 日残す。通常の要求には route が先に働く。30 日後に旧版を消すときは、深夜に旧版のカスタムドメインを外し、続けて新版の画面の Worker に `tetraboard.net` のカスタムドメインを付け、`tetraboard.net/*` の route を外す。カスタムドメインを外すと DNS のレコードも消えるため、間を空けずに行う。
5. **旧版への戻し方。** 新版を開いてから 2 時間以内（0028 の決定 12）なら、`tetraboard.net/*` の Worker を段階 2 の門番に戻し、`tetraboard.net/ws/*` の route を外す。そのあと門番の route を外すと、旧版が書き込みを受け付ける。2 時間を過ぎたら新版で直す。
6. **検索。** `production` の mode では引き続き `X-Robots-Tag` を付けない。
7. **ステージング。** `next.tetraboard.net` は切り替え後も `main` を先に確かめる場所として残す。
8. **手順書。** 0028 の決定 11 の「当日の手順」と「戻し方」は [切り替えの手順書](../cutover.md) に移す。表の対応、検算、移行の道具のリハーサルは [旧版からのデータ移行](../legacy-migration.md) に残す。

## 理由

- 門番を置けば、旧リポジトリを変えずに旧版の受付を止められる。旧版は 2027 年 2 月末で表の変更を止める。段階を分けると、進行中の対局を続けながら新しい受付を先に止められる。
- route の割り当て先は 1 回の操作で変えられる。付け替えにも切り戻しにも DNS や証明書の作り直しが要らない。
- 退会の外部の解除には定期処理が要る。旧版の Worker の設定を保てば、切り戻しで定期処理を戻し忘れることもない。
- 本番のデプロイを承認制にすると、切り替え直後に版を上げる時刻をオーナーが選べる。

## 却下した案

- 旧版にメンテナンス表示の切り替えを足す。0028 の決定 12 の元の案で、旧リポジトリの作業が 2 月末の凍結と重なる。
- 切り替え当日に旧版のカスタムドメインを外し、新版に付け替える。付け替えの間は DNS のレコードがなく、証明書も揃わない。切り戻しにも同じ手間がかかる。
- 旧版の定期処理をダッシュボードで止める。退会の外部の解除が終わらず、切り戻しでも設定を戻す必要がある。
- 切り替えの時刻にすべてを止める。進行中の対局が途中で切れる。

## まだ決めていないこと

- 門番が断る要求の一覧とお知らせの文言。
- 本番の設定で route を当てる時期を切り替える方法と、本番のデプロイの workflow。
- 新版の D1 のバックアップと復元の詳しい手順（TB-102）。
