# tetraboard.net の切り替え

2027 年 3 月末に tetraboard.net を旧版から新版へ一度に切り替える。判断と理由は [ADR 0086](adr/0086-production-and-cutover.md) と [ADR 0028](adr/0028-legacy-data-migration.md) にある。データの移し方は [旧版からのデータ移行](legacy-migration.md) にある。事業の数字はこの文書に書かず、件数はリポジトリの外の作業記録に残す。

## 役割

- **オーナー**。Cloudflare のダッシュボード、ゾーン、GitHub の設定、OAuth のアプリを扱う。秘密と旧版の D1 の読み取りトークンを持つ。
- **作業者**。移行の道具を流し、検算を読み、動作を確かめる。オーナーと同じ人でもよい。

## 前提

- 戦績・棋譜・レートの移行の道具（TB-94）。書き出しは、アカウントの書き出しと同じく表ごとに決まった順（主キーなど）で並べ、2 回の書き出しを `diff` で比べられる形にする（手順 6、8、11）。
- 新版の [D1 のバックアップと戻し方](d1-backup.md)。
- 切り替え前のセキュリティ点検（TB-103）。
- [門番の Worker](gatekeeper.md)（TB-115、[ADR 0096](adr/0096-gatekeeper.md)）。段階 2 の許可の一覧と、付け替え前にオーナーが新版を確かめる入口を持つ。
- 本番の設定（`production` の mode の D1 の ID と route）とデプロイの workflow（ADR 0086 の決定 1、2、4）。
- 画面の Worker が `http:` の要求を `https:` へ 308 で転送すること（ADR 0086 の決定 4）。
- 旧版の Cookie の付け替えと「戻す判断の期間の終わり」の設定（ADR 0028 の決定 7）。設定の入れ方と確かめ方は「[旧版のゲストの Cookie](#旧版のゲストの-cookie)」にある。
- 旧版の URL の転送。棋譜の `/matches/<旧 ID>` と `/account/matches/<旧 ID>` は [ADR 0047](adr/0047-match-replay.md)、ほかは [ADR 0088](adr/0088-search-and-legacy-urls.md) と [ADR 0204](adr/0204-remaining-legacy-urls.md)。プレイヤーの `/players/<公開参照 UUID>` の対応（`legacy_profile_ids`）は TB-94 の道具が入れる。
  - ランキングの旧 URL `/games/<ゲーム>?lobbyTab=rankings` は、レート戦を開いたゲームだけ `/games/<ゲーム>/ranking` へ 301 で転送する（[ADR 0122](adr/0122-rating-display.md)）。
- 利用規約とプライバシーポリシーのページ（TB-78）。旧版の `/terms` と `/privacy` を同じ URL のまま新版が答える（ADR 0088）。

## 前もってする準備

| 時期                           | 担当                 | すること                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | かかる時間の見込み |
| ------------------------------ | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| 3 か月前（1 月 8 日まで）      | 【オーナー】         | 旧版の Web Analytics の保存の期間を確かめ、週ごとの数を控える日を決める（[旧版の数を控える](legacy-numbers.md#web-analytics)）。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 15 分              |
| 2 か月前（2027 年 2 月末まで） | 【オーナー】         | 旧版の D1 の表を変える変更を止める（ADR 0028 の決定 12）。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | —                  |
| 1 か月前                       | 【オーナー】         | 本番の資源を作る。下の「本番の資源」を参照する。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 30 分              |
| 1 か月前                       | 【オーナー】         | 本番の Worker を作る。下の「本番の Worker」を参照する。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 1 時間             |
| 1 か月前                       | 【オーナー】         | ログインを設定する。下の「ログイン」を参照する。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 30 分              |
| 1 か月前                       | 【オーナー】         | TB-103 で残った項目を確認する。下の「守りの確認」を参照する。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | —                  |
| 1 か月前                       | 【オーナー】         | Stripe の本番モードで月と年の Price を作る。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                  |
| 1 か月前                       | 【オーナー】         | Stripe の本番モードで制限付きキーを作る。[決済の手順](deploy.md#premium-の決済stripe)を参照する。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | —                  |
| 2 週間前                       | 【作業者・オーナー】 | [全体のリハーサル](legacy-migration.md#リハーサル)の 3 回目を行う。この手順書で当日の流れをたどり、空の `tetraboard-prod` に入れて時間を測る。読み取り元の D1 の指紋がない書き出しは本番に投入できないので、前の作業ディレクトリを使い回さず、書き出しからやり直す。終わったら D1 を作り直し、本番公開前の `tetraboard-prod-images` は中身を空にしてから削除し、同じ名前の非公開バケットを作り直す。作り直したバケットに公開の URL とカスタムドメインがなく、`avatars/` の下が空であることを確かめる。新しい ID を Environment `production` の `D1_DATABASE_ID` と手元の設定に入れ直し、マイグレーションを当てて空に戻す。 | 半日               |
| 2 週間前                       | 【オーナー・作業者】 | 本番の門番ができたら、オーナーが合言葉の Cookie で門番を通して新版を開き、HTML の応答の `Content-Encoding` が 1 つだけで、本文が壊れていないことを br・gzip・圧縮なしで確かめる。`Accept-Encoding: gzip` だけの要求で `Content-Encoding: gzip` が返ることも見る（[ADR 0110](adr/0110-no-transform-html.md)）。ステージングには門番がないので、ここで初めて確かめる。                                                                                                                                                                                                                                                       | 15 分              |
| 1 週間前                       | 【作業者】           | `http://next.tetraboard.net/` が同じパスとクエリのまま `https://next.tetraboard.net/` へ 308 で転送されることを確かめる。ステージングと本番の画面の Worker は同じコードなので、付け替えのあとの `http://tetraboard.net` の転送を前もって確かめられる。                                                                                                                                                                                                                                                                                                                                                                     | 5 分               |
| 1 週間前                       | 【オーナー】         | 日時、深夜の読み取り専用の時間（最長 3 時間）、利用者に見える違い（ADR 0028 の決定 9）、T に終わっていない対局と T のあとの操作は移らないことを、旧版のお知らせと SNS で告知する。四人将棋の撃破数と完全優勝は、旧版が数えていなかった過去の局も棋譜から数えるので、数が増える人が出ることも書く（ADR 0176）。文言はリポジトリの外に置く。                                                                                                                                                                                                                                                                                 | —                  |
| 1 週間前                       | 【オーナー・作業者】 | 切り替えの日にどのゲームのレート戦を開いて始めるかを、作業者がオーナーに確かめる。開くゲームの一覧（`packages/rating/src/public.ts` の `ratedOpenGames`）は本番とステージングで共通の 1 つなので、違えば作業者が一覧を合わせる PR を出し、前日の確かめまでに `main` に入れる。                                                                                                                                                                                                                                                                                                                                             | —                  |
| 1 週間前                       | 【オーナー・作業者】 | オーナーの許可を得て、旧版の D1 に週ごとの遊んだ人と対局を数える SELECT を流し、結果を非公開の場所に控える（[旧版の数を控える](legacy-numbers.md#旧版の-d1)の 1 回目）。                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 30 分              |
| 前日                           | 【作業者】           | 本番の Worker が最新の `main` で、ステージングでも最新の `main` が動くことを確かめる。門番の 3 つの段階の版（[門番の手順](gatekeeper.md)に沿って段階 2 の許可の一覧も確認）、`cf auth login`、リポジトリの外の作業ディレクトリと BOT の一覧を確かめる。旧版の決済（Premium）が凍結中のままであることを確かめる（段階 2 では決済の通知の入口も断る）。                                                                                                                                                                                                                                                                      | —                  |
| 前日                           | 【オーナー】         | 旧版の Web Analytics の週ごとの訪問とページビューを、Host で絞って非公開の場所に控える（[旧版の数を控える](legacy-numbers.md#web-analytics)）。                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 30 分              |
| 受付を開く前                   | 【オーナー】         | Webhook を `https://tetraboard.net/api/stripe/webhook`、API の版を `2026-12-16.endive` にして、[決済の手順](deploy.md#premium-の決済stripe)の 14 種の出来事を選ぶ。                                                                                                                                                                                                                                                                                                                                                                                                                                                        | —                  |
| 受付を開く前                   | 【オーナー】         | カスタマーポータルと Smart Retries を[決済の手順](deploy.md#premium-の決済stripe)に沿って設定する。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | —                  |
| 受付を開く前                   | 【オーナー】         | [決済の手順](deploy.md#premium-の決済stripe)に沿って `tetraboard-prod-web` に 4 つの秘密を置く。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | —                  |
| 受付を開く前                   | 【オーナー】         | 特定商取引法に基づく表記と利用規約・プライバシーポリシーの追記を公開してから、PR で本番の `premiumCheckout` を `open` にする。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | —                  |

### 本番の資源

1. 【オーナー】`cf d1 create --name tetraboard-prod --primary-location-hint apac` で D1 を作る。置き場所は作ったあとに変えられないので、`cf d1 get <ID>` の `running_in_region` が `APAC` であることを確かめて ID を控え、違えば何も入れないうちに消して作り直す。リハーサルのあとや[戻し方](#戻し方)の A・B で D1 を作り直すときも、同じヒントで作り、同じように確かめる。非公開の R2 バケット `tetraboard-prod-images` も作る。
   本番の画像の受付（`AVATAR_UPLOADS`）は閉じて始める。
   - 【作業者】開くときは `packages/deploy-env/index.ts` の本番の `avatarUploads` を `"open"` にする PR を出し、`apps/web/src/deploy-env.test.ts` の期待も直す。
   - 【オーナー】プライバシーポリシー（TB-78）の公開と同時か、公開後にマージする。【作業者】本番へのデプロイ後、マイページで画像を選べることを確かめる。
   - 【オーナー】すぐ止めるときは、デプロイを待たず管理画面の「画像」で受付を止める（`image_switch`）。【作業者】本番の設定を閉じた状態に戻すときは `avatarUploads` を `"closed"` に戻す PR を出す。
   - 【作業者】本番のカバー画像の受付（`COVER_UPLOADS`）も閉じて始める。開くときは、アイコンと同じく `packages/deploy-env/index.ts` の本番の `coverUploads` を `"open"` にし、`apps/web/src/deploy-env.test.ts` の期待も直す PR を出す。
   - 【作業者】同じ PR で `apps/web/src/lib/premium/perks.ts` のカバー画像の特典を `ready: true` にする。Premium の申し込みのページの特典の一覧に出ているのに上げられない間も、上げられるのに一覧に出ない間も作らない。
   - 【オーナー】本番で開く前に、ステージングで iPhone の Safari の一通り（アイコンとカバー画像を選んで位置を合わせ、保存し、プレイヤーページとマイページに出る）と、運営の取り外し（通報からアイコンを戻す、カバー画像を外す）を試す。アイコンの受付（`AVATAR_UPLOADS`）を開く前にも同じことを試す。
   - 【オーナー】旧版のアカウントで旧版のバケットを読み取るだけのトークン、新版のアカウントで `tetraboard-prod-images` に書き込むだけのトークンを用意する。トークンの値は手元の環境変数で渡す。リハーサルで旧版の本番画像を読むときは、そのたびにオーナーの許可を得る。
2. 【オーナー】Environment `production` を作り、ブランチを `main` に絞る。Required reviewers にオーナーを指定する。
3. 【オーナー】本番の API トークンは本番のアカウントの Workers Scripts と D1 の編集だけを許す。旧版の D1 を読むトークンは旧版のアカウントの D1 の読み取りだけを許す。Environment の Secrets に本番の `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID`、Variables に `D1_DATABASE_ID` を置く。値はリポジトリにも PR にも書かない。

### 本番の Worker

1. 【オーナー】手元の環境変数 `D1_DATABASE_ID` に本番の D1 の ID を設定する。リポジトリのルートから `apps/web/node_modules/.bin/cf d1 migrations apply "$D1_DATABASE_ID" --dir apps/web/migrations` を流す。
2. 【オーナー】`apps/realtime` で `bun run cf deploy --mode production --dry-run` を流す。Worker 名、D1 の参照先、route がないことを確かめる。`bun run cf deploy --mode production` で realtime を上げ、`GameRoom`、`StartSwitch`、`MatchQueue` を作る。初めて作るときは、[新しい Worker に秘密を渡す](deploy.md#新しい-worker-に秘密を渡す)の手順で `START_SWITCH_KEY` を初回の `cf deploy` に渡す（dry-run も同じ形で流す）。
3. 【オーナー】R2 バケット `tetraboard-prod-images` があることを確かめる。`apps/web` で `bun run build --mode production` を流し、[前の版の素材](deploy.md#本番の画面のビルドと前の版の素材)のスクリプトを流す（このときは旧版なので警告が出て、そのまま続く）。`bun run cf deploy --prebuilt --mode production --dry-run` で Worker 名、D1 の参照先、route がないことを確かめる。`bun run cf deploy --prebuilt --mode production` で画面を上げる。初めて作るときは、[新しい Worker に秘密を渡す](deploy.md#新しい-worker-に秘密を渡す)の手順で、ログインの秘密と `ADMIN_ACCOUNT_IDS` を初回の `cf deploy` に渡す（dry-run も同じ形で流す）。
4. 【オーナー】dry run の表示に出ない設定は、[ステージングの初回の準備](deploy.md#初回の準備オーナー)と同じように Build Output を開いて確かめる。ダッシュボードで `tetraboard.net` の DNS と Workers Routes が変わっていないことも確かめる。
5. 【オーナー】ログの設定と見張り。手順 2・3 の `cf deploy` で `observability` が当たる（CI の `versions create` では当たらない）。Build Output の `worker.config.json` の `observability` で、自動の記録が切れていることを確かめる。【作業者】見張りはここでは付け替えない。ステージングに残してリハーサルも見張り、[当日の手順](#手順)の 1 の前に付け替える。

### ログイン

1. 【オーナー】新版の OAuth アプリに `https://tetraboard.net/api/auth/callback/google`、`https://tetraboard.net/api/auth/callback/x`、`https://tetraboard.net/api/auth/callback/discord` を足す。旧版のアプリと callback は切り戻しに使うため残す。X は呼ぶたびに費用がかかるため、残高を確かめる。
2. 【オーナー】ログインの秘密は、[本番の Worker](#本番の-worker) の手順 3 で画面を初めて作るときに渡してある。値を変えるときは、[ログインの設定](deploy.md#ログインの設定)と同じように、リポジトリのルートから `pbpaste | apps/web/node_modules/.bin/cf workers secrets update <名前> --worker tetraboard-prod-web --type secret_text` を流す。秘密は `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`X_CLIENT_ID`、`X_CLIENT_SECRET`、`DISCORD_CLIENT_ID`、`DISCORD_CLIENT_SECRET`、`ADMIN_ACCOUNT_IDS`。

### 守りの確認

1. 【オーナー】`tetraboard.net` ゾーンの **SSL/TLS → Edge Certificates** で、HSTS が無効であることを確かめる。HSTS は新版の画面の Worker が付けるので、ゾーンでは付けない（[ADR 0094](adr/0094-security-headers.md) の決定 3）。有効なら無効にする。旧版はゾーンの HSTS に頼っていないので、切り替えの前のいつ切ってもよい。有効だった場合は、max-age とサブドメインを含むかをリポジトリの外に控える（ブラウザはその間覚えている）。サブドメインを含んでいた場合は、`next.tetraboard.net` と `dev.tetraboard.net` も HTTPS だけで動くことを確かめる。
2. 【オーナー】**My Profile → API Tokens** またはアカウントの API トークンの画面で、Environment `staging` と `production` の `CLOUDFLARE_API_TOKEN` の権限を確かめる。Workers Scripts と D1 の編集だけで、ゾーン、DNS、ほかのアカウントへの権限がないことを確かめる。期限と、IP の制限があればそれもリポジトリの外に控える。旧版の D1 のトークンは旧版のアカウントの D1 の読み取りだけであることを確かめる。

## 当日の手順

T は門番を段階 2 にした時刻で、読み取り専用の始まりとする。書き出しの時刻にもこの T を使う。読み取り専用が 3 時間に収まらない見込みになったら、付け替えずに [戻し方](#戻し方)の A を行う。検算が失敗して時間内に直せない場合も同じとする。

### 旧版の D1 への書き込みを止める

段階 2 の目的は、T のあとに旧版の D1 へ書き込まれないことである（ADR 0086 の決定 3）。旧版の D1 に書き込む経路ごとに、止め方と、止まったことの確かめ方を決めておく。

| 経路                                                            | 止め方                                                                                                                                                                         | 止まったことの確かめ方                                                                                                              |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| 利用者の要求（GET の OAuth のコールバックを含む）               | 段階 2 の門番は、書き込まないと確かめた入口（許可の一覧）だけを旧版へ通す。OAuth のコールバック、ゲストの引き継ぎ、WebSocket の昇格は断る。段階 1 で新しいログインの開始も断る | 手順 3 で、断る入口の代表に要求を送り、503 が返ることを確かめる                                                                     |
| ルームの Durable Object（Alarm、段階 2 の前に張った WebSocket） | 門番では止められない。段階 1 のあいだに対局を終わらせ、T の時点で対局中のルームがないようにする。T に終わっていない対局は移さない（告知に入れる）                              | 手順 2 で `room_index` と席の台帳を SELECT で確かめる。書き出しのあとに書かれた行は、手順 6、8、11 と 30 日後の比べ合わせで見つける |
| 旧版の定期処理（毎時 0 分 UTC）                                 | 止めない（ADR 0086 の決定 3）。書き出しを毎時 0 分にかけない                                                                                                                   | 手順 6、8、11 の比べ合わせ。下の「許す違い」のほかに違いがないこと                                                                  |

DO の中の保存待ち（終局した対局の棋譜など）は D1 からは見えない。旧版は失敗した保存を 5 秒ごとに再試行するので、D1 が動いていれば、終局から 1 分以内に D1 に入る。

移すのは、最後に使った書き出し（`<dir A>`）に入った行である。そのあとの比べ合わせで見つかった行は移さず、オーナーが行ごとに「[切り替えのあとに足すとき](legacy-migration.md#切り替えのあとに足すとき)」の手順で足すかを決める。

### 比べ合わせで許す違い

手順 6、8、11 と 30 日後の比べ合わせでは、次の違いを数えない。これ以外の違いは、書き出しのあとの書き込みとして控える。

- 書き出しの時刻で期限切れの資格（`guest_sessions` など）の行が消えている。旧版の定期処理（毎時 0 分 UTC）が消す。
- `guest_sessions` の行で、`expires_at_ms` だけが延びている。旧版は、本人を確かめる GET（段階 2 の許可の一覧に入る画面や自分の情報を読む API）でも、ゲストの資格の期限を 180 日に延ばして D1 に書く。移すのは `<dir A>` の値とし、ずれは数時間で害がない。本人を確かめる入口をすべて断ると、段階 2 で旧版を読めるのがログインしていない画面だけになるので、断らずにこの違いを許す。
- `session` の行で、`expiresAt` と `updatedAt` だけが延びている。移すのは `<dir A>` の値とする。
- `guest_sessions` の行で、`registered_at_ms` だけが入っている。移すのは `<dir A>` の値とする。

### 手順

前日か当日、手順 1 の前に、【作業者】[本番への付け替え](monitoring.md#本番への付け替え)の手順で見張りを本番へ付け替える（見張りはアカウントで 5 つまでで、ステージングと共有する）。このあとに D1 を作り直したとき（手順 7、[戻し方](#戻し方)の A・B）は、見張り 6 の D1 の ID も替える。

1. 【オーナー】T の 2 時間前に、門番を段階 1 で上げて `tetraboard.net/*` に張る（操作は 10 分）。新しいルームの作成、ルームへの参加、レート戦の待機、ログインの開始、退会の確定が断られることを確かめる。旧版のトップに[お知らせの帯](gatekeeper.md#段階と応答)が出ていることも確かめる。本物の旧版の応答に圧縮の印が残ると帯は付かない。帯が出ていなくても旧版はそのまま動くので、切り替えは止めず、前もって出しておいた旧版のお知らせだけで進める。進行中の対局が終わり、旧版の定期処理（毎時 0 分 UTC）が退会の外部の解除を終えるのを待つ。
2. 【作業者】T の 15 分前に、旧版の D1 の読み取りトークンを使い、`bun run legacy-migration precheck --work <dir>` で次を確かめる。接続先と環境変数は [移行の道具](legacy-migration.md#移行の道具)を参照する。件数は `reports/precheck.json` に出る。
   - `room_index` に、`closed = 0 AND status = 'playing'` のルームがない。人間が全員抜けて CPU だけで続くレート戦も終局まで待つ。旧版の状態は `waiting` と `playing` の 2 つ。待機中（`waiting`）のルームは対局が始まっておらず移すものがないので待たない。`account_room_seats` に席が残っていない。
   - 保存待ち（`match_participant_accounts` の `pending`、`elo_rating_pending`、`skill_rating_pending`）と退会の未完了がない。
   - 残っていれば待つ。予定の T になっても対局中のルームが残っていれば、そのまま T に進み、その対局は移さない（告知のとおり）。保存待ちや退会の未完了が残っていれば、T を遅らせる。
   - 待っても消えない数（`review`）のうち、閉じていない対局中以外のルーム、プロフィール、大会の項目は「リハーサルで確かめる（変換で止まるか除かれる見込み）」で知らせる。0 でない項目はリハーサルで確かめた数と比べ、違えばオーナーに知らせる。棋譜の最大の長さは `review.size` に出る。リハーサルで、最大 × 5 が数 MB を超える表は書き出しの 1 ページの行数をさらに減らす。
3. 【オーナー】T を、書き出し（手順 5）が次の毎時 0 分 UTC より前に終わる時刻に置く（例: 毎時 5 分）。門番を段階 2 に上げる（5 分）。時刻 T を控える。
   - 【作業者】断る入口の代表（`POST` の API、`GET /api/auth/callback/google`、`/api/rooms/<番号>/ws` への WebSocket の昇格）に要求を送り、門番が 503 を返すことを確かめる。トップページの GET は旧版の画面が返る。
4. 【作業者】T から 1 分待つ（DO の保存待ちが D1 に入りきるのを待つ）。[D1 のバックアップ](#d1-のバックアップ)に沿って、新版の D1 の Time Travel のブックマークを控え、書き出しを取る。
5. 【作業者】書き出しをする。`bun run legacy-migration export --exported-at <T の ISO 8601> --work <dir A>`。接続先と環境変数は [移行の道具](legacy-migration.md#移行の道具)を参照する。アカウント、対局、レート、大会の表をまとめて書き出す。
   - 【オーナー】作業ディレクトリ（`--work`）は、Mac のパスワード付きの暗号化したディスクイメージの中に置く。リポジトリ、クラウドの共有の置き場所、チャットには置かない。中身を PR、チャット、課題に貼らない。
   - 【オーナー】本番の分は、切り替えから 30 日後の比べ合わせが済んだその日に消す。本番のデータを使ったリハーサルの分は、確かめが終わったその日に消す。作り物だけの作業ディレクトリはこの決まりの外とする。
6. 【作業者】すぐに、同じ `--exported-at` で別の作業ディレクトリ（`<dir B>`）にもう一度書き出し、`export/` の表ごとのファイルが同じことを `diff` で確かめる。違いがあれば、違う行を控える。
   - 違いが「[許す違い](#比べ合わせで許す違い)」だけなら、そのまま進む。
   - それ以外の違いは、DO などが書き出しのあとに書いたものである。時間に余裕があれば、少し待って手順 5 から新しい作業ディレクトリでやり直し、その書き出しを `<dir A>` とする（`--exported-at` は T のまま）。やり直しは 2 回までとし、なお違いが出れば `<dir A>` で進め、違う行をオーナーに渡す。
7. 【作業者】`<dir A>` で、変換、投入、検算をする。アカウントの段を先に流す。棋譜とレートの段が移したアカウントと記録だけのアカウントを参照するためである。
   - アカウントの段は `bun run legacy-migration` に次の指定を続け、すべてに `--work <dir A>` を付ける。所要時間の目安は [予行演習の記録](#予行演習の記録)を参照する（束と読み取りをまとめる前の作り物の 30,000 件で、投入と検算を合わせて約 31 分。まとめたあとは下の対局を含む予行演習の比で見直す）。書き出しを含む全体の見込みは 3 回目のリハーサルで控える。
     1. `convert --bots <file>`
     2. `load --apply --database <ID> --database-name tetraboard-prod --remote --yes --require-empty`
     3. `verify --database <ID> --database-name tetraboard-prod --remote`
   - 投入先は 3 回目のリハーサルの後に作り直した空の D1 とする。リハーサルのログイン確認にはステージングを使う。本番で投入前に試した行があれば消すか D1 を作り直す。
   - アカウントの検算が通ったら、[画像の段](legacy-migration.md#画像の段)を同じ `--work <dir A>` で流す。コピー時は旧版の読み取りを `LEGACY_R2_TOKEN`、新版の書き込みを `AVATAR_R2_WRITE_TOKEN` に渡す。新版の既存オブジェクトの確認と、検算・適用なしの突き合わせには `cf` の通常の読み取り権限を使う。
     1. `export-avatars`
     2. `convert-avatars`
     3. `copy-avatars --bucket tetraboard-prod-images --remote`
     4. `load-avatars --apply --database <ID> --database-name tetraboard-prod --remote --yes`
     5. `verify-avatars --bucket tetraboard-prod-images --database <ID> --database-name tetraboard-prod --remote`
     6. `reconcile-images --bucket tetraboard-prod-images --database <ID> --database-name tetraboard-prod --remote`。結果を作業記録で見て、修正が要るときは[突き合わせの手順](d1-backup.md#プロフィール画像を-r2-と突き合わせる)に従う。
   - 対局の段では `bun run legacy-migration convert-matches --work <dir A> --bots <file>` で変換する。大会の重なりについてオーナーが選んだ内容は `--tournament-choices <file>` で渡す。入力の書き方は [対局とレート](legacy-migration.md#対局とレート) を参照する。続けて、同じ `--work <dir A>` を付けて次を流す。レートの食い違いには、リハーサルで受け入れると決めてリポジトリの外に置いた対局 ID の一覧を、両方のコマンドに `--accept-rating-mismatch <file>` で渡す。一覧にない食い違いが出たら止まる。
     1. `load --stage matches --apply --database <ID> --database-name tetraboard-prod --remote --yes --require-empty`
     2. `verify --stage matches --database <ID> --database-name tetraboard-prod --remote`
   - 対局の段の当日の見込みは、`cf` の呼び出しの数 × 1 回の時間（[予行演習の記録](#予行演習の記録)で約 1.5〜2 秒）で見積もる。投入の呼び出しの数は、棋譜のバイト数の合計を 1 束に入る量（macOS で約 540 KB）で割った数に、ほかの表の束と投入前の読み取りの束を足したもの。検算は読み取りの束の数で決まる。事前チェックで分かる本番の対局の件数と棋譜のバイト数を入れて計算し、リポジトリの外の作業記録に控える。3 回目に当日と同じ接続方法で測って見直す。
8. 【作業者】付け替えの直前に、手順 6 と同じように `<dir C>` へ書き出し、`<dir A>` と比べる。「[許す違い](#比べ合わせで許す違い)」のほかの違う行を控えてオーナーに渡す。付け替えは遅らせない。
   - 【オーナー】検算が通ったら、[合言葉のフォーム](gatekeeper.md#オーナーが付け替え前に新版を確かめる)で新版に入る。「[切り替えのあとに確かめること](#切り替えのあとに確かめること)」のログインと表示を、付け替え前に確認する。Google・Discord・X の各手段で `GET /api/session` の `account.id` を旧版と照合する。新しいアカウントができたら消し、照合の結果を付け替えの判断に使う。確認後は `/_gate/owner/leave` を開いて確認を終え、門番の Cookie を消す。
9. 【オーナー】検算がすべて通ったら付け替える（5 分）。realtime の `tetraboard.net/ws/*` の route がまだなければ当てる。Workers Routes で `tetraboard.net/*` の Worker を門番から `tetraboard-prod-web` に変える。付け替えた時刻を S として控える。画面の Worker の「戻す判断の期間の終わり」（秘密 `ROLLBACK_WINDOW_ENDS_AT`）に S + 2 時間 30 分を入れる（ADR 0086 の決定 5。戻すと決める期限 S + 2 時間より 30 分あとにする）。入れ方と確かめ方は「[旧版のゲストの Cookie](#旧版のゲストの-cookie)」にある。
   - ここから本番のデプロイに [ADR 0140](adr/0140-realtime-deploy-skip-and-delay.md) の決定 3 が効く（[ADR 0158](adr/0158-no-wait-before-launch.md)、[デプロイとマイグレーション](deploy.md#デプロイとマイグレーション)）。
10. 【作業者・オーナー】[切り替えのあとに確かめること](#切り替えのあとに確かめること)をすべて通す（作業は 30 分を目安とし、定期処理は次の毎時 23 分を待つ）。
11. 【作業者・オーナー】S から S + 2 時間まで、Workers のログのエラー、ログイン、対局を見て、戻すかどうかを S + 2 時間までに決める。S + 2 時間に、手順 8 と同じ書き出しの比べ合わせをもう一度する（旧版の DO が遅れて書いた行を見つける）。許す違いも手順 8 と同じ。
12. 【オーナー・作業者】戻さないと決めたら、S + 2 時間 30 分を過ぎてから、旧版の Cookie が消され始めたことを「[旧版のゲストの Cookie](#旧版のゲストの-cookie)」の `curl` で確かめる。`production` の mode の設定に route を足す PR を出し、`cf deploy --mode production --dry-run` の結果をダッシュボードと見比べる（ADR 0086 の決定 4）。手順 6、8、11 で控えた行を足すかどうかをオーナーが決める。【オーナー】[門番の「段階を切り替える」](gatekeeper.md#段階を切り替える)の操作で門番の版を `maintenance` にし、最後に上げた版も `maintenance` であることを確かめてから、`GATE_OWNER_KEY` をダッシュボードで消す（消すと最後に上げた版をもとにした版が 100% になる）。D1 を戻すときに route を門番に向けて版を替え忘れても、旧版の画面が出ないようにするためである。合言葉を D1 を戻すときに使うなら、[D1 のバックアップと戻し方](d1-backup.md#サイトを開ける)の手順で置き直す。

## D1 のバックアップ

- 【作業者】投入前に `cf d1 time-travel get-bookmark <D1 の ID>` で新版の D1 のブックマークを控える。
- 【オーナー】戻すときは `cf d1 time-travel restore <D1 の ID> --bookmark <控え>` を使う。
- 【作業者】投入前に、危ない作業の前の書き出しを取る。[危ない作業の前に書き出す](d1-backup.md#2-危ない作業の前に書き出す)の手順を使う。

## 切り替えのあとに確かめること

- [ ] 【作業者】旧版の `/api/avatars/<UUID>` と `/api/avatars/<プリセット ID>` が 301 を返し、移した画像とプリセットが転送先で表示されることを確かめる。移せなかった UUID は転送先で 404 になる。
- [ ] 【オーナー】Google・Discord・X で新版にログインする。付け替え前に 3 手段とも確かめた場合は、付け替え後は 1 手段でよい。各手段で `GET /api/session` の `account.id` が旧版と同じ内部 ID であることを確かめる。旧版で持っていない手段はリハーサルと同じ協力者に確かめてもらう。新しいアカウントが 1 つでもできたら、戻すかどうかの判断に入れる。
- [ ] 【作業者】旧版のゲストの Cookie を持つブラウザで開き、同じゲストに入る。
- [ ] 【作業者】移したアカウントの表示名、@ID、アイコン、マイページの戦績とレート、公開プレイヤーページが出る。
- [ ] 【作業者】新しいゲストでルームを作り、CPU と 1 局指して棋譜を開く。`/ws/*` を通ることを確かめる。2 つのブラウザで人間同士の対局も 1 局行う。
- [ ] 【作業者】CPU の補充を含むレート戦を 1 局指し、レートが変わる。
- [ ] 【作業者】旧版の `/matches/<旧 ID>` と `/account/matches/<旧 ID>` が新版の棋譜へ 301 で転送される。`/players/<公開参照 UUID>` と `/users/@<ID>` が開く。`www.tetraboard.net` が `https://tetraboard.net` へ転送される。`http://tetraboard.net` は同じパスとクエリのまま 308 で転送され、転送先に `Strict-Transport-Security: max-age=86400` が 1 つだけ付く（ゾーンの HSTS が切れている）。
- [ ] 【作業者】`profiles`、`handle_history`、`legacy_profile_ids` の検算が通っている（[アカウントの検算](legacy-migration.md#アカウントの検算)）。旧版で @ID を持っていた人、持っていなかった人、統合したゲストの `/players/<公開参照 UUID>` を 1 件ずつ開き、今のプレイヤーページへ 1 回で転送される。@ID を持っていた人（統合したゲストは統合先）は旧版と同じ @ID の `/users/@<@ID>` へ 302、持っていなかった人は `/users/<内部 ID>` へ 301 になる（[ADR 0088](adr/0088-search-and-legacy-urls.md)）。
- [ ] 【作業者】旧版の `/how-to-play` が `/` へ 301、`/tournaments` が新版の大会の一覧になる。
- [ ] 【作業者】トップに `X-Robots-Tag` がなく、`robots.txt` に `Sitemap: https://tetraboard.net/sitemap.xml` の行が出る。`/sitemap.xml` が開く。
- [ ] 【オーナー】Search Console で `https://tetraboard.net` のプロパティを確かめ、`https://tetraboard.net/sitemap.xml` を送る。数日後に、ページの登録状況と、転送と 404 のエラーを確かめる。
- [ ] 【作業者】本番の見張り A・B・4・6・7 が有効で、しきい値を緩めた SQL で本番の件数を数えていることを確かめた（[本番への付け替え](monitoring.md#本番への付け替え)の 4）。切り替えのあとに鳴り続けていない。
- [ ] 【オーナー】realtime の定期処理（毎時 23 分）が 1 回成功したことを Workers のログで確かめる。
- [ ] 【オーナー】`/admin` を開ける。
- [ ] 【作業者】Chromium と Safari の開発者ツールの console を開いたまま、トップ、ロビー、ルーム、練習、ログイン、設定、プレイヤーページ、`/admin` を開き、CSP の違反が出ないことを確かめる。Cloudflare が差し込むスクリプトは CSP の nonce を付けてくるので、CSP では止まらない（Web Analytics は次の行で確かめる。[ADR 0110](adr/0110-no-transform-html.md)）。門番（[ADR 0096](adr/0096-gatekeeper.md)）が自分で返す画面には nonce がないので、Cloudflare が差し込んだスクリプトが CSP で止まり、違反が出ることがある。門番の画面で出る違反は問題ない。
- [ ] 【作業者】プライバシーポリシーの改定（TB-78）が出たら、`packages/deploy-env` の本番の `usageDataset` に `tetraboard_prod_events` を入れる PR を出し、本番で利用状況の計測を始める（[ADR 0107](adr/0107-usage-measurement.md)）。改定の前には入れない。
- [ ] 【作業者】切り替えから 2 週間後、戻し方 C で直した問題が HTTPS に関わらないことを確かめ、別の PR で HSTS を `max-age=31536000` に延ばす（ADR 0094 の決定 3）。
- [ ] 【作業者】ステージングの `next.tetraboard.net` が動く。
- [ ] 【作業者・オーナー】切り替えのあとの直しで本番の realtime を上げるときは、[realtime のデプロイ](deploy.md#realtime-のデプロイ)に沿って上げる。急がない直しはまとめる。
- [ ] 【作業者】ブラウザーの開発者ツールで、新版のページに `beacon.min.js` の読み込みと `/cdn-cgi/rum` への送信がないことを確かめる。あれば、HTML の応答の `Cache-Control` に `no-transform` が付いているかを見る（[ADR 0110](adr/0110-no-transform-html.md)）。ゾーンの Web Analytics の設定は変えない。

## 反映の直後に確かめること

切り替えのあと、本番の画面を上げるたびに確かめる（[ADR 0213](adr/0213-deploy-version-skew.md)）。

- [ ] 【作業者】上げる前に、本番のトップの HTML が指す `/_app/immutable/entry/start.*.js` の名前を控える。`previous-assets.ts` の表示で、前の版の素材を足したこと（「残した版」が 1 つ以上）を確かめる。警告が出たら理由を読む。切り替えのあとの最初の反映だけは、一覧がないので 0 個でよい。
- [ ] 【作業者】上げてから 2 分たったら、`https://tetraboard.net/_app/releases.json` の先頭の版が `/_app/version.json` と同じで、2 つ以上の版があることを確かめる。控えた前の版の `start.*.js` が 200 で返ることを `curl -sI` で確かめる。
- [ ] 【作業者】上げてから 1 分以内に、Safari（iPhone）と Chromium で練習の画面を新しく開き、盤が出ることを確かめる。出ないときは、数十秒のうちに自動で開き直して出ることを確かめる。
- [ ] 【作業者】上げてから 15 分、Workers Logs の `client_error` で `kind` が `boot` の記録が出ていないことを確かめる。

## 旧版のゲストの Cookie

旧版のゲストは、ブラウザーの `tetraboard-2026.guest` の Cookie だけで本人を確かめていた。画面の Worker は、有効な新版の Cookie がなく、この Cookie があれば、移したセッションを探して新版のセッションに付け替える（ADR 0028 の決定 7、[ADR 0168](adr/0168-legacy-guest-cookie.md)、`apps/web/src/lib/server/account/legacy-guest.ts`）。付け替えるときは古い行に触れないので、同じ Cookie を持つ要求が同時に来ても（ページと API、複数のタブ）、応答が届かなくても、どれも同じゲストに入る。期間が過ぎたら、新版の Cookie と一緒に来た要求で古い行と旧版の Cookie を消す。この処理は切り替えから 180 日で消す。

- **戻す判断の期間の終わり:** 画面の Worker の秘密 `ROLLBACK_WINDOW_ENDS_AT` に、時差を付けた ISO 8601 の時刻（例 `2027-03-28T05:30:00+09:00`）を入れる。この時刻を過ぎると、ADR 0168 の決定 2 の場合に古い行と旧版の Cookie を消す。置いていない間と、読めない値の間は消さない（読めない値ではエラーのログ `rollback_window_invalid` が出る）。この秘密は `cloudflare.config.ts` に宣言しない。宣言すると必ず要る秘密になり、置く前のデプロイが止まるためである。`cf deploy` は宣言していない秘密を残すので、置いたあとのデプロイでは消えない。ステージングには、下のリハーサルで確かめる間だけ置く。
- **入れる（[手順](#手順)の 9）:** 【オーナー】リポジトリのルートから次を流す。最後に上げた版にこの秘密を足した版ができ、そのまま 100% に切り替わる。続けて `apps/web/node_modules/.bin/cf workers secrets list --worker tetraboard-prod-web` に `ROLLBACK_WINDOW_ENDS_AT` が出ることを確かめる。

  ```sh
  printf '%s' '<S + 2 時間 30 分。例 2027-03-28T05:30:00+09:00>' | apps/web/node_modules/.bin/cf workers secrets update ROLLBACK_WINDOW_ENDS_AT --worker tetraboard-prod-web --type secret_text
  ```

- **確かめる:** 【作業者】どの行にも当たらない作り物の Cookie で、応答の `Set-Cookie` を見る。S + 2 時間 30 分より前は `tetraboard-2026.guest=` の行がない。過ぎたあとは `tetraboard-2026.guest=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure` が 1 行ある。

  ```sh
  curl -sI -H "Cookie: tetraboard-2026.guest=$(printf '0%.0s' {1..64})" https://tetraboard.net/ | grep -i '^set-cookie: tetraboard-2026.guest='
  ```

- **戻すとき（[戻し方](#戻し方)の B）:** 【オーナー】`apps/web/node_modules/.bin/cf workers secrets delete ROLLBACK_WINDOW_ENDS_AT --worker tetraboard-prod-web` で消す。やり直しの日に前の時刻が残っていると、付け替えたときから旧版の Cookie を消してしまうためである。
- **リハーサルで確かめる:** 本物の旧版の Cookie とデータは使わない。
  1. 【作業者】[全体のリハーサル](legacy-migration.md#リハーサル)の各回で、手元の D1 に作り物の行を入れて付け替えを確かめる。`apps/web` で `bun run db:migrate` を流す（道具を `load --apply --local` で流した D1 でもよい）。`t=$(openssl rand -hex 32)` で値を作り、`printf '%s' "$t" | shasum -a 256` でハッシュを作る。道具と同じ形の行を入れる。`<UUID>` は道具で入れたゲストの ID でもよく、そのときは 1 行目を省く。`<期限>` は今より後のミリ秒。

     ```sql
     INSERT INTO accounts (id, created_at) VALUES ('<UUID>', <今のミリ秒>);
     INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms, id, device)
     VALUES ('<ハッシュ>', '<UUID>', <期限> - 15552000000, <期限>, 15552000000, lower(hex(randomblob(16))), NULL);
     ```

     `apps/web` で `node_modules/.bin/cf d1 raw 00000000-0000-4000-8000-000000000008 --local --persist-to .cloudflare/state --sql '<上の文>'` で流す。`bun run dev` で開き、開発者ツールで `localhost` に `tetraboard-2026.guest=<t>`（パス `/`）の Cookie を置いて `/account` を読み込み直す。そのゲストの名前と記録が出て、`/api/session` の `account.id` が `<UUID>` になり、`session` の Cookie ができ、`tetraboard-2026.guest` は残る。`sessions` に `<UUID>` の新しい行ができ、古い行は変わらない。手元の `bun run dev` は宣言していない秘密を Worker に渡さないので、消すほうは手元では確かめられない。

  2. 【オーナー・作業者】3 回目のリハーサルの前に、ステージングで秘密の置き方と消すことを確かめる。`tetraboard-staging-web` に過去の時刻（例 `2027-01-01T00:00:00+09:00`）を上の `secrets update` で置き、上の `curl` を `https://next.tetraboard.net/` に向けて削除の行が出ることを見る。そのあと `main` へのマージでステージングのデプロイが 1 回流れてから、もう一度 `curl` で行が出ること（デプロイで秘密が消えないこと）を見る。終わったら上の `secrets delete` を `--worker tetraboard-staging-web` で流し、行が出なくなることを見る。

## ゲストの片付けを入れる

もう入れない、記録のないゲストのアカウントの片付け（[ADR 0157](adr/0157-guest-cleanup.md)）は、切った状態でデプロイする。D1 の `guest_cleanup` に行がない間は動かない。

- **いつ:** 戻し方 B を選べる期間（S + 2 時間）が過ぎ、上の「切り替えのあとに確かめること」が済んでから入れる。切り替えの日の段の間（アカウントの段と対局の段の間）には入れない。
- **入れる前に確かめる:** 【作業者】`SELECT name FROM d1_migrations WHERE name = '0038_guest_cleanup.sql'` が 1 行返る。`SELECT * FROM guest_cleanup` が空か `off` である。realtime の定期処理が 1 回成功し、ログに `guest cleanup: off` が出ている。
- **入れる:** 【オーナー】`since` に新版を開いた時刻（S の Unix 時刻のミリ秒）を入れる。旧版から移したアカウントは、それより前の `created_at` なので対象にならない。

  ```sql
  INSERT INTO guest_cleanup (id, state, since, cursor, updated_at)
  VALUES (1, 'on', <S のミリ秒>, '', <今のミリ秒>)
  ON CONFLICT (id) DO UPDATE SET state = 'on', updated_at = excluded.updated_at;
  ```

  リポジトリのルートから `apps/web/node_modules/.bin/cf d1 query "$D1_DATABASE_ID" --sql '<上の文>'` で流す。入れ直すときも同じ文でよい（`since` とカーソルは変わらない）。

- **入れたあと:** 【作業者】次の毎時 23 分の定期処理のログに `guest accounts deleted: <数>` が出て、Cron が成功していることを確かめる。最初の 180 日は、新版で作って 180 日使われていないゲストがまだいないので、ほぼ 0 が続く。
- **保存の失敗が続くとき:** 【オーナー】見張り 7 が `match_archive_failed` で鳴ったら、保存が直るまで下の文で片付けを止める。保存が直り、見張りが鳴りやんだら、入れる文で入れ直す。
- **止める:** 【オーナー】`UPDATE guest_cleanup SET state = 'off', updated_at = <今のミリ秒> WHERE id = 1` を流す。次の回から何もしない。デプロイは要らない。カーソルは残るので、入れ直すと続きから見る。
- ステージングも同じ文で入れ、同じ文で止める。`since` はステージングで入れる時刻にする。

## 毎週の大会を開く

本番は `packages/deploy-env/index.ts` の `weeklyTournaments` を `"closed"` のままデプロイする。同じ設定で web の特別な回の作成も閉じる。本番の realtime の定期処理のログに `weekly tournaments: closed` が出る。ステージングと手元は開いた状態で使う。

- **いつ:** 対局の段で旧版の大会を移し、「[切り替えのあとに確かめること](#切り替えのあとに確かめること)」が済んでから開く。大会の番号を旧版の続きにするためである。先に作ると旧版の大会の番号とぶつかる。開く PR は、閉じた状態で毎週の大会の作成を入れる PR より先にマージしない。上の条件を満たすまでもマージしない。本番は `main` から手でデプロイするため、先に入っていると旧版の大会を移す前に番号を取る。
- **開く前に確かめる:** 【作業者】次の順に流す。1 つ目が 0、2 つ目が旧版の大会の最大の番号と同じ、3 つ目が 1 行であることを確かめる。

  ```sql
  SELECT count(*) FROM tournaments;
  SELECT max(number) FROM legacy_tournaments;
  SELECT name FROM d1_migrations WHERE name = '0044_tournaments.sql';
  ```

- **開く:** 【作業者】`packages/deploy-env/index.ts` の本番の `weeklyTournaments` を `"open"` にし、`apps/realtime/test/cloudflare.config.test.ts` と `apps/web/src/deploy-env.test.ts` の期待も直す PR を出す。【オーナー】マージしたら、[realtime のデプロイ](deploy.md#realtime-のデプロイ)の手順で本番の realtime を上げる。画面の Worker も上げて、特別な回の作成を開く。
- **開いたあと:** 【作業者】次の毎時 23 分の定期処理のログに `weekly tournaments created: N` が出ることを確かめる。次の文を流し、新版の最小の番号が旧版の最大の番号 + 1 であることを確かめる。

  ```sql
  SELECT (SELECT min(number) FROM tournaments) AS first_number,
         (SELECT coalesce(max(number), 0) + 1 FROM legacy_tournaments) AS expected_number;
  ```

- **止める:** 【作業者】本番の `weeklyTournaments` を `"closed"` に戻し、テストの期待も戻す PR を出す。【オーナー】本番の realtime を上げる。作った行は残し、回を取りやめるときは管理画面で中止する。

## 戻し方

| 時点                                             | 戻し方                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 失うもの                                                                                     |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| A. 付け替えの前（段階 1、段階 2、移行の途中）    | 【オーナー】Workers Routes で門番の route を削除して旧版の書き込みを再開する。realtime の `tetraboard.net/ws/*` の route があれば外す。【作業者・オーナー】新版の D1 は、[危ない作業の前に書き出す](d1-backup.md#2-危ない作業の前に書き出す)の手順で書き出しを取り、[戻す操作](d1-backup.md#戻す操作)で投入前に戻すか、作り直してマイグレーションを当て、空に戻す。                                                                                                                                                                                                                                                                      | なし。旧版の D1 は、T のあとに DO や定期処理が書いた行も含めて、そのまま旧版で使える。       |
| B. 付け替えから S + 2 時間までに戻すと決めたとき | 【オーナー】`tetraboard.net/*` の Worker を段階 2 の門番に戻す。`tetraboard.net/ws/*` の route を外し、続けて門番の route を外す。ここまでを S + 2 時間 30 分（旧版の Cookie を消し始める時刻）より前に終える。続けて画面の Worker の `ROLLBACK_WINDOW_ENDS_AT` を消す（[旧版のゲストの Cookie](#旧版のゲストの-cookie)）。旧版の再開を告知する。【作業者・オーナー】新版の D1 は、[危ない作業の前に書き出す](d1-backup.md#2-危ない作業の前に書き出す)の手順で書き出しを取り、[戻す操作](d1-backup.md#戻す操作)で投入前に戻すか、作り直してマイグレーションを当て、空に戻す（やり直すときの投入は `--require-empty` で空の D1 が要る）。 | 新版で作られた対局とアカウント。旧版の Cookie が残っているので、ゲストは旧版の自分に戻れる。 |
| C. S + 2 時間を過ぎたあと                        | 【オーナー】新版で直す。コードは [前の版に戻す](deploy.md#前の版に戻す)と同じ手順を本番の Worker 名で行う。データは [D1 のバックアップと戻し方](d1-backup.md)を使う。前の版に戻したら、`cf workers secrets list --worker tetraboard-prod-web` に `ROLLBACK_WINDOW_ENDS_AT` が残っているかを見て、なければ[旧版のゲストの Cookie](#旧版のゲストの-cookie)の手順で置き直す。                                                                                                                                                                                                                                                               | データを復元する場合は、復元先の時点より後の書き込み。                                       |

A・B では新版の D1 を空に戻す。D1 を作り直したら、新しい作業ディレクトリで手順 5 の書き出しからやり直す。前の D1 の変換の出力や控えが混ざるのを防ぐためである。全体を戻したあとの直し、退会のやり直し、足し直しは要らない。B で新版で作られた行は、表の「失うもの」のとおり失う。戻す前の書き出しは調べるために残す。C は新版で直す場合で、[D1 のバックアップと戻し方](d1-backup.md) の全体を使う。

【オーナー】切り替え後 30 日は旧版の D1 を読み取りだけで残す。S + 2 時間より後に旧版の DO が書いた行（T に終わっていなかった対局の時計の切れなど）は手順 11 では見つからないので、【作業者】切り替えから 30 日後、旧版の D1 を消す前に、手順 8 と同じ比べ合わせをもう一度して、違う行をオーナーに渡す。【オーナー・作業者】同じく旧版の D1 を消す前に、オーナーの許可を得て、[旧版の数を控える](legacy-numbers.md#旧版の-d1)の SELECT の 2 回目を流し、1 回目の控えを置き換える。【オーナー】比べ合わせが済んだその日に本番の作業ディレクトリを消す。足すかどうかは 0028 の決定 12 の「切り替えのあとに足す」作業で決める。30 日を過ぎたら、深夜に旧版のカスタムドメインを外し、間を空けずに新版の画面の Worker に付ける。そのあと `tetraboard.net/*` の route を外す（ADR 0086 の決定 4）。旧版の D1、Worker、秘密、OAuth アプリ、旧版の D1 の読み取りトークンを消す。旧版の開発用の `dev.tetraboard.net` もこのときに扱う。

## 予行演習の記録

本番の切り替え作業は当日にまとめて行う。2026-12-22 のステージングでの予行演習は、[アカウントのリハーサル](legacy-migration.md#ステージングでの作り物のリハーサル)の手順を使った。入力は `synth` で作ったデータだけとし、旧版の D1 は読まなかった。

| 大きさ                       | synth    | convert  | load        | verify     | cleanup     |
| ---------------------------- | -------- | -------- | ----------- | ---------- | ----------- |
| 作り物のアカウント 1,000 件  | 1 秒未満 | 1 秒未満 | 44 秒       | 21 秒      | 25 秒       |
| 作り物のアカウント 30,000 件 | 1 秒未満 | 1 秒未満 | 21 分 22 秒 | 9 分 45 秒 | 10 分 29 秒 |

時間は手元の端末から `--remote` でステージングの D1 に流したときのもの。この予行演習の投入は 1 文ずつの SQL ファイルを順に流し、1 ファイルに約 3 秒かかった（30,000 件で 420 ファイル）。投入、検算、後片付けの時間は、件数にほぼ比例する。本番の件数での見込みは、この比で計算してリポジトリの外の記録に書き、3 回目のリハーサルで確かめる。

対局を含む予行演習（2026-12-22、作り物のアカウント 1,400 件・対局 5,000 局・棋譜 43 MB、90 KB を超える棋譜 4 局）では、段の順に投入・検算し、逆順に後片付けした。束と読み取りをまとめ、一時的な失敗をやり直す形にする前と後で、次のように変わった。

| 段と操作         | まとめる前  | まとめたあと |
| ---------------- | ----------- | ------------ |
| アカウントの投入 | 101 秒      | 15 秒        |
| アカウントの検算 | 80 秒       | 8 秒         |
| 対局の投入       | 21 分 21 秒 | 3 分 32 秒   |
| 対局の検算       | 4 分 41 秒  | 51 秒        |
| 対局の後片付け   | 64 秒       | 27 秒        |

まとめる前は 1 束に棋譜の文が 1 つしか入らず、対局の投入で `cf` を 795 回呼んだ。まとめたあとは 116 回だった。`cf` の 1 回の時間（中央値 1.4〜1.7 秒）のほとんどは起動と認証で、SQL の実行は数 ms だった。macOS で `cf` に 900 KB ほどを超える引数を渡すと、起動の直後に落ちた。束の上限はこれより十分小さくしてある。

- 今の `cf` には `cf d1 time-travel info` がない。投入前のブックマークは `cf d1 time-travel get-bookmark <D1 の ID>` で控える。
- 作り物のセッションの期限は `synth` が使う固定の書き出し時刻（2026 年 1 月）から決まる。予行演習の時点では期限が切れている。投入から検算までにステージングの realtime の定期処理（毎時 23 分）をまたぐと、期限切れのセッションが消え、検算の `sessions` が失敗する。この時刻をまたがないように始める。本番では書き出しの時刻で期限内のセッションだけを移すため、作り物の時刻による期限切れは起きない。
- 1,000 件で、投入前の控えができ、SQL の一部が流れたところで投入を止めた。`load --force --apply` で流し直すと 43 秒で終わり、検算が通った。
- 後片付けのあと、変換の出力のアカウント、セッション、統合の記録と、`synthetic-` で始まる本人 ID が、ステージングの D1 に残っていないことを SELECT で確かめた。

対局を含む次の予行演習は、[ステージングでの作り物のリハーサル](legacy-migration.md#ステージングでの作り物のリハーサル)に沿って `synth`、`convert`、`synth-avatars`、`convert-avatars`、`convert-matches` を流す。ステージングの D1 は `--database <ID> --database-name tetraboard-staging-apac --remote` で指定する（ADR 0111）。アカウント、画像、対局の順に投入して検算し、対局、画像、アカウントの順に後片付けする。実データの最初のリハーサルは[手元の空のローカル D1](legacy-migration.md#リハーサル)で行い、対局の除外と下位の理由、レートの食い違い、例外と大きすぎる棋譜、大会の重なりを確かめる。レートの食い違いは手元の変換レポートと明細を見て受け入れる対局を決め、旧版の対局 ID と食い違いの種類を 1 行に 1 局書いた一覧をリポジトリの外に置く。対局の段の投入と検算で同じ一覧を `--accept-rating-mismatch <file>` に渡す。
