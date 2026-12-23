# 0016 本番の切り替え前は、ステージングを next.tetraboard.net で動かし、main へのマージで自動でデプロイする

- 状態: 採用
- 一部を [0094](0094-security-headers.md) で変更: 本番にも `DEPLOY_ENV` を渡す
- 一部を [0017](0017-web-prebuilt-deploy.md) で変更: 画面の Worker のビルドとデプロイのコマンド（決定 3、4）、「状況」の旧版の Worker の名前
- 一部を [0026](0026-room-game-slots.md) で変更: Rate Limiting の namespace に `1005`（ステージングは `2005`）を足す
- 一部を [0063](0063-small-fixes.md) で変更: 決定 8 の印を、Worker を通らない静的ファイルにも `_headers` のホスト名の規則で付ける
- 一部を [0086](0086-production-and-cutover.md) で変更: 決定 2 の「production でも D1 の ID を必須にするか」（必須にする）と、「まだ決めていないこと」の 2027 年 3 月の切り替え（本番の構成と切り替えの方式を決めた）
- 一部を [0140](0140-realtime-deploy-skip-and-delay.md) で変更: 決定 4 の realtime のデプロイ（中身が同じなら上げない、Durable Object の入れ替えの待ち）と、決定 5 の「1 つ前の版」を「直前 1 時間のうちに上げた版すべて」に広げ、Durable Object の呼び出しにも当てる
- 一部を [0111](0111-d1-location-apac.md) で変更: ステージングの D1 の名前を `tetraboard-staging-apac` にする
- 日付: 2026-12-18

## 状況

人間と CPU で四人将棋を 1 局通して指せるようになった。tetraboard.net を新版に切り替える前に、確認用の仮の URL（ステージング）で動かしたい。切り替えは 2027 年 3 月末に一度に行う。それまでは、旧版の本番を壊さずに動かす。

[0001](0001-development-foundation.md) と [0005](0005-realtime-worker.md) で、デプロイの手順は最初にデプロイするときに決めることにしていた。[0007](0007-room-websocket.md) では、本番では同じドメインの `/ws/*` を realtime の Worker に向ける（Workers の route）と決めている。

あわせて、次のことが分かっている。

- 設定は `cloudflare.config.ts`（`cf/config`）に書いている。`defineConfig(({ mode }) => ...)` の `mode` で設定を切り替えられ、`cf deploy --mode <名前>` で選ぶ。`--mode` を省くと、`cf build`、`cf deploy`、`vite build` は `production`、開発サーバーは `development`、Vitest は `test`、API のコマンド（`cf d1 …` など）は `undefined` になる。
- 今の設定は、`development` のときだけ D1 の ID を書き、それ以外は名前（`tetraboard`）だけを書いている。`cf deploy` は既定で、足りない資源を名前で探し、なければ作る（`--provision`）。
- **旧版の本番の画面の Worker は `tetraboard-web` という名前で、新版の画面の Worker と同じ名前である。** 同じアカウントで今の設定のまま `cf deploy` すると、旧版の本番の画面を上書きする。旧版の資源の名前は、ほかに `tetraboard-2026`、`tetraboard-dev`、`tetraboard-web-dev`、`tetraboard-web-local`、`tetraboard-worker`、`tetraboard-ai-*`、D1 の `tetraboard-2026-prod-db`、`tetraboard-dev-db` などがある。旧版は `dev.tetraboard.net` も使っている。
- tetraboard.net のゾーンには旧版の本番が載っている。カスタムドメインを足すと、Cloudflare がそのホスト名の DNS レコードと証明書を作る。すでに CNAME のレコードがあるホスト名には足せない。
- `cf deploy` は、コードの版を上げるのと一緒に、設定にある route、カスタムドメイン、`workers.dev` の設定を当てる。`cf workers versions create` は版を上げるだけで、`cf workers deployments create` でその版に切り替える。route などを当てるだけのコマンドは `cf workers triggers deploy`。
- 今の秘密の値は、Cloudflare に対する操作の資格（API トークン）だけである。セッションは乱数のトークンを D1 にハッシュで置く形（[0009](0009-guest-account-session.md)）で、署名の鍵は使っていない。入室券もルームが覚える形で、2 つの Worker で鍵を分け合っていない（0007）。

## 決定

### 1. 仮の URL は `next.tetraboard.net` にする

- 画面の Worker に、カスタムドメイン `next.tetraboard.net` を付ける。
- realtime の Worker に、route `next.tetraboard.net/ws/*`（ゾーン `tetraboard.net`）を張る。本番と同じく、画面と `/ws/*` を同じ origin に置く。0007 と [0010](0010-room-http-api.md) は変えない。
- どちらの Worker も、`workers.dev` と Version URL・Preview URL を切る（`workersDev: false`、`previewUrls: false`）。
- tetraboard.net のゾーンに足すのは、この 2 つ（`next.tetraboard.net` のカスタムドメインとそれが作る DNS レコード・証明書、`next.tetraboard.net/ws/*` の route）だけにする。旧版のホスト名（`tetraboard.net`、`www.tetraboard.net`、`dev.tetraboard.net` など）に効く route や DNS は作らず、変えない。
- セッションの Cookie は `__Host-session`（ホストだけに送られる）なので、ステージングと旧版の本番の間で Cookie は行き来しない。

### 2. 資源の名前は `tetraboard-<環境>-<部品>` にし、旧版の名前と重ならないことをテストで守る

`cloudflare.config.ts` の `mode` で次のとおり分ける。

| mode                                           | 使うところ                                  | 画面の Worker            | realtime の Worker            | D1                         |
| ---------------------------------------------- | ------------------------------------------- | ------------------------ | ----------------------------- | -------------------------- |
| `staging`                                      | ステージングへのデプロイ                    | `tetraboard-staging-web` | `tetraboard-staging-realtime` | `tetraboard-staging`       |
| `production`                                   | `bun run build`（CI）、切り替えのあとの本番 | `tetraboard-prod-web`    | `tetraboard-prod-realtime`    | `tetraboard-prod`          |
| それ以外（`development`、`test`、`undefined`） | 開発サーバー、Vitest、API のコマンド        | `tetraboard-local-web`   | `tetraboard-local-realtime`   | ローカル（今の ID のまま） |

- 開発とテストの名前も変える（0005 の `tetraboard-web`、`tetraboard-realtime` を変える）。どの mode でデプロイしても、旧版の `tetraboard-web` を上書きしないようにするため。
- 名前、ホスト名、route は 1 つのモジュールにまとめ、両方の `cloudflare.config.ts` と Vitest の設定（auxiliary Worker の名前）がそこから読む。
- そのモジュールのテストで、すべての mode について次を確かめる。`bun run check` に入るので、CI で守られる。
  - Worker と D1 の名前が、旧版の資源の名前（上の「状況」の一覧）と重ならない。
  - 画面の Worker の `GAME_ROOM` の `worker` が、同じ mode の realtime の Worker の名前と同じ。
  - ステージングのカスタムドメインと route のホスト名が `next.tetraboard.net` だけで、旧版のホスト名を含まない。
  - `production` の mode には、まだカスタムドメインも route もない（切り替えのときに足す）。
- ステージングの D1 は、オーナーが先に作り、その ID をデプロイの環境変数 `D1_DATABASE_ID` で渡す。`staging` で ID がなければ、設定の読み込みで失敗させる。名前だけで探す・作る動き（`--provision`）に頼らない。
- `--mode` を省いて `cf deploy` を実行すると `production` になり、既定の `--provision` で Worker の `tetraboard-prod-web`、`tetraboard-prod-realtime` と D1 の `tetraboard-prod` が作られることがある。旧版の資源には触れない。作ってしまった資源は削除する。production でも D1 の ID を必須にするかは、切り替えの ADR で決める。
- Rate Limiting の namespace は、アカウントの中で数字が共有されるので、ステージングでは別の数字（`2001`〜`2004`）にする。それ以外は今の `1001`〜`1004` のまま。
- R2 などほかの資源は、まだ使っていないので作らない。使い始めるときに、同じ名前の付け方で足す。

### 3. ゾーンへの変更は、オーナーが手で一度だけ当てる。CI のトークンにはゾーンの権限を付けない

- カスタムドメインと route は `cloudflare.config.ts`（`staging` の mode）に書き、設定を正とする。
- それを Cloudflare に当てるのは、オーナーが手元から行う最初のデプロイ（`cf deploy --mode staging`）だけにする。オーナー自身のログイン（`cf auth login`）で実行し、ゾーンの権限を持つトークンを作り置きしない。
  - 先に `cf deploy --mode staging --dry-run` で、当てる中身を確かめる。
  - 最初のデプロイは、Durable Object の class（`GameRoom`）を作るためにも要る。
- CI は、版を上げて切り替えるだけにする（`cf workers versions create --mode staging` と `cf workers deployments create`）。route、カスタムドメイン、`workers.dev` の設定には触れない。
- そのため、CI の API トークンはアカウントの権限（Workers Scripts の編集、D1 の編集）だけで足り、ゾーンの権限は要らない。CI からは tetraboard.net のゾーンを変えられない。
- 次の変更は CI ではできないので、オーナーが手元から `cf deploy --mode staging` を実行する。手順は `docs/deploy.md` に書く。
  - カスタムドメインや route を変える。
  - Durable Object の class を足す、名前を変える、消す。

### 4. main へのマージで、GitHub Actions がステージングにデプロイする

`.github/workflows/deploy-staging.yml` を足す。

- きっかけ: `main` への push で動いた CI（`ci.yml`）が成功したとき（`workflow_run`）。手で動かす `workflow_dispatch` も付ける。CI と同じ確認を二度しない。
- 取り出すのは、CI が確かめたコミット（`workflow_run.head_sha`）。
- GitHub の Environment `staging` を使い、デプロイしてよいブランチを `main` に絞る。
- 同時には 1 つだけ動かし、途中で止めない（`concurrency` の `cancel-in-progress: false`）。
- 順番:
  1. D1 のマイグレーションを当てる（`apps/web/migrations`）。
  2. realtime の Worker の版を上げて切り替える。画面の Worker が、realtime の新しい RPC を使うことがあるため。
  3. 画面の Worker の版を上げて切り替える。
- どこかで失敗したら、そこで止まる。前の手順の結果は残る。

### 5. マイグレーションは、前の版のコードでも動く形だけを当てる

- D1 のマイグレーションは、コードのデプロイより先に当てる。そのため、マイグレーションは 1 つ前の版のコードでも動く形にする（列や表を足すのはよい。消す、名前を変える、意味を変えるときは、使うのをやめる PR を先に出し、次の PR で消す）。
- ルームの表の移行（Durable Object の SQLite、[0006](0006-game-room.md)）も同じ決まりにする。
- これで、コードだけを前の版に戻せる。

### 6. 失敗したときの戻し方

- コード: Cloudflare に残る前の版（Worker の version）に切り替える（`cf workers deployments create`、またはダッシュボード）。画面の Worker、realtime の Worker の順に戻す。戻したあと、`main` で原因を直すか、変更を戻す PR を出す。次のマージで、`main` の版がまたデプロイされる。
- D1: マイグレーションは戻さず、直すマイグレーションを足す。データを戻すときは D1 の Time Travel を使う。
- ステージングのデータは、壊れたら消して作り直してよいものとする。

### 7. 秘密の値は、GitHub の Environment に置く

- `staging` の Environment の Secrets に、`CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を置く。リポジトリにも PR にも書かない。
- 秘密でない値（`D1_DATABASE_ID`）は、同じ Environment の変数（Variables）に置く。
- Worker の秘密の値（署名の鍵など）は今はない。要るようになったら、設定に `bindings.secret` で書き、値はオーナーが Cloudflare に置く。

### 8. ステージングは誰でも見られるが、検索には載せない

- 画面の Worker は、`staging` のとき、すべての応答に `X-Robots-Tag: noindex, nofollow` を付ける（`hooks.server.ts`）。mode は文字の binding `DEPLOY_ENV` で渡す。
- realtime の Worker の応答（`/ws/*`）は WebSocket と 4xx だけなので、付けなくてよい。
- アクセスは絞らない（Cloudflare Access は使わない）。入るのはゲストのアカウントだけで、守るべきデータがない。

## 理由

- **`next.tetraboard.net` にする理由:**
  - 本番と同じ形（同じ origin の `/ws/*`）で確かめられる。workers.dev では 2 つの Worker が別の origin になり、接続先を返す仕組みをステージングのためだけに足すことになる。
  - 新しいドメインを取る手間と費用がかからない。
  - ゾーンに足すのは `next` のホスト名に閉じたものだけで、旧版のホスト名には効かない。
- **名前をテストで守る理由:** 「状況」のとおり、名前が重なると旧版の本番を上書きする。mode の数だけ名前の組があるので、人の目ではなくテストで確かめる。
- **開発とテストの名前も変える理由:** `--mode development` のように開発の mode でデプロイしても、旧版を上書きしないようにするため。ローカルの名前なので、変えて困るものはない。
- **ゾーンへの変更をオーナーの手に残す理由:** CI のトークンにゾーンの権限を付けると、旧版の本番の route も変えられる資格が GitHub に置かれる。カスタムドメインと route は一度当てれば変わらないので、自動にする利点が小さい。
- **mode で分ける理由:** 2 つの Worker の設定を、それぞれ 1 つの `cloudflare.config.ts` のまま書ける（0005 の決定 2）。Wrangler の `env` にあたるものが mode である。
- **D1 の ID を変数で渡す理由:** 名前だけにすると、ID の打ち間違いや資源の消し忘れのときに、デプロイが黙って新しい D1 を作る。ID を必須にすれば、オーナーが作ったものだけを使う。ID を設定のファイルに書かないのは、作る前にマージする必要があり、作ったあとにもう 1 つ PR が要るため。
- **CI の成功を待ってデプロイする理由:** `main` には CI を通った PR しか入らないが、squash したあとのコミットは PR のときと同じとは限らない。`main` の CI を確かめてからデプロイする。
- **マイグレーションを先に当てる理由:** 新しいコードが新しい表を使うので、コードを先にすると、間の時間にエラーになる。逆の向き（古いコードが新しい表で動く）は、決定 5 の決まりで守る。
- **検索に載せない理由:** 作りかけのページが検索に出ると、利用者が旧版の本番と取り違える。

## 却下した案

- **workers.dev にする。** 画面と `/ws/*` が別の origin になり、本番と違う形になる。
- **新しいドメインを取る。** 取る手間と費用がかかり、切り替えのあとは要らなくなる。
- **CI のトークンにゾーンの権限（Workers Routes の編集など）を付け、`cf deploy` で毎回 route も当てる。** 旧版の本番の route を変えられる資格が GitHub に置かれる。
- **CI のワークフローの中でデプロイする。** PR の CI とデプロイの権限が同じワークフローに入る。Environment と秘密の値を、デプロイのワークフローだけに分ける。
- **Cloudflare の Git 連携（Workers Builds）でデプロイする。** 2 つの Worker の順番とマイグレーションを 1 か所で書けない。
- **Cloudflare Access でオーナーだけに絞る。** 確かめてもらう人ごとに招く手間がかかる。

## まだ決めていないこと

### 2027 年 3 月の切り替え（下書き。別の ADR で決める）

1. 切り替えの前に、旧版の D1 から新版の `tetraboard-prod` へ、何を移すか（アカウント、棋譜など）を決めて、移す手順を作る。
2. `tetraboard-prod`（D1）と、本番の Environment（`production`）、API トークンを用意する。本番のデプロイは、手で動かすか、承認を挟む形にする。
3. `production` の mode に、画面の Worker のカスタムドメイン（`tetraboard.net`）と、realtime の Worker の route（`tetraboard.net/ws/*`）を足す。名前のテストの「`production` には route がない」を外す。
4. 旧版の Worker から `tetraboard.net` のカスタムドメインを外し、新版に付け替える。`www` などほかのホスト名の扱いも決める。戻すときは逆に付け替える。
5. 検索に載せる（`X-Robots-Tag` を付けない）。
6. ステージング（`next.tetraboard.net`）を残すかどうかを決める。
