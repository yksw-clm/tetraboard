# ステージングへのデプロイ

ステージングは `next.tetraboard.net` で公開します。画面は `tetraboard-staging-web`、同じホストの `/ws/*` は `tetraboard-staging-realtime` が受け、2 つの Worker はアジア（APAC）に置く D1 の `tetraboard-staging-apac` を使います。画面の応答には検索に載せないためのヘッダーを付けます。構成の理由は [ADR 0016](adr/0016-staging-deploy.md) にあります。本番への切り替えの手順は [切り替えの手順書](cutover.md) にあります。

## 初回の準備（オーナー）

準備は PR のマージの前でも後でも始められます。先にマージしても、リポジトリの変数 `STAGING_DEPLOY_ENABLED` を `true` にするまでは自動デプロイを飛ばします。

1. 最初に GitHub の **Settings → Environments** で `staging` を作り、デプロイを許すブランチを `main` に絞ります。デプロイを有効にする前に設定しておくと、GitHub Actions が保護ルールのない Environment を自動で作るのを防げます。Cloudflare ダッシュボードで `tetraboard.net` の DNS レコードを開き、`next.tetraboard.net` のレコードがないことを確かめます。同じゾーンの **Workers Routes** で、`next.tetraboard.net` にかかる既存の route（`*tetraboard.net/*` や `*.tetraboard.net/*` など）がないことも確かめます。Workers の route はカスタムドメインより先に動きます。
2. `cf d1 create --name tetraboard-staging-apac --primary-location-hint apac` で D1 を作ります。`cf d1 get <ID>` の `running_in_region` が `APAC` であることを確かめてから ID を控えます。
3. CI 用の API トークンを作ります。対象のアカウントに **Workers Scripts** と **D1** の編集権限を付けます。ゾーンの権限は付けません。CI にはアカウント ID も渡します。 [Cloudflare の CI 手順](https://developers.cloudflare.com/cf/ci/)
4. 手順 1 で作った Environment `staging` の Secrets に `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID`、Variables に `D1_DATABASE_ID` を登録します。
5. マージ前なら PR のブランチ、マージ後なら `main` を使います。リポジトリのルートで `bun install --frozen-lockfile` を実行し、次の順番で設定を当てます。最初の `cf deploy` で `GameRoom` の Durable Object と `next.tetraboard.net/ws/*` の route を作り、次の `cf deploy` で `next.tetraboard.net` のカスタムドメインを作ります。各 dry run で、Worker の名前、D1 の参照先、route またはカスタムドメインを確かめてから実際に反映します。

   画面（`apps/web`）は、`cf` にビルドを任せられないので、先に `vite build --mode staging` で Build Output を作り、`cf deploy --prebuilt` で上げます（[ADR 0017](adr/0017-web-prebuilt-deploy.md)）。`--prebuilt` でも `--mode staging` は省きません。Build Output を作ったときの mode と違うと、`cf` が止めます。`--mode` を省くと、この照らし合わせをせずにそのまま上げてしまいます。Worker の名前、D1、カスタムドメインは、dry run の表示に出ないものもあるので、`apps/web/.cloudflare/output/v1/workers/default/worker.config.json` の `name`、`env.DB`、`domains`、`workersDev`、`previewUrls` でも確かめます。realtime も同じ場所（`apps/realtime/.cloudflare/output/…`）の `name`、`env.DB`、`triggers` で確かめられます。`triggers` には route と毎時 23 分の Cron が入ります。

   ```sh
   apps/web/node_modules/.bin/cf auth login
   export D1_DATABASE_ID='<手順 2 で控えた ID>'
   apps/web/node_modules/.bin/cf d1 migrations apply "$D1_DATABASE_ID" --dir apps/web/migrations

   (cd apps/realtime && bun run cf deploy --mode staging --dry-run)
   (cd apps/realtime && bun run cf deploy --mode staging)
   (cd apps/web && bun run build --mode staging && bun run cf deploy --prebuilt --mode staging --dry-run)
   (cd apps/web && bun run cf deploy --prebuilt --mode staging)
   ```

   ダッシュボードで `next.tetraboard.net` のカスタムドメインと DNS レコード、`next.tetraboard.net/ws/*` の route を確認します。旧版で使う `tetraboard.net`、`www.tetraboard.net`、`dev.tetraboard.net` の route や DNS が変わっていないことも確認します。

6. <https://next.tetraboard.net> でゲストとして入り、1 局指して、対局を終えられることを確かめます。
7. 準備を終えたら、GitHub の **Settings → Secrets and variables → Actions → Variables** の **Repository variables** に `STAGING_DEPLOY_ENABLED` を追加し、値を `true` にします。PR がマージされて workflow が `main` に入ったら、**Actions → Deploy staging → Run workflow** で `main` を選び、手動で 1 回実行して成功を確かめます。以後は `main` へのマージ後、CI が成功したコミットを GitHub Actions がデプロイします。

## D1 の置き場所

ステージングの D1 は `tetraboard-staging-apac` です。2026-12-22 に作り、主の D1 がアジア（APAC）にあることを `running_in_region` で確かめました。

置き場所のヒントは希望です。置き場所は作ったあとに変えられません。`apps/web/node_modules/.bin/cf d1 get <D1 の ID>` の `running_in_region` で確かめます。`APAC` でなければ、データを入れる前に消して作り直します。2 回続けて `APAC` にならなければ、作業を止めてオーナーに聞きます。

付け替えのあと、北米の古い `tetraboard-staging` は戻すためにしばらく残します。どの Worker からも使いません。消すかはオーナーが決めます。 [ADR 0111](adr/0111-d1-location-apac.md)

## 画像のバケット

画面の Worker を上げる前に、Cloudflare の R2 に `tetraboard-staging-images` を作ります。本番では切り替え前に `tetraboard-prod-images` を作ります。どちらも公開の設定はしません。バケットがないと画面の Worker の版を上げられません。 [ADR 0101](adr/0101-avatar-images.md)

ステージングでは画像の受付（`AVATAR_UPLOADS`）を開いています。

## ログインの設定

画面の Worker は Google、X、Discord のクライアント ID とシークレットを秘密として宣言しています（[ADR 0029](adr/0029-login-and-guest-merge.md)、[ADR 0032](adr/0032-discord-x-login.md)）。ステージングでログインを有効にする手段の値は、リポジトリのルートから登録します。値はファイルやシェルの履歴に残さず、標準入力で渡します。それぞれのコマンドの直前に、対応する値をクリップボードにコピーします。

```sh
pbpaste | apps/web/node_modules/.bin/cf workers secrets update GOOGLE_CLIENT_ID --worker tetraboard-staging-web --type secret_text
pbpaste | apps/web/node_modules/.bin/cf workers secrets update GOOGLE_CLIENT_SECRET --worker tetraboard-staging-web --type secret_text
pbpaste | apps/web/node_modules/.bin/cf workers secrets update X_CLIENT_ID --worker tetraboard-staging-web --type secret_text
pbpaste | apps/web/node_modules/.bin/cf workers secrets update X_CLIENT_SECRET --worker tetraboard-staging-web --type secret_text
pbpaste | apps/web/node_modules/.bin/cf workers secrets update DISCORD_CLIENT_ID --worker tetraboard-staging-web --type secret_text
pbpaste | apps/web/node_modules/.bin/cf workers secrets update DISCORD_CLIENT_SECRET --worker tetraboard-staging-web --type secret_text
```

対話入力を使う場合は、コマンドの `pbpaste |` を省いて、表示された入力欄に値を貼り付けます。

| 手段    | 登録するリダイレクト先                                  |
| ------- | ------------------------------------------------------- |
| Google  | `https://next.tetraboard.net/api/auth/callback/google`  |
| X       | `https://next.tetraboard.net/api/auth/callback/x`       |
| Discord | `https://next.tetraboard.net/api/auth/callback/discord` |

X はログインのたびに有料の `GET /2/users/me` を 1 回呼びます（[ADR 0032](adr/0032-discord-x-login.md)）。

## Premium の決済（Stripe）

Stripe ダッシュボードから API の鍵（`STRIPE_SECRET_KEY`）、署名の秘密（`STRIPE_WEBHOOK_SECRET`）、月と年の Price の ID（`STRIPE_PRICE_MONTH`、`STRIPE_PRICE_YEAR`）を取ります。ステージングでは試験モード、本番では本番モードの値を使います。

各環境の Price は、月払い 480 円・年払い 4,800 円、通貨 JPY、請求間隔は月・年です。`apps/web/src/lib/premium/plans.ts` の金額、通貨、間隔と照らし合わせます。

Price は **商品カタログ → 商品を作成** で、1 つの商品に月と年の 2 つを付けて作ります。料金は「継続」、金額と「JPY」、請求期間は「毎月」「毎年」を選びます。2 つ目は、1 つ目を「次へ」で確定したあとに「別の価格を追加」で足します。「その他の料金体系オプション」の「価格の説明」は、顧客に見えない管理用の名前です。最後に「商品を追加」を押します。商品の画面の料金の行から、Price の ID（`price_` で始まる）を取ります。

「価格に税金を含める」で選べるのは「はい (内税)」か「いいえ (外税)」だけで、「選択…」は選んでも「はい (内税)」に戻ります。Stripe Tax を使わない間は、どちらでも請求額は 480 円・4,800 円のままです。本番でどちらにするかは、本番の Price を作る前にオーナーが決めます。

ダッシュボードの「制限付きキー」を作ります。**API キー → シークレットキーを作成** で「自社のシステムの構築」→「カスタム権限」を選びます。権限は「なし」「読み取る」「作成」の 3 つから選び、「作成」が書き込みに当たります。項目は上の検索欄で探します。

| 項目                | 権限     | 備考                                                                                                 |
| ------------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| Customers           | 作成     | 退会の前に顧客を消すのにも使う（[ADR 0136](adr/0136-deletion-stops-premium.md)）                     |
| Checkout Sessions   | 作成     | 同じ名前の見出しと項目が並ぶ。下の項目の行で選ぶ。退会の前に開いたままの Checkout を閉じるのにも使う |
| Subscriptions       | 作成     | `/v1/subscription_schedules` を含む。Subscription schedules という項目はない                         |
| Charges and Refunds | 作成     | 返金は請求と 1 つの項目になっている                                                                  |
| Customer Portal     | 作成     |                                                                                                      |
| Invoices            | 読み取る |                                                                                                      |

ほかはすべて「なし」にします。「続ける」で確認の画面に 6 個の権限が出ることを確かめ、名前を付けて「キーを作成」を押します。押すと鍵の値が出ます。

値を一つずつコピーして、対応するコマンドを実行します。本番では Worker 名を `tetraboard-prod-web` に変えます。

```sh
pbpaste | apps/web/node_modules/.bin/cf workers secrets update STRIPE_SECRET_KEY --worker tetraboard-staging-web --type secret_text
pbpaste | apps/web/node_modules/.bin/cf workers secrets update STRIPE_WEBHOOK_SECRET --worker tetraboard-staging-web --type secret_text
pbpaste | apps/web/node_modules/.bin/cf workers secrets update STRIPE_PRICE_MONTH --worker tetraboard-staging-web --type secret_text
pbpaste | apps/web/node_modules/.bin/cf workers secrets update STRIPE_PRICE_YEAR --worker tetraboard-staging-web --type secret_text
```

この 4 つは Worker の設定で宣言していません。値が足りないときは決済だけが閉じます。4 つのうち一部だけを置いたとき、API の鍵のモードを取り違えたときも決済が閉じ、ログに `premium_config_invalid` が出ます。

オーナーの決定に従い、Stripe の Billing の支払いの再試行（Smart Retries）で、やり直しがすべて失敗したあとの扱いを「サブスクリプションをキャンセルする」にします。**売上回収 → 再試行** の「サブスクリプションのステータス」で、「支払いのリトライがすべて失敗した場合、」を「サブスクリプションをキャンセル」にします。同じ画面の「カード決済」の「管理」で、Smart Retries を「2 週間で最大 8 回」にします。解約された人は、もう一度申し込めます（[ADR 0128](adr/0128-premium-billing.md) の決定 9）。

申し込みの受付を変えるときは、PR で `deploy-env` の `PREMIUM_CHECKOUT` に渡す値を変えます。[ADR 0128](adr/0128-premium-billing.md) に決定を書いています。

受付を開く前に、次をそろえます。

- 各環境の Stripe の Price が `plans.ts` と同じ金額（480 円・4,800 円）、通貨（JPY）、間隔（月・年）であることを確かめます。

- 特定商取引法に基づく表記のページ（TB-137）を公開し、`apps/web/src/lib/premium/legal-links.ts` にリンクを入れます。
- 利用規約とプライバシーポリシーに Premium の記載を足し、公開したページのリンクを同じ表に入れます。
- 金額に「税込」と書くかを決め、画面の表記を合わせます。
- `apps/web/src/lib/premium/perks.ts` に `ready: true` の特典があることを確かめます。なければ受付を `open` にしても申し込みのページは出ません。

Stripe ダッシュボードの **ワークベンチ → Webhook → 送信先を追加** で、各環境の `/api/stripe/webhook` を登録します。「イベント宛先スコープ」は「お客様のアカウント」、「ペイロードのスタイル」は「スナップショット」にし、「API バージョン」で `2026-12-16.endive` を選びます（初めは既定の版が選ばれています）。出来事は `checkout.session.completed`、`customer.subscription.created`、`customer.subscription.updated`、`customer.subscription.deleted`、`customer.subscription.paused`、`customer.subscription.resumed`、`invoice.paid`、`invoice.payment_failed`、`subscription_schedule.created`、`subscription_schedule.updated`、`subscription_schedule.released`、`subscription_schedule.canceled`、`subscription_schedule.completed`、`subscription_schedule.aborted` を選びます（14 個）。出来事は検索欄に名前を入れて 1 つずつ選び、「選択されているイベント」が 14 になったことを確かめます。そのあと「Webhook エンドポイント」を選び、送信先名とエンドポイント URL を入れて「送信先を作成する」を押します。署名の秘密は、送り先の画面の「署名シークレット」の目のボタンで表示します。隣の丸い矢印のボタンは秘密を作り直すので押しません。ダッシュボードの「テストイベントを送信する」は、Stripe CLI の使い方を出すだけです。

カスタマーポータルでは「期間の終わりに解約」を選び、月と年の Price の切り替えと請求書の履歴を有効にします。年に切り替えるときは日割りで計算してすぐに請求します（`always_invoice`）。月に切り替えるときは期間の終わりに適用します。

設定は **設定 → Billing → カスタマーポータル**（URL の道は `settings/billing/portal`）の「デフォルト」のポータル設定で行います。コードはポータルの設定を指定せず、戻り先はセッションごとに渡すので、画面で戻り先を設定する必要はありません。

- 「決済手段」の「顧客による決済手段の更新を許可」、「請求書」の「顧客による請求書と領収書の表示およびダウンロードを許可」を有効にします。
- 「キャンセル」の「顧客によるサブスクのキャンセルを許可」を有効にし、「キャンセルの適用タイミング」を「請求期間の終了時」にします。
- 「アップグレードとダウングレード」の「顧客によるプランの切り替えを許可」を有効にし、「商品」の検索欄で月と年の Price を 1 つずつ足します。数量の変更とプロモーションコードは許可しません。
- 「変更の適用タイミング」は、「費用が発生または増加する変更」を「すぐに適用」、「費用のみが減少する変更」と「請求期間のみを短縮する変更」を「請求期間の終了時に適用」にします。年から月への切り替えは「請求期間のみを短縮する変更」に当たります。
- 「直ちに適用される変更の請求方法」は「料金とクレジットを日割り計算する」を選び、その下を「請求額とクレジットを直ちに請求書に反映」にします。
- 「変更を保存」を押し、読み込み直して値が残っていることを確かめます。

Stripe から顧客に送るメール（領収書、支払いの失敗など）は、**設定 → メール**（`settings/emails`）、**売上回収 → メール**、**設定 → Billing → サブスクリプション**（`settings/billing/subscriptions`）にあります。このリポジトリの手順では変えません。

## 新しい Worker に秘密を渡す

画面、realtime、門番の Worker は、使う秘密を必ず持つ秘密として宣言しています（`bindings.secret()`）。`cf` は、置いていない秘密がある版を上げません。Worker がすでにあれば、先に `secrets update` で置けます。本番を初めて作るときのように Worker がまだないと、`secrets update` は使えません。その場合は、初回の `cf deploy` に本物の値を `--secrets-file` で渡します。仮の値は使いません。画面では、仮の値でもログインの手段が設定済みに見えてしまうためです。判断と理由は [ADR 0102](adr/0102-first-deploy-secrets.md) にあります。

| Worker                     | 実行する場所    | 渡す秘密                                                                                                                                        |
| -------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `tetraboard-prod-web`      | `apps/web`      | `ADMIN_ACCOUNT_IDS`、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`X_CLIENT_ID`、`X_CLIENT_SECRET`、`DISCORD_CLIENT_ID`、`DISCORD_CLIENT_SECRET` |
| `tetraboard-prod-realtime` | `apps/realtime` | `START_SWITCH_KEY`                                                                                                                              |
| `tetraboard-prod-gate`     | `apps/gate`     | `GATE_OWNER_KEY`                                                                                                                                |

値はディスクに書かず、標準入力から渡します（`--secrets-file /dev/stdin`）。`cf` はこのファイルを JSON として読み、JSON でなければ .env の形として読みます。.env の形では `$` が展開されるので、JSON で渡します。`cf` は宣言していない名前も秘密として上げるので、名前は上の表のとおりにします。

zsh で次の関数を定義します。値は 1 つずつ貼り付けます。入力は画面に出ず、シェルの履歴にも残りません。次の値は、どの名前に入るかを取り違えたり、余分な文字で動かなくなったりしないように断ります。

- 空の値。
- 前後に空白がある値。コピーのときに付いた空白も、黙って取らずに断ります。
- `"`、`\`、タブなどの制御文字を含む値。
- 複数行をまとめて貼ったとき。2 行目以降が次の名前の値にならないよう、1 行を読んだあとに入力が残っていれば断り、残りを捨てます。

断られたら、関数を最初から流し直します。

```sh
tb_secrets() {
  local name value extra json= sep=
  for name in "$@"; do
    printf '%s: ' "$name" >/dev/tty
    IFS= read -rs value </dev/tty
    printf '\n' >/dev/tty
    if read -rs -t 0 -k 1 extra </dev/tty; then
      while read -rs -t 0 -k 1 extra </dev/tty; do :; done
      printf '%s のあとにも入力が残っている。値は 1 行ずつ貼る\n' "$name" >/dev/tty
      return 1
    fi
    if [[ -z $value || $value == [[:space:]]* || $value == *[[:space:]] || $value == *[\"\\[:cntrl:]]* ]]; then
      printf '%s は空か、前後に空白があるか、使えない文字（" \\ タブなど）を含む\n' "$name" >/dev/tty
      return 1
    fi
    json+="$sep\"$name\":\"$value\""
    sep=,
  done
  printf '{%s}' "$json"
}
```

次は画面の Worker の例です。表の場所で実行します。画面は先に `bun run build --mode production` を流しておき、`--prebuilt` を付けます。realtime では `--prebuilt` を付けません。realtime の `cf deploy` は中で `vite build --mode <mode>` を呼んで組み立てるためです。CI は指紋を作るために先に `vite build` で組み立て、同じ出力を `--prebuilt` で上げます。どちらも組み立ての出力は同じです（[ADR 0140](adr/0140-realtime-deploy-skip-and-delay.md)）。realtime では、`--durable-objects-code-update-mode deferred --durable-objects-code-update-max-delay 3600` も付けます。門番では、前に `GATE_STAGE=maintenance` を付けます。`print` は zsh の組み込みなので、値がほかのプロセスの引数に出ません。

```sh
secrets=$(tb_secrets ADMIN_ACCOUNT_IDS GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET X_CLIENT_ID X_CLIENT_SECRET DISCORD_CLIENT_ID DISCORD_CLIENT_SECRET)
print -rn -- "$secrets" | bun run cf deploy --prebuilt --mode production --dry-run --secrets-file /dev/stdin
print -rn -- "$secrets" | bun run cf deploy --prebuilt --mode production --secrets-file /dev/stdin
unset secrets
```

`--dry-run` の表で、表の名前がすべて `Secret` として出ていて、ほかの名前がないことを確かめてから、2 行目を流します。

標準入力で渡すと `cf` が値を読み、`Secret` として表に出ることは、ステージングの設定を使った手元の `--dry-run` で確かめました。まだない Worker に必ず持つ秘密がそろっているかの確かめは、`--dry-run` では行われません。そのため、この形で初めて作れるかは、**当日までに、本番の Worker を作るときに確かめます**。「required secrets have not been set」のような表示や、ファイルを読めないという表示で止まった場合は、[D1 のバックアップと戻し方](d1-backup.md)と同じく、パスワード付きの暗号化したディスクイメージを使います。

1. ディスクイメージを開く。
2. `print -rn -- "$secrets" > '<ディスクイメージ内の JSON ファイル>'` で書く。
3. `--secrets-file '<そのファイル>'` で同じコマンドを流す。
4. ファイルを消し、ディスクイメージを取り出して、`unset secrets` を実行する。

例のコマンドをまとめて貼って流し、もう `unset secrets` まで終わっている場合は、手順 2 の前に `secrets=$(tb_secrets …)` から流し直します。

## ブラウザ通知の鍵（VAPID）

大会開始の Web Push に使う鍵です。鍵がない間は、通知の切り替えを表示せず、通知も送信しません。手元の開発も鍵なしで動きます。

ステージングでは、オーナーがリポジトリのルートで `bun scripts/vapid-keys.ts --env staging` を実行します。Environment `staging` に `VAPID_PRIVATE_KEY`（secret）と `VAPID_PUBLIC_KEY`（variable）が設定され、次のデプロイで有効になります。

**鍵を替えると今の購読がすべて使えなくなります。** 秘密鍵が漏れたときだけ `--rotate` を付けて実行します。

本番では Environment `production` に同じ名前で鍵を用意します。手で `cf deploy` するときは、画面と realtime の両方に環境変数 `VAPID_PUBLIC_KEY` を渡します。realtime の `--secrets-file` に `VAPID_PRIVATE_KEY` も含め、標準入力から渡します。

## 対局の開始を止める

スイッチの合言葉 `START_SWITCH_KEY` は realtime の Worker が必ず持つ秘密として宣言しています。`cf` は、置いていない秘密がある版を上げません。そのため、オーナーは先に合言葉を置き、そのあとで `StartSwitch` を足した版を反映します。

オーナーが環境ごとに、空白を含まない 32 字以上の乱数を手元で作ります。控えをパスワード管理に置き、リポジトリ、チャット、PR には書きません。合言葉をクリップボードにコピーし、リポジトリのルートで次を実行します。Worker 名はステージングなら `tetraboard-staging-realtime`、本番なら `tetraboard-prod-realtime` です。最後に上げた版に合言葉を足した版ができ、そのまま 100% に切り替わります。最後に上げた版は、今動いている版とは限りません（`cf workers versions list` で確かめられます）。

```sh
pbpaste | apps/web/node_modules/.bin/cf workers secrets update START_SWITCH_KEY --worker tetraboard-staging-realtime --type secret_text
```

次に `StartSwitch` を追加した版を反映します。Durable Object の種類が増えるため、CI の `versions create` では反映できません。CI の Deploy staging は realtime のところで失敗します。`apps/realtime` で `cf deploy --mode staging --dry-run` を実行し、変更が `StartSwitch` と `START_SWITCH_*` の追加だけであることを確かめます。そのあと `cf deploy --mode staging` を実行し、失敗した Deploy staging をやり直して画面の Worker も上げます。

本番の realtime の Worker を初めて作るときは、Worker がまだないので `secrets update` を使えません。[新しい Worker に秘密を渡す](#新しい-worker-に秘密を渡す)の手順で、初回の `cf deploy` に合言葉を渡します。

次はステージングでの例です。対象の環境の合言葉をクリップボードにコピーしてから実行します。合言葉は標準入力で渡すため、シェルの履歴や引数に残りません。

```sh
# 止める
pbpaste | sed 's/^/Authorization: Bearer /' | curl -sS -H @- -X POST -H 'Content-Type: application/json' --data '{"paused":true}' https://next.tetraboard.net/ws/_start-switch

# 状態を確かめる
pbpaste | sed 's/^/Authorization: Bearer /' | curl -sS -H @- https://next.tetraboard.net/ws/_start-switch

# 再開する
pbpaste | sed 's/^/Authorization: Bearer /' | curl -sS -H @- -X POST -H 'Content-Type: application/json' --data '{"paused":false}' https://next.tetraboard.net/ws/_start-switch
```

`paused` が `true` なら停止中で、`pausedUntil` は再開する時刻（Unix 時刻のミリ秒）です。停止から 12 時間で自動で再開します。作業が 12 時間を超えそうなら、止めたまま同じ `{"paused":true}` をもう一度送ります。期限がその時から 12 時間後に延びます。門番が `/ws/*` も受け取る作業では、realtime の route を外す前に止めて状態を確かめ、route を戻してから再開します。進行中の対局は続き、終局後に保存されます。詳しい決まりは [ADR 0095](adr/0095-start-switch.md) にあります。

## レート戦の待ち行列を追加する

`MatchQueue` を足した版は Durable Object の種類が増えるため、CI の `versions create` では反映できません。オーナーが `apps/realtime` で `cf deploy --mode staging --dry-run` を実行し、変更が `MatchQueue` の追加だけであることを確かめます。そのあと `cf deploy --mode staging` を実行し、失敗した Deploy staging をやり直します。

## エンジンの Worker

レート戦の強い段は、別の Worker（エンジンの Worker）で考えます。realtime は Service Binding `ENGINE` で呼びます（[ADR 0221](adr/0221-rated-cpu-engine-worker.md)）。ない Worker への binding はデプロイを失敗させるおそれがあるので、次の順で付けます。

1. 非公開のエンジンのリポジトリから、ステージングにエンジンの Worker（`tetraboard-staging-engine`）をデプロイします。
2. `packages/deploy-env/index.ts` の `engineDeployed.staging` を `true` にする PR を出します。
3. 本番を開く前に、本番のエンジンの Worker（`tetraboard-prod-engine`）をデプロイし、同じ順で `engineDeployed.prod` を `true` にします。

エンジンの Worker がない間も本体はデプロイできます。別の Worker で考える段は代わりの手で指し、その対局はレートから外れます。

手元では偽のエンジンを使います。手元で動かしたエンジンの Worker とつなぐには、realtime を起動するときに `ENGINE_WORKER` にその Worker の名前（`tetraboard-local-engine`）を入れます。

## デプロイとマイグレーション

手元で `cf deploy` を実行するときは、dry run を含めて必ず `--mode staging` を付けます。`--mode` を省くと `production` になり、既定の `--provision` で Worker の `tetraboard-prod-web`、`tetraboard-prod-realtime` と D1 の `tetraboard-prod` が作られることがあります。作ってしまった資源は、Cloudflare ダッシュボードの **Workers & Pages → 対象の Worker → Settings** と **Storage & databases → D1 SQL database → 対象のデータベース → Settings** から削除します。

CI は D1 のマイグレーションを当て、realtime、画面の順で Worker の版を上げて切り替えます。途中で失敗した場合はそこで止まり、完了した手順の変更は残ります。

realtime のビルド出力の指紋が、いま 100% で動いている版のメッセージと同じなら、CI は realtime を飛ばして画面を上げます。稼働中の版や指紋が読めないときは realtime を上げます。判断と理由は実行の **Summary** に出ます（[ADR 0140](adr/0140-realtime-deploy-skip-and-delay.md)）。**Actions → Deploy staging → Run workflow** で `realtime: force` を選ぶと必ず上げます。

CI の Durable Object のコードの入れ替えは `deferred` で最大 3600 秒待ちます（Cloudflare の既定は 300 秒）。待っている間、動いているルームは前の版のコードで、画面と realtime の新しい Worker からの呼び出しを受けます。

本番を開くまで（[切り替え](cutover.md)の手順 9 の付け替えまで）は、前の版との互換のために PR を分けたり、マージを待ったりしません。ステージングと開く前の本番では、動いているルームが切れたり、開いたままのタブの読み込み直しが要ったりすることを受け入れます。開く前に `main` に入った変更は、本番に一緒に上げてよいです（[ADR 0158](adr/0158-no-wait-before-launch.md)）。

本番を開いてからは、本番のデプロイに次を当てます。ステージングのためのマージの待ちは求めません。

- D1 のマイグレーションと、画面と realtime の Worker から Durable Object を呼ぶ RPC と fetch は、前の本番のデプロイの版でも動くようにします。列や表、メソッドや引数は、前の版が知らなくても動く形で足します。
- 前の本番の版が使う列や表、呼ぶ形を消す・意味を変える PR は、本文に `prod-split-after: #<使うのをやめた PR の番号>` の行を書きます。
- 使うのをやめる変更と消す変更を、同じ 1 回の本番のデプロイに入れません。消す変更は、使うのをやめた版を本番に上げてから 1 時間以上たってから、別のデプロイで上げます（[realtime のデプロイ](#realtime-のデプロイ)の手順 5）。
- Durable Object の SQLite にあるルームの表の移行も同じ順序で行います。
- route やカスタムドメインを変えるとき、Cron の予定（realtime の `triggers` の `scheduled`）を足す・変えるとき、Durable Object の class を追加、改名、削除するとき、ログの設定（`observability`）を変えるときは、オーナーが対象アプリで `cf deploy --mode staging` を実行します。画面では、初回と同じように `bun run build --mode staging` のあと `cf deploy --prebuilt --mode staging` を実行します。CI の `versions create` ではログの設定が反映されないため、[監視とエラーの知らせ](monitoring.md)の設定にはこの手順を使います。CI が Durable Object の class の変更で失敗した場合も、同じ手順で反映します。初回と同じように、先に `--dry-run` で変更を確かめます。

急ぎの修正では **Run workflow** で `durable_objects_update: immediate` を選ぶと、動いているルームがすぐ作り直され、接続が切れます。手元から realtime を `cf deploy` で上げるときは、本番を含めて `--durable-objects-code-update-mode deferred --durable-objects-code-update-max-delay 3600` を付けます。急ぎなら `--durable-objects-code-update-mode immediate` を付けます。

## 画面の前の版の素材

反映した直後は、拠点によって新旧の版が混ざります。前の版の HTML を開いたままの人が、前の版の画面の素材（`/_app/immutable/`）を取りに来ても返せるよう、画面を上げるときは前の版の素材も一緒に出します。CI は、画面のビルドのあとに `scripts/ci/previous-assets.ts` を流してから版を上げます。判断と理由は [ADR 0213](adr/0213-deploy-version-skew.md) にあります。

- スクリプトは、同じ環境のサイトの `/_app/releases.json` と、そこにある 7 日以内の版の素材を取り、ビルドの出力に足します。足す素材は 5000 個までです。
- 取れないとき（初めての反映、サイトが止まっている、一覧がない）は `::warning::` を出して、今回の素材だけで上げます。反映は止まりません。
- 版を上げたあと、CI は同じスクリプトを `verify` で流し、サイトの Worker を通して、一覧の先頭が上げた版になることと、前の版の素材が版ごとに 1 つずつ 200 で返ることを確かめます。反映が全部の拠点に届くまで、10 秒おきに 2 分まで取り直します。返らなければ `::warning::` を出します（反映はもう済んでいるので、止めるものはありません）。
- 反映の直後は、まだ前の版の拠点から一覧が 404 で返ることがあります。前の版には一覧がないためです。2026-12-24 の最初の反映では、直後に 404、約 2 分後には 200 でした。

### 本番の画面のビルドと前の版の素材

本番の画面を手で上げるときも、ビルドと `cf deploy --prebuilt` の間に同じスクリプトを流します。`--mode production` で、取りに行く先は `tetraboard.net` になります。ステージングの素材は混ざりません。

```sh
cd apps/web
bun run build --mode production
bun ../../scripts/ci/previous-assets.ts --mode production .cloudflare/output/v1/workers/default/assets
bun run cf deploy --prebuilt --mode production --message "commit:$(git rev-parse HEAD)"
bun ../../scripts/ci/previous-assets.ts verify --mode production .cloudflare/output/v1/workers/default/assets
```

切り替えの前は `tetraboard.net` が旧版なので、一覧を取れずに警告が出ます。そのまま上げてよいです。

上げたあと、[反映の直後に確かめること](cutover.md#反映の直後に確かめること)を通します。

## realtime のデプロイ

realtime の Worker の版を上げると、ルームの Durable Object が新しいコードに移ります。移り方は `deferred` で、最大 3600 秒待ちます（Cloudflare の既定は 300 秒。[ADR 0140](adr/0140-realtime-deploy-skip-and-delay.md)）。CI はこの値を付けて上げます。手元の `cf deploy` でも、同じ引数を付けます（[デプロイとマイグレーション](#デプロイとマイグレーション)）。

- 待ちの間に休止したルームは、接続を切らずに新しいコードに移ります。
- 待ちの間に休止しなかったルームは、待ちの終わりに作り直され、そのルームの接続が切れます。画面は自動でつなぎ直します（[ADR 0137](adr/0137-reconnect-spread.md)）。対局中の人の切断の扱いは [ADR 0044](adr/0044-room-disconnect.md) のとおりです。

本番の realtime は、次のように上げます。

1. 人の少ない時間に上げます。急がない変更はまとめます。
2. `--durable-objects-code-update-mode deferred --durable-objects-code-update-max-delay 3600` を付けます。`--durable-objects-code-update-mode immediate` は、すぐ直さないと困る誤りのときだけ使います。そのときは、全部のルームの接続が一度に切れます。
3. 上げてから 10 分ほど、[監視](monitoring.md)の B と、画面と realtime の Worker の状態コード 429 の数を見ます。上限の binding はダッシュボードに出ないので、429 の数で見ます。
4. 続けて何度も上げません。
5. 本番の realtime と画面の `cf deploy` には、開く前も含めて `--message "commit:$(git rev-parse HEAD)"` を付け、上げたコミットを版に残します。本番を開いたあとは、上げる前に、前の本番のデプロイからの範囲に消す変更がないかを確かめます。`cf workers deployments list` と `cf workers versions get` で、前の本番の版のメッセージ（コミット）とデプロイの時刻を読み、リポジトリのルートで次を流して印の PR を出します。

   ```sh
   git log --format=%s '<前のコミット>..HEAD' | sed -nE 's/.*\(#([0-9]+)\)$/\1/p' | while read -r n; do gh pr view "$n" --json number,title,body --jq 'select(.body | test("^prod-split-after:"; "m")) | "#\(.number) \(.title)"'; done
   ```

   印の PR が指す PR が同じ範囲に入っているか、前の本番のデプロイから 1 時間たっていないときは、印の PR の手前のコミットまでを先に上げ、1 時間以上たってから残りを上げます。

ステージングは `main` にマージするたびに CI が上げます。

## 前の版に戻す

急がないときは、戻したいコミットを新しい版として上げ直します。`main` に戻す PR（`git revert`）をマージすれば、CI がそのコミットを上げます。本番は、戻したいコミットを手元に取り出し、[本番の画面のビルドと前の版の素材](#本番の画面のビルドと前の版の素材)の手順で上げます。新しい版として上げると、直前の版の画面の素材も一緒に出るので、開いたままのタブが部品を読めなくなることがありません（[ADR 0213](adr/0213-deploy-version-skew.md)）。

すぐ戻さないと困るときだけ、前の版そのものに戻します。戻した版には新しい版の画面の素材がないので、新しい版の画面を開いたままの人は、後から読む部品が読めなくなることがあります。

Cloudflare ダッシュボードの **Workers & Pages → 対象の Worker → Deployments** で、直前に動いていた版のメニューから **Rollback** を選び、トラフィックを 100% 戻します。画面を先に、realtime をそのあとに戻します。CLI で戻す場合は、対象アプリのディレクトリから次を実行します。`<Worker 名>` と `<前の版の ID>` を、ダッシュボードで控えた値に置き換えます。 [Cloudflare のロールバック手順](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)

```sh
bun run cf workers deployments create --worker '<Worker 名>' --strategy percentage --versions '[{"version_id":"<前の版の ID>","percentage":100}]'
```

戻した版への Durable Object の入れ替えも、版を上げたときと同じく、動いているルームでは待ちのあとに起きます。CLI で戻すときは、上のコマンドに `--durable-objects-code-update-mode deferred --durable-objects-code-update-max-delay 3600` を付けます。急いで戻すときは `--durable-objects-code-update-mode immediate` を付けます。

戻したあと、原因を直すか変更を戻す PR を出します。次に `main` にマージすると、そのコミットが自動でデプロイされます。

D1 のマイグレーションは、修正するマイグレーションを足して直します。データを戻す場合は、[D1 のバックアップと戻し方](d1-backup.md) に沿って、先に書き出しを取ります。ステージングのデータが壊れたときは、消して作り直すこともできます。
