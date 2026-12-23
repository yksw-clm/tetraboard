# 0140 realtime の中身が同じなら上げず、Durable Object の入れ替えを最大 1 時間待つ

- 状態: 採用
- 一部を [0158](0158-no-wait-before-launch.md) で変更: 決定 3 を本番を開くまで求めず、開いたあとは本番のデプロイだけに当てる
- 変える ADR: [0016](0016-staging-deploy.md)（決定 4・5）、[0137](0137-reconnect-spread.md)（「状況」の、Durable Object の新しいコードを待つ最大の時間）
- 日付: 2026-12-23

## 状況

ステージングの CI（`.github/workflows/deploy-staging.yml`、[0016](0016-staging-deploy.md)）は、`main` にマージするたびに、realtime と画面の Worker の版を上げる。realtime に変更がなくても、realtime の版を上げている。

realtime の版を上げると、ルームの Durable Object が新しいコードに移る。移り方は Cloudflare の既定（`deferred`、最大 300 秒）で、待ちの間に休止したルームは接続を切らずに移り、休止しなかったルームは待ちの終わりに作り直されて接続が切れる（[Durable Objects code updates](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/)）。手の続く対局のルームは、休止の隙間ができにくい。

- `cf workers deployments create` と `cf deploy` は、`--durable-objects-code-update-mode`（`deferred` か `immediate`）と `--durable-objects-code-update-max-delay`（最大 86400 秒）を受け付ける。`cf` の設定ファイル（`cloudflare.config.ts`）には書けない。
- 待ちの間、動いているルームは前の版のコードのまま、新しい版の画面と realtime の Worker から呼ばれる。今の 300 秒でも同じことが起きているが、呼び出しの形の互換の決まりはない。D1 のマイグレーションには、1 つ前の版のコードでも動くようにする決まりがある（[0016](0016-staging-deploy.md) 決定 5）。
- `cf workers versions create` は `--message` で版にメッセージを残せる。`cf workers deployments list` と `cf workers versions get` で、今動いている版とそのメッセージを読める。

## 決定

### 1. realtime のビルド出力の指紋が今の版と同じなら、realtime を上げない

- CI は realtime を `vite build --mode staging` で先に組み立て、`apps/realtime/.cloudflare/output` の全ファイルから指紋（SHA-256）を作る（`scripts/ci/realtime-deploy.ts`）。出力には、コード、依存、Durable Object の中の表の移行と、`worker.config.json`（名前、互換の日付、binding、秘密の名前、Durable Object の class、triggers、ログの設定）が入る。
- 上げるときは、版のメッセージに `realtime-fingerprint:<指紋>` を残す。
- いちばん新しいデプロイが 1 つの版を 100% で動かしていて、その版のメッセージが今の指紋と同じときだけ、realtime を上げずに画面へ進む。
- デプロイや版が読めない、版が 1 つでない、メッセージがない・違うときは上げる。
- 上げたか飛ばしたか、理由、入れ替えの設定を、実行の Summary と notice に出す。
- **Run workflow** の `realtime: force` で、指紋に関わらず必ず上げる。

### 2. Durable Object の入れ替えは `deferred`、最大 3600 秒にする

- 値は `packages/deploy-env` の `realtimeCodeUpdateMaxDelaySeconds` の 1 か所に置き、CI が `cf workers deployments create` に渡す。
- 手元の `cf deploy`（本番を含む）では、同じ値を引数で渡す（[デプロイの手順](../deploy.md#デプロイとマイグレーション)）。

### 3. 画面と realtime の Worker から Durable Object を呼ぶ形と D1 の表は、まだ入れ替わっていないかもしれない版（直前 1 時間のうちに上げた版）すべてでも動くようにする

- RPC のメソッドや引数、`fetch` に渡す要求を足すときは、まだ入れ替わっていないかもしれない版の Durable Object が知らなくても動く形にする。
- 削除、改名、意味の変更（RPC と D1 の列や表）は、それを使わなくした版のデプロイが成功してから 1 時間以上たってから、その PR をマージする。
- 1 時間は、ステージングと本番のそれぞれで数える。本番は手元の `cf deploy` で `main` をまとめて上げるので、使うのをやめる変更と消す変更を同じ 1 回の本番のデプロイに入れない。消す変更は、使うのをやめた版を本番に上げてから 1 時間以上たってから、別のデプロイで上げる。
- [0016](0016-staging-deploy.md) 決定 5 の「1 つ前の版」を、この範囲に広げる。PR の決まり（`CLAUDE.md`）にも書く。

### 4. 急ぎの直しは `immediate` で入れる

- CI では **Run workflow** の `durable_objects_update: immediate` を選ぶ。手元の `cf deploy` では `--durable-objects-code-update-mode immediate` を付ける。
- 動いているルームはすぐ作り直され、接続が切れる。画面は自動でつなぎ直す。

## 理由

- **指紋で飛ばす理由:** realtime に変更がないマージでも、版を上げるたびに休止しなかったルームの接続が切れる。ビルド出力から作る指紋なら、コード、依存、設定、秘密の名前のどれが変わっても上がる。
- **読めないときに上げる理由:** 上げ忘れのほうが、余計に上げるより困る。手で上げた版やロールバックした版にはメッセージがないので、次の CI で必ず上がる。
- **ビルドを先にする理由:** 指紋のためにビルドしても、`versions create --prebuilt` で同じ出力を使えば、ビルドは 1 回で済み、CI の時間は延びない。`--prebuilt` を付けない `versions create` と `cf deploy` も、中で同じ `vite build --mode <mode>` を呼ぶ。両方の dry-run で、組み立ての出力と上げる binding の一覧が同じことを確かめた。手元の `cf deploy` は今までどおり `--prebuilt` を付けない。
- **3600 秒にする理由:** 手の続く対局のルームでも、たいていは 1 時間のうちに休止の隙間ができる。それより長くすると、前の版が残る時間が延びるわりに、切れずに済むルームはあまり増えない見込み。デプロイ自体はすぐ終わり、CI の待ち時間には響かない。
- **互換の決まりを広げる理由:** 待ちの間は、新しい呼び出し側と前の版の Durable Object が並ぶ。ステージングは `main` へのマージのたびに上がるので、1 時間のうちに何度か上がると、動いているルームに 2 つ以上前の版が残る。「1 つ前の版」だけでは、続けてマージした 2 つの PR で、古いルームがまだ使う列や RPC を消してしまう。
- **急ぎの直しを `immediate` にする理由:** 待ちを延ばしたぶん、誤りの直しが動いているルームに届くのも遅れる。急ぐときだけ、接続が切れることを承知で入れる。

## 却下した案

- **realtime の下のファイルが変わったかを git の差分で見る。** 依存のパッケージ、`packages/deploy-env`、ロックファイルなど、realtime の外の変更を拾い漏らしやすい。ビルド出力なら漏れない。
- **最大の待ちを 86400 秒にする。** 前の版が 1 日残りうる。急ぎでない直しも、届くのが遅れる。
- **入れ替えの設定を `cloudflare.config.ts` に書く。** `cf` が設定ファイルで受け付けない。

## まだ決めていないこと

- **本番の CI のデプロイ:** 本番は今、手元の `cf deploy` で上げる。本番を CI で上げるようにするときに、同じ指紋の判断を使うかを決める。
