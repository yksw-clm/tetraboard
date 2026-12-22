# 0086 本番の構成と、tetraboard.net の切り替えの方式

- 状態: 提案
- 日付: 2026-12-22

## 状況

[ADR 0016](0016-staging-deploy.md) の「まだ決めていないこと」では、本番の構成と 2027 年 3 月の切り替えを別の ADR で決めるとしていた。[ADR 0028](0028-legacy-data-migration.md) の決定 12 では、旧リポジトリで旧版にメンテナンス表示の切り替えを足すとしていた。

旧版の本番は 1 つの Worker `tetraboard-2026` で動き、`tetraboard.net` をカスタムドメインとして持つ。ルームの WebSocket は `/api/rooms/<ルーム番号>/ws` にあり、新版の `/ws/*` と重ならない。旧版の `workers.dev` と `http://tetraboard.net` は `https://tetraboard.net` へ 308 で転送する。旧版の定期処理は毎時 0 分（UTC）に動き、退会の外部の解除や保存待ちの対局の引き継ぎなどを進める。退会は受付から外部の解除が終わるまで「処理中」になる。ルームの Durable Object は、時計の切れ、CPU の手、保存待ちの再試行を Alarm で進める。終局した対局の D1 への保存待ちは DO のストレージにあり、失敗すると 5 秒ごとに回数の上限なく再試行する。D1 から見えるのは、ルームの索引（`room_index`）、席の台帳（`account_room_seats`）、レート戦の予約、引き継ぎの `pending` だけである。OAuth のコールバック（`/api/auth/callback/:provider`）とログイン方法の追加のコールバック（`/api/account/login-providers/callback/:provider`）は GET で、アカウントとログイン手段の行を書く。出典は旧リポジトリの `docs/inventory/operations.md`、`docs/inventory/realtime.md`、`docs/inventory/account-auth.md`。

Cloudflare では、同じホスト名に route とカスタムドメインがあると route が先に動く。route の Worker は `fetch()` でカスタムドメインの Worker を呼べる。[Cloudflare の Routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)

同じ route パターンはゾーン内で 1 つの Worker に割り当てる。ダッシュボードの Workers Routes で割り当て先を変えられる。

新版の `production` の mode には Worker `tetraboard-prod-web`、`tetraboard-prod-realtime`、D1 `tetraboard-prod` の名前がある。カスタムドメインも route もなく、D1 の ID も渡していない（0016 の決定 2）。新版はまだ R2 を使っていない。`tetraboard.net` のゾーンは http の要求を https へ転送していない（`http://next.tetraboard.net/` は新版の画面がそのまま 200 で返す）。新版の画面の Worker にも、http を https へ転送する処理はない。

## 決定

1. **本番の資源。** 0016 の決定 2 と同じく、Worker は `tetraboard-prod-web` と `tetraboard-prod-realtime`、D1 は `tetraboard-prod`、Durable Object は `GameRoom` とする。`production` の mode でも環境変数 `D1_DATABASE_ID` を必須にする。`--provision` による D1 の自動作成は使わない。切り替え時に R2 を使う機能があれば、オーナーが `tetraboard-prod-<用途>` を先に作る。Rate Limiting の namespace は `1001`〜`1009` のままにする。
2. **本番の秘密と Environment。** GitHub に Environment `production` を作る。デプロイできるブランチは `main` に絞り、Required reviewers でオーナーの承認を必須にする。Secrets に本番用の `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID`、Variables に `D1_DATABASE_ID` を置く。トークンの権限は Workers Scripts の編集と D1 の編集だけに絞る。ゾーンの権限は付けない。`main` の CI が成功したコミットを承認後にデプロイする。順はステージングと同じく、マイグレーション、realtime、画面とする。オーナーが `cf workers secrets update` で、ログイン 3 手段のクライアント ID とシークレット、`ADMIN_ACCOUNT_IDS` を本番の画面の Worker に置く。旧版の秘密は持ち込まない（0028 の決定 10）。
3. **旧版を止める門番。** 新版のリポジトリに小さな Worker `tetraboard-prod-gate` を置く。当日、オーナーが `tetraboard.net/*` の route に張る。旧版のコード、D1、カスタムドメインはそのままにする。門番は段階を文字列の設定で持ち、Worker の版を上げて切り替える。
   - 段階 1（受付の停止）では、新しいルームの作成、レート戦の待機、ログインの開始、退会の確定を断り、お知らせを出す。それ以外は進行中の対局の WebSocket も含めて `fetch()` で旧版へ通す。
   - 段階 2（読み取り専用）の目的は、T（段階 2 にした時刻）のあとに旧版の D1 へ書き込まれないことである。断るものは HTTP の方法ではなく入口で決める。書き込まないと確かめた入口（画面のページ、静的ファイル、読むだけの API）を許可の一覧にし、それだけを旧版へ通す。一覧にない入口は、GET でも断る。OAuth のコールバック、ログイン方法の追加のコールバック、ゲストの引き継ぎ、WebSocket の昇格は断る。断るときは 503 とメンテナンスの表示を返す。
   - 門番を通らない書き込みが 2 つある。ルームの DO（Alarm と、段階 2 の前に張った WebSocket）と、旧版の定期処理である。
     - DO: 段階 1 のあいだに対局を終わらせ、T の前に `room_index` と `account_room_seats` を SELECT で確かめる。T に終わっていない対局は移さず、そのことを告知に入れる。DO の中の保存待ちは D1 から見えないが、D1 が動いていれば終局から 1 分以内に入るので、T から 1 分待ってから書き出す。
     - 定期処理は止めない。段階 1 で残った退会と保存待ちを片付けるのに要る。書き出しは毎時 0 分（UTC）にかけない。
   - T のあとの書き込みは、同じ書き出しの時刻で書き出しをやり直し、表ごとのファイルを比べて見つける。比べるのは、書き出しの直後、付け替えの直前、付け替えの 2 時間後の 3 回とする。T のあとに書かれた行は移さない。オーナーが行ごとに判断し、足すものは 0028 の決定 12 の「切り替えのあとに足す」作業で足す。
   - 断る要求の正確なパスと許可の一覧は、旧リポジトリの `docs/inventory/api.md` を参照して決める。門番のコードは別のタスクで作る。
4. **route の付け替え。**
   - 新版の realtime には、切り替え前に `tetraboard.net/ws/*` の route を張ってよい。旧版の WebSocket のパスとは重ならず、段階 2 では門番が旧版の WebSocket を断る。
   - 検算が通ったら、オーナーが Workers Routes で `tetraboard.net/*` の Worker を門番から `tetraboard-prod-web` に変える。割り当て先を 1 回の操作で変えるので、旧版が書き込みを受ける隙間ができない。
   - 本番の画面の Worker は route なしで先に作る。`tetraboard.net/*` は門番と同じパターンになる。付け替え後、`production` の mode の設定に route を足す。`cf deploy --mode production --dry-run` の結果をダッシュボードと見比べ、設定とゾーンが一致することを確かめる。route を当てる時期の設定方法は、本番の設定を作るタスクで決める。
   - 付け替えたあとの `http://tetraboard.net` は、新版の画面の Worker が同じパスとクエリのまま `https:` へ 308 で転送する（旧版と同じ振る舞い）。ゾーンの Always Use HTTPS は使わない。ゾーンの設定を変えずに済み、同じコードの動きをステージング（`http://next.tetraboard.net`）で前もって確かめられるため。realtime の `/ws/*` は、画面が `wss:` で開くので扱わない。
   - `www.tetraboard.net` はゾーンの規則で `tetraboard.net` へ 301 で転送している。その規則はそのまま使う。旧版の開発用の `dev.tetraboard.net` は、旧版を消すときに扱う。
   - 旧版のカスタムドメインは戻すために 30 日残す。通常の要求には route が先に働く。30 日後に旧版を消すときは、深夜に旧版のカスタムドメインを外し、続けて新版の画面の Worker に `tetraboard.net` のカスタムドメインを付け、`tetraboard.net/*` の route を外す。カスタムドメインを外すと DNS のレコードも消えるため、間を空けずに行う。
5. **旧版への戻し方と、旧版の Cookie を消し始める時刻。** 付け替えた時刻を S とする。戻すかどうかは S + 2 時間までに決める（0028 の決定 12）。戻すときは、`tetraboard.net/*` の Worker を段階 2 の門番に戻し、`tetraboard.net/ws/*` の route を外し、そのあと門番の route を外す。旧版が書き込みを受け付ける。新版の D1 は、書き出しを残してから空に戻す。2 時間を過ぎたら新版で直す。
   - 画面の Worker の「戻す判断の期間の終わり」（0028 の決定 7）には、S + 2 時間ではなく S + 2 時間 30 分を入れる。戻すと決めてから route を戻し終えるまでのあいだに、新版が旧版の Cookie を消し始めないようにするため。戻す操作は S + 2 時間 30 分より前に終える。
6. **検索。** `production` の mode では引き続き `X-Robots-Tag` を付けない。
7. **ステージング。** `next.tetraboard.net` は切り替え後も `main` を先に確かめる場所として残す。
8. **手順書。** 0028 の決定 11 の「当日の手順」と「戻し方」は [切り替えの手順書](../cutover.md) に移す。表の対応、検算、移行の道具のリハーサルは [旧版からのデータ移行](../legacy-migration.md) に残す。

## 理由

- 門番を置けば、旧リポジトリを変えずに旧版の受付を止められる。旧版は 2027 年 2 月末で表の変更を止める。段階を分けると、進行中の対局を続けながら新しい受付を先に止められる。
- 段階 2 を入口の許可の一覧で決めるのは、GET でも書く入口（OAuth のコールバックなど）があるため。門番を通らない DO と定期処理は、T の前の確認、書き出しの時刻、書き出しの比べ合わせで扱い、旧版のコードを変えずに済ませる。
- 旧版の Cookie を消し始める時刻を、戻すと決める期限より 30 分あとにするのは、期限ぎりぎりに戻すと決めても、ゲストが旧版の自分に戻れるようにするため。
- route の割り当て先は 1 回の操作で変えられる。付け替えにも切り戻しにも DNS や証明書の作り直しが要らない。
- 退会の外部の解除には定期処理が要る。旧版の Worker の設定を保てば、切り戻しで定期処理を戻し忘れることもない。
- 本番のデプロイを承認制にすると、切り替え直後に版を上げる時刻をオーナーが選べる。

## 却下した案

- 旧版にメンテナンス表示の切り替えを足す。0028 の決定 12 の元の案で、旧リポジトリの作業が 2 月末の凍結と重なる。
- 切り替え当日に旧版のカスタムドメインを外し、新版に付け替える。付け替えの間は DNS のレコードがなく、証明書も揃わない。切り戻しにも同じ手間がかかる。
- 旧版の定期処理をダッシュボードで止める。退会の外部の解除が終わらず、切り戻しでも設定を戻す必要がある。
- 段階 2 を HTTP の方法（GET と HEAD だけ通す）で決める。GET の OAuth のコールバックが旧版の D1 に書く。
- T に終わっていない対局を待つために T を遅らせ続ける。対局の時間には上限がなく、読み取り専用の前の受付の停止が長くなる。
- 切り替えの時刻にすべてを止める。進行中の対局が途中で切れる。

## まだ決めていないこと

- 門番の段階 2 で通す入口の許可の一覧と、お知らせの文言。
- 付け替えの前に本番の画面の Worker を本物のホスト名で確かめる方法。門番の段階 2 で、オーナーだけが持つ印（Cookie など）の付いた要求を service binding で `tetraboard-prod-web` に通せば、移した D1 で OAuth のログインまで付け替えの前に確かめられる。門番を作るタスクで検討する。
- 書き出しの比べ合わせを道具に入れるか（今は 2 回の書き出しを `diff` で比べる）。TB-94 で検討する。
- 本番の設定で route を当てる時期を切り替える方法と、本番のデプロイの workflow。
- 新版の D1 のバックアップと復元の詳しい手順（TB-102）。
