# 切り替えの門番

門番は、旧版から新版への切り替えを進めている間に、同じホスト名への新しい要求を振り分ける Worker です。当日の順番は [切り替えの手順](cutover.md) に、決定と理由は [ADR 0096](adr/0096-gatekeeper.md) にあります。

## 段階と応答

| 段階                            | 振る舞い                                                                                                                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stage1`（受付の停止）          | ルームの作成・参加・登録、レート戦の待機、大会のエントリー・待機、ログインやログイン手段追加の開始、退会の再認証・確定を断る。進行中の対局と WebSocket を含むほかの要求は旧版へ通す。 |
| `stage2`（読み取り専用）        | GET と HEAD で、読み取りだけと確かめた入口のほかをすべて断る。WebSocket の昇格も断る。                                                                                                |
| `maintenance`（メンテナンス中） | 一般の要求をすべて断る。                                                                                                                                                              |

段階 1 は WebSocket を旧版へ通すので、すでに開いているルームで席に着いている人は、終局のあとも次の対局を始められます。段階 1 の前から待っているレート戦の人どうしも組まれます。これらの対局は、T に終わっていなければ移しません（[切り替えの手順](cutover.md#旧版の-d1-への書き込みを止める)）。書き出しの前の書き込みなので、データは壊れません。

`stage2` と `maintenance` では合言葉の Cookie を持つオーナーだけ新版へ通します。段階の設定が空か未知の値のときは、一般の要求をすべて断ります。紛らわしいパスは段階 2 とメンテナンスで断り、段階 1 の停止対象は旧版と同じようにパスを直してから判定します。

応答の `X-TetraBoard-Gate` で段階を確かめられます。WebSocket の 101 はそのまま通します。断る応答は 503 で、`Retry-After` は段階 1・2 で 3600 秒、メンテナンスで 1800 秒です。`Cache-Control: no-store` を付けます。API には JSON、画面には白いカードの案内を返します。HEAD と WebSocket の昇格には本文を付けません。

段階 1・2 の旧版の正常な HTML にお知らせの帯を足します。ルーム、練習、棋譜の画面（`/rooms/…`、`/games/<ゲーム>/practice`、`/matches/<ID>`、`/account/matches/<ID>`）は、旧版で外枠の高さを画面ぴったりにしているので、帯を足すと盤や操作が画面の外に出ます。これらには足しません。CSP、圧縮、本文の大きさなどのために書き換えられないときは元の HTML を返します。`GATE_UNTIL` があれば案内と帯に終わる見込みを表示します。

## 段階 2 の許可の一覧

旧版 `yksw-clm/tetraboard-2026` の本番の版 `f282d2d8` の該当ファイルを読み、一覧に含める入口を確かめました。根拠のパスは、特に記載がない限り旧版の `apps/worker/src/` からの相対パスです。本人確認に伴う差分の扱いは [比べ合わせで許す違い](cutover.md#比べ合わせで許す違い) にあります。

6 ゲームは `four-reversi`、`four-shogi`、`reversi`、`shogi`、`gomoku`、`four-gomoku` です。レートの 4 ゲームは `four-reversi`、`four-shogi`、`reversi`、`shogi` です。

| パス                                                                                                                                    | 旧版の根拠（`f282d2d8`）                                                |
| --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `/`、`/index.html`                                                                                                                      | `publicAssets.ts`                                                       |
| `/games/<6 ゲーム>`、同じパスの末尾 `/`、`/index.html`                                                                                  | `publicAssets.ts`                                                       |
| `/games/four-shogi/rules`、`/how-to-play`                                                                                               | `publicAssets.ts`                                                       |
| `/games/<6 ゲーム>/practice`                                                                                                            | `publicAssets.ts`                                                       |
| `/terms`、`/privacy`                                                                                                                    | `routes/legalHtml.ts`                                                   |
| `/posts`、`/games/<6 ゲーム>/posts`、`/posts/<番号>`                                                                                    | `boardPages.ts`、`publicAssets.ts`                                      |
| `/account`、`/account/matches/<ID>`                                                                                                     | `publicAssets.ts`                                                       |
| `/matches/<ID>`                                                                                                                         | `matchSharing/html.ts`                                                  |
| `/players/<ID>`、`/users/@<ID>`                                                                                                         | `publicAssets.ts`                                                       |
| `/updates`、`/updates/<ID>`                                                                                                             | `publicAssets.ts`                                                       |
| `/sitemap.xml`、`/sitemap-posts.xml`、`/robots.txt`                                                                                     | `tournamentPages.ts`、`boardPages.ts`、`publicAssets.ts`                |
| `/assets/*`、`/four-shogi/formations/*`、`/favicon.ico`、`/apple-touch-icon.png`                                                        | `publicAssets.ts`                                                       |
| `/api/healthz`                                                                                                                          | `worker.ts`                                                             |
| `/api/account/session`                                                                                                                  | `routes/accountRoutes.ts`                                               |
| `/api/account/legal`                                                                                                                    | `routes/legalRoutes.ts`                                                 |
| `/api/lobby/game-ratings`、`/api/lobby/matches`、`/api/lobby/rooms`（`view` がないとき）                                                | `routes/generalLobbyRoutes.ts`                                          |
| `/api/games/<6 ゲーム>/posts`、`/api/posts`、`/api/posts/<ID>`、`/api/posts/<ID>/replies`                                               | `routes/boardRoutes.ts`                                                 |
| `/api/announcements`、`/api/announcements/lobby`、`/api/announcements/<ID>`                                                             | `routes/announcementRoutes.ts`                                          |
| `/api/account/matches`、`/api/account/matches/<ID>`、`/api/account/matches/<ID>/replay`                                                 | `routes/matchRoutes.ts`                                                 |
| `/api/matches`、`/api/matches/<ID>`、`/api/matches/<ID>/replay`                                                                         | `routes/publicMatchRoutes.ts`                                           |
| `/api/account/stats`、`/api/account/four-shogi/formation-stats`                                                                         | `routes/statsRoutes.ts`、`routes/formationStatsRoutes.ts`               |
| `/api/games/<4 ゲーム>/rankings/rating`、`/api/games/<6 ゲーム>/rankings`                                                               | `routes/rankingRoutes.ts`                                               |
| `/api/player-profile`（`source` が `room` でないとき）                                                                                  | `routes/playerProfileRoutes.ts`、`adapters/account/playerProfile.ts`    |
| `/api/players/<ID>/game-ratings`、`/api/players/<ID>/tournament-wins`、`/api/players/<ID>/matches`、`/api/players/<ID>/supporter-badge` | `routes/playerProfileRoutes.ts`、`adapters/payments/supporterBadges.ts` |
| `/api/avatars/<ID>`                                                                                                                     | `routes/accountAvatars.ts`                                              |

前日に旧版の本番のコミットを確認します。`f282d2d8` から変わっていれば、一覧にある入口とそこから呼ばれる処理を読み直し、許す差分の範囲も確認します。必要なら一覧、根拠のコミット、Worker の判定と試験を更新します。

## 版を作る

オーナーは先に本番の画面と realtime の Worker を作ります。オーナーだけが使う 32 字以上のランダムな合言葉を用意します。初回だけ `apps/gate` で門番の Worker を作ります。route とカスタムドメインの設定を空にしたまま作ります。`GATE_OWNER_KEY` は必ず持つ秘密として宣言しているため、`cf` は秘密なしでは Worker を作りません。[新しい Worker に秘密を渡す](deploy.md#新しい-worker-に秘密を渡す)の手順で、合言葉を初回の `cf deploy` に渡します。

```sh
secrets=$(tb_secrets GATE_OWNER_KEY)
print -rn -- "$secrets" | GATE_STAGE=maintenance bun run cf deploy --mode production --dry-run --secrets-file /dev/stdin
print -rn -- "$secrets" | GATE_STAGE=maintenance bun run cf deploy --mode production --secrets-file /dev/stdin
unset secrets
```

`--dry-run` の表で `GATE_OWNER_KEY` が `Secret` として出ていて、ほかの名前がないことを確かめてから、2 行目を流します。

合言葉を置き直すときは、合言葉をクリップボードに入れ、`apps/gate` で次を実行します。使い終えたらクリップボードを消します。合言葉を置き直すと、それまでに渡した Cookie は使えなくなります。

```sh
pbpaste | bun run cf workers secrets update GATE_OWNER_KEY --worker tetraboard-prod-gate --type secret_text
```

前日に `apps/gate` で 3 つの版を上げます。3 つの版を作ったあとは、切り替えが終わるまで `GATE_OWNER_KEY` を置き直したり消したりしません。最後に上げた版は `maintenance` なので、段階 1 や 2 の間に秘密を触ると、それをもとにした版が 100% になり、予定より早くメンテナンスになります。合言葉を置き直したときは、3 つの版を作り直します。`GATE_UNTIL` を表示する場合は、環境変数に 40 字以内の文を入れてから実行します。版ごとの ID と対応する段階を作業記録に控えます。

```sh
GATE_STAGE=stage1 bun run cf workers versions create --mode production
GATE_STAGE=stage2 bun run cf workers versions create --mode production
GATE_STAGE=maintenance bun run cf workers versions create --mode production
```

## 段階を切り替える

当日は Cloudflare のダッシュボードで、`tetraboard.net/*` の Workers Route を `tetraboard-prod-gate` に張ります。先に段階 1 の版を選びます。段階を進めるときも戻すときも、[前の版に戻す手順](deploy.md#前の版に戻す)と同じ操作で、使う版を 100% にします。

```sh
bun run cf workers deployments create --worker tetraboard-prod-gate --strategy percentage --versions '[{"version_id":"<使う版の ID>","percentage":100}]'
curl -sI https://tetraboard.net/ | grep -i x-tetraboard-gate
```

新版へ付け替えたあと、戻さないと決めたら（[切り替えの手順](cutover.md#手順)の 12）、門番の版を `maintenance` にしておきます。route は門番から外れていますが、D1 を戻すときに route を門番に向けて版を替え忘れても、旧版の画面が出ないようにするためです。

新版へ付け替えるまでは、公開の `/ws/*` route も門番を通る状態にしておけば、オーナーの確認時は門番から realtime の service binding を使えます。

## オーナーが付け替え前に新版を確かめる

1. 段階 2 またはメンテナンスで、本番の `/_gate/owner` を HTTPS で開き、フォームに合言葉を入れます。同じブラウザは 3 時間、新版へ通ります。`/ws/*` は realtime、ほかは画面の Worker が答えます。
2. [切り替えの手順](cutover.md#手順)に沿ってログインと表示を確かめます。
3. `/_gate/owner/leave` を開いて「確認を終える」を押します。ブラウザの門番の Cookie が消えます。

合言葉の secret は、付け替えのあと戻さないと決めたとき（[切り替えの手順](cutover.md#手順)の 12）に、ダッシュボードで消します。D1 を戻すときに開ける前の新版を確かめたいときは、新しい値で置き直し、サイトを開けたら消します（[D1 のバックアップと戻し方](d1-backup.md#サイトを開ける)）。秘密を置いたり消したりすると、最後に上げた版をもとにした新しい版ができて 100% に切り替わります。今動いている版とは限りません。前に控えた版の ID には古い合言葉が残っているので、消したあとはその ID に切り替えず、今の版を使います。消したままでは `versions create` で新しい版を上げられないので、上げるときは先に置き直します。
