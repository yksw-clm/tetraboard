# 0016 本番の切り替え前は、ステージングを workers.dev で動かし、main へのマージで自動でデプロイする

- 状態: 提案
- 日付: 2026-12-18

## 状況

人間と CPU で四人将棋を 1 局通して指せるようになった。tetraboard.net を新版に切り替える前に、確認用の仮の URL（ステージング）で動かしたい。切り替えは 2027 年 3 月末に一度に行う。それまでは、旧版の本番（tetraboard.net とその資源）に触れずに動かす。

[0001](0001-development-foundation.md) と [0005](0005-realtime-worker.md) で、デプロイの手順は最初にデプロイするときに決めることにしていた。[0007](0007-room-websocket.md) では、本番では同じドメインの `/ws/*` を realtime の Worker に向ける（Workers の route）と決めている。

あわせて、次のことが分かっている。

- 設定は `cloudflare.config.ts`（`cf/config`）に書いている。`defineConfig(({ mode }) => ...)` の `mode` で、設定を切り替えられる。`cf deploy --mode <名前>` で選ぶ。`--mode` を省くと、`cf build` と `cf deploy`（と `vite build`）は `production`、開発サーバーは `development`、Vitest は `test` になる。
- 今の設定は、`development` のときだけ D1 の ID を書き、それ以外は名前（`tetraboard`）だけを書いている。`cf deploy` は既定で、足りない資源を名前で探し、なければ作る（`--provision`）。
- **旧版の本番の画面の Worker は `tetraboard-web` という名前で、新版の画面の Worker と同じ名前である。** 同じアカウントで今の設定のまま `cf deploy` すると、旧版の本番の画面を上書きする。旧版の資源の名前は、ほかに `tetraboard-2026`、`tetraboard-dev`、`tetraboard-web-dev`、`tetraboard-worker`、`tetraboard-ai-*`、D1 の `tetraboard-2026-prod-db`、`tetraboard-dev-db` などがある。
- workers.dev の URL は、Worker ごとに `<Worker の名前>.<アカウントのサブドメイン>.workers.dev` になる。Workers の route はゾーン（自分のドメイン）にしか張れないので、workers.dev では、画面と realtime の 2 つの Worker を同じ origin に並べられない。
- 今の秘密の値は、Cloudflare に対する操作の資格（API トークン）だけである。セッションは乱数のトークンを D1 にハッシュで置く形（[0009](0009-guest-account-session.md)）で、署名の鍵は使っていない。入室券もルームが覚える形で、2 つの Worker で鍵を分け合っていない（0007）。

## 決定

### 1. 仮の URL は workers.dev にする

- 画面: `https://tetraboard-staging-web.<アカウントのサブドメイン>.workers.dev`
- realtime: `https://tetraboard-staging-realtime.<アカウントのサブドメイン>.workers.dev`（WebSocket の `/ws/*` だけを受ける）
- 新しいドメインは取らない。tetraboard.net のゾーンには何も足さない。
- Version URL と Preview URL は使わない（`previewUrls: false`）。

### 2. WebSocket の接続先は、画面の Worker が入室券と一緒に返す

workers.dev では `/ws/*` を同じ origin に置けないので、ブラウザは realtime の Worker の workers.dev へ直接つなぐ。接続先は画面の Worker が決めて返す。

- `POST /api/rooms/:roomId/tickets` の応答を `{ ticket, url }` にする（[0010](0010-room-http-api.md) の表の `{ ticket }` を変える）。`url` は、券を付けた WebSocket の URL（`wss://…/ws/rooms/:roomId?ticket=…`）。
- 画面の Worker は、文字の binding `REALTIME_ORIGIN`（例: `https://tetraboard-staging-realtime.<サブドメイン>.workers.dev`）があればその origin で、なければ要求と同じ origin で `url` を作る。開発と、切り替えのあとの本番は `REALTIME_ORIGIN` を置かず、今までどおり同じ origin の `/ws/*` を使う（0007 の決定 1 は変えない）。
- ブラウザ（`connection.ts`）は、自分で URL を組み立てず、応答の `url` につなぐ。
- realtime の Worker は、接続元の origin を確かめない。今までどおり入室券で確かめる（0007 の決定 2）。別の origin からつながっても、券がなければ 401 で断る。

### 3. 環境は `cf` の mode で分け、資源の名前に環境の名前を入れる

`cloudflare.config.ts` の `mode` で次の 4 つを分ける。

| mode          | 使うところ                                  | 画面の Worker            | realtime の Worker            | D1                                   |
| ------------- | ------------------------------------------- | ------------------------ | ----------------------------- | ------------------------------------ |
| `development` | 開発サーバー、`db:migrate`                  | `tetraboard-web`         | `tetraboard-realtime`         | ローカル（今の ID のまま）           |
| `test`        | Vitest                                      | `tetraboard-web`         | `tetraboard-realtime`         | ローカル（テストの設定が差し替える） |
| `staging`     | ステージングへのデプロイ                    | `tetraboard-staging-web` | `tetraboard-staging-realtime` | `tetraboard-staging`                 |
| `production`  | `bun run build`（CI）、切り替えのあとの本番 | `tetraboard-prod-web`    | `tetraboard-prod-realtime`    | `tetraboard-prod`                    |

- 資源の名前は `tetraboard-<環境>-<部品>` の形にする。旧版の名前（上の「状況」）とぶつからない。
- `production` の Worker の名前も今のうちに変える。`--mode` を省いた `cf deploy` が旧版の本番の `tetraboard-web` を上書きしないようにするため。開発とテストの Worker の名前（`tetraboard-web`、`tetraboard-realtime`）は、ローカルにしかないので変えない。
- 画面の Worker の Durable Object の binding（`GAME_ROOM`）の `worker` も、同じ mode の realtime の Worker の名前にする。
- ステージングの D1 は、オーナーが先に作り、その ID をデプロイの環境変数 `D1_DATABASE_ID`（GitHub の Environment の変数）で渡す。`staging` で ID がなければ、設定の読み込みで失敗させる。名前だけで探す・作る動き（`--provision`）に頼らない。
- Rate Limiting の namespace は、アカウントの中で数字が共有されるので、ステージングでは別の数字（`2001`〜`2004`）にする。開発、テスト、本番は今の `1001`〜`1004` のまま。
- R2 などほかの資源は、まだ使っていないので作らない。使い始めるときに、同じ名前の付け方で足す。

### 4. main へのマージで、GitHub Actions がステージングにデプロイする

`.github/workflows/deploy-staging.yml` を足す。

- きっかけ: `main` への push で動いた CI（`ci.yml`）が成功したとき（`workflow_run`）。手で動かす `workflow_dispatch` も付ける。CI と同じ確認を二度しない。
- 取り出すのは、CI が確かめたコミット（`workflow_run.head_sha`）。
- GitHub の Environment `staging` を使い、デプロイしてよいブランチを `main` に絞る。
- 同時には 1 つだけ動かし、途中で止めない（`concurrency` の `cancel-in-progress: false`）。
- 順番:
  1. D1 のマイグレーションを当てる（`cf d1 migrations apply <ID> --dir apps/web/migrations`）。
  2. realtime の Worker をデプロイする（`cf deploy --mode staging`）。画面の Worker の Durable Object の binding が、先に realtime の class を要るため（0005 の「まだ決めていないこと」）。
  3. 画面の Worker をデプロイする（`cf deploy --mode staging`）。
- どこかで失敗したら、そこで止まる。前の手順の結果は残る。

### 5. マイグレーションは、前の版のコードでも動く形だけを当てる

- D1 のマイグレーションは、コードのデプロイより先に当てる。そのため、マイグレーションは 1 つ前の版のコードでも動く形にする（列や表を足すのはよい。消す、名前を変える、意味を変えるときは、使うのをやめる PR を先に出し、次の PR で消す）。
- ルームの表の移行（Durable Object の SQLite、[0006](0006-game-room.md)）も同じ決まりにする。
- これで、コードだけを前の版に戻せる。

### 6. 失敗したときの戻し方

- コード: Cloudflare に残る前の版（Worker の version）に戻す。画面の Worker、realtime の Worker の順に戻す。戻したあと、`main` で原因を直すか、変更を戻す PR を出す。次のマージで、`main` の版がまたデプロイされる。
- D1: マイグレーションは戻さず、直すマイグレーションを足す。データを戻すときは D1 の Time Travel を使う。
- ステージングのデータは、壊れたら消して作り直してよいものとする。

### 7. 秘密の値は、GitHub の Environment に置く

- `staging` の Environment の Secrets に、`CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を置く。リポジトリにも PR にも書かない。
- API トークンは、アカウントの権限だけを付ける（Workers Scripts の編集、D1 の編集）。ゾーンの権限は付けない。tetraboard.net のゾーンには、このトークンでは何もできない。
- 秘密でない値（`D1_DATABASE_ID`、`REALTIME_ORIGIN`）は、同じ Environment の変数（Variables）に置く。アカウントのサブドメインを公開のリポジトリに書かないため。
- Worker の秘密の値（署名の鍵など）は今はない。要るようになったら、設定に `bindings.secret` で書き、値はオーナーが Cloudflare に置く。

### 8. ステージングは誰でも見られるが、検索には載せない

- 画面の Worker は、`staging` のときすべての応答に `X-Robots-Tag: noindex, nofollow` を付ける（`hooks.server.ts`）。mode は文字の binding `DEPLOY_ENV` で渡す。
- アクセスは絞らない。入るのはゲストのアカウントだけで、守るべきデータがない。

## 理由

- **workers.dev にする理由:**
  - 新しいドメインを取らずに済み、tetraboard.net のゾーンにも触れない。切り替えまでの 3 か月ほどの確認には足りる。
  - 自分のドメインのサブドメインにすれば本番と同じ形（同じ origin の `/ws/*`）になるが、tetraboard.net のサブドメインは旧版の本番のゾーンに手を入れることになり、別のドメインは取る手間と費用がかかる。
- **接続先を画面の Worker が返す理由:**
  - 画面の Worker が `/ws/*` を中継する形は、0007 で却下した（開発で動かない、中継の分の実行時間がかかる）。
  - 接続先を決めるのはサーバーの設定 1 つで、ブラウザのコードに環境ごとの分岐を入れずに済む。開発と切り替えのあとの本番は、今までどおり同じ origin になる。
- **mode で分ける理由:** 2 つの Worker の設定を、それぞれ 1 つの `cloudflare.config.ts` のまま書ける（0005 の決定 2）。Wrangler の `env` にあたるものが mode である。
- **`production` の名前も変える理由:** 「状況」のとおり、`--mode` を省いたデプロイが旧版の本番を上書きするのを、名前で防ぐ。切り替えのときに名前を決め直す手間より、事故を防ぐほうが大事である。
- **D1 の ID を変数で渡す理由:** 名前だけにすると、ID の打ち間違いや資源の消し忘れのときに、デプロイが黙って新しい D1 を作る。ID を必須にすれば、オーナーが作ったものだけを使う。ID を設定のファイルに書かないのは、作る前にマージする必要があり、作ったあとにもう 1 つ PR が要るため。
- **CI の成功を待ってデプロイする理由:** `main` には CI を通った PR しか入らないが、squash したあとのコミットは PR のときと同じとは限らない。`main` の CI を確かめてからデプロイする。
- **マイグレーションを先に当てる理由:** 新しいコードが新しい表を使うので、コードを先にすると、間の時間にエラーになる。逆の向き（古いコードが新しい表で動く）は、決定 5 の決まりで守る。
- **検索に載せない理由:** 旧版の本番と同じ内容のページが別の URL で検索に出ると、利用者が迷う。
- **アクセスを絞らない理由:** Cloudflare Access で絞ると、確かめてもらう人ごとに招く手間がかかる。WebSocket は realtime の別の origin につなぐので、Access をそちらにもかけると券とは別の資格が要り、つながらなくなる。

## 却下した案

- **tetraboard.net のサブドメイン（例: `next.tetraboard.net`）にする。** 本番と同じ形になるが、旧版の本番のゾーンに DNS のレコードと route を足すことになる。
- **新しいドメインを取る。** 本番と同じ形になるが、取る手間と費用がかかり、切り替えのあとは要らなくなる。
- **画面の Worker が `/ws/*` を realtime へ中継する。** 0007 で却下したとおり。
- **CI のワークフローの中でデプロイする。** PR の CI とデプロイの権限が同じワークフローに入る。Environment と秘密の値を、デプロイのワークフローだけに分ける。
- **Cloudflare の Git 連携（Workers Builds）でデプロイする。** 2 つの Worker の順番とマイグレーションを 1 か所で書けない。

## まだ決めていないこと

### 2027 年 3 月の切り替え（下書き。別の ADR で決める）

1. 切り替えの前に、旧版の D1 から新版の `tetraboard-prod` へ、何を移すか（アカウント、棋譜など）を決めて、移す手順を作る。
2. `tetraboard-prod`（D1）と、本番の Environment（`production`）、API トークンを用意する。本番のデプロイは、手で動かすか、承認を挟む形にする。
3. `production` の mode に、画面の Worker のカスタムドメイン（`tetraboard.net`）と、realtime の Worker の route（`tetraboard.net/ws/*`）を足す。`REALTIME_ORIGIN` は置かない。
4. 旧版の Worker から `tetraboard.net` のカスタムドメインを外し、新版に付け替える。戻すときは逆に付け替える。
5. 検索に載せる（`X-Robots-Tag` を付けない）。
6. ステージングを残すかどうかを決める。
