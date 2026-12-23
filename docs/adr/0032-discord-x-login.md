# 0032 Discord と X でのログイン

- 状態: 採用
- 一部を [0185](0185-link-and-unlink-login-methods.md) で変更: 決定 5 の失敗の文を、手段ごとの言い方にする
- 日付: 2026-12-20

## 状況

[0029](0029-login-and-guest-merge.md) で、Google のログインと、ゲストの昇格と統合を作った。0029 は、Discord と X を同じ形で足すとし、触る箇所を決定 2 に挙げている。[0028](0028-legacy-data-migration.md) では、旧版のログイン手段を `account_identities` の `(provider, subject)` に移し、旧版の `twitter` を `x` に読み替える。旧ユーザーが切り替えの当日から元のアカウントに入れるように、`subject` は旧版が保存していた本人 ID と同じ値にする必要がある。

旧版（旧リポジトリ `yksw-clm/tetraboard-2026` の `docs/inventory/account-auth.md` と `apps/worker/src/adapters/account/`）について、次のことを確かめた。

|                                | Discord                                         | X                                                           |
| ------------------------------ | ----------------------------------------------- | ----------------------------------------------------------- |
| 内部名                         | `discord`                                       | `twitter`                                                   |
| スコープ                       | `identify email`                                | `tweet.read users.read`                                     |
| 本人 ID（`account.accountId`） | `GET https://discord.com/api/users/@me` の `id` | `GET https://api.x.com/2/users/me` の `data.id`（数字だけ） |
| メール                         | 取得して保存                                    | 取得しない                                                  |

Discord について、次のことを確かめた（[OAuth2](https://docs.discord.com/developers/topics/oauth2)、[User](https://docs.discord.com/developers/resources/user)、2026-12-20）。

- 認可の窓口は `https://discord.com/oauth2/authorize`、トークンの窓口は `https://discord.com/api/oauth2/token`。トークンの窓口は、Basic 認証か、本文の `client_id` と `client_secret` で自分を示す。本文は `application/x-www-form-urlencoded` だけを受ける。
- トークンの応答に本人 ID は入らない。`GET /users/@me` の `id`（snowflake、文字列）は `identify` のスコープで返る。メールは `email` のスコープがあるときだけ返る。
- `prompt=consent` で、許可済みでも許可の画面を出し直す。

X について、次のことを確かめた（[料金](https://docs.x.com/x-api/getting-started/pricing)、[課金の仕組み](https://docs.x.com/x-api/fundamentals/post-cap)、[認可コード](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code)、[ユーザーのアクセストークン](https://docs.x.com/fundamentals/authentication/oauth-2-0/user-access-token)、[GET /2/users/me](https://docs.x.com/x-api/users/user-lookup-me)、[レート制限](https://docs.x.com/x-api/fundamentals/rate-limits)、2026-12-20）。

- 認可の窓口は `https://x.com/i/oauth2/authorize`、トークンの窓口は `https://api.x.com/2/oauth2/token`。PKCE（S256）を使う。機密クライアントは、トークンの窓口に Basic 認証で自分を示す。認可の要求に `prompt` の項目はない。
- トークンの応答に本人 ID は入らず、OpenID Connect にも対応しない。本人 ID は `GET /2/users/me` で読む。`/2/users/me` には `tweet.read` と `users.read` が要る。
- X の API は従量課金だけで、無料の枠はない。
  > The X API uses pay-per-usage pricing with no subscriptions.
- `/2/users/me` は「User: Read」の 1 件 0.010 ドル。本人のデータの割引（0.001 ドル）の対象の一覧には入っていない。失敗した要求は課金されない。前払いのクレジット制で、残高が尽きると要求は失敗する。
- `/2/users/me` の制限は、ユーザーごとに 15 分で 75 回。アプリごとの制限はない。

## 決定

### 1. Discord の部品

- 認可の要求は `response_type=code`、`scope=identify`、`state`、`code_challenge`（S256）、`prompt=consent`。
- トークンの窓口に `code`、`code_verifier`、`client_id`、`client_secret`、`redirect_uri`、`grant_type=authorization_code` を本文で送る。返ってきたアクセストークンで `GET https://discord.com/api/users/@me` を 1 回呼び、`id`（空でない数字の文字列）を本人 ID にする。
- 秘密の値は `DISCORD_CLIENT_ID` と `DISCORD_CLIENT_SECRET`。

### 2. X の部品

- 認可の要求は `response_type=code`、`scope=tweet.read users.read`、`state`、`code_challenge`（S256）。
- トークンの窓口に `code`、`code_verifier`、`client_id`、`redirect_uri`、`grant_type=authorization_code` を本文で送り、`client_id` と `client_secret` を Basic 認証で送る。返ってきたアクセストークンで `GET https://api.x.com/2/users/me` を 1 回呼び、`data.id`（数字だけの文字列）を本人 ID にする。`user.fields` は付けない。
- 秘密の値は `X_CLIENT_ID` と `X_CLIENT_SECRET`。
- 1 回のログインで `/2/users/me` を 1 回呼び、成功するたびに 0.010 ドルかかる。ログイン中のセッションの確認と延長では、X を呼ばない。

### 3. 両方に共通のこと

- 0029 の決定 2 のとおり、`LoginProvider` の形で `apps/web/src/lib/server/auth/` に置き、秘密の値と `fetch` は部品を作るときに渡す。外への HTTP は 10 秒で打ち切る。Workers は `redirect: "error"` を受け付けないので、`redirect: "manual"` にし、転送の応答は失敗にする。
- メール、名前、画像は受け取らない。`offline.access` も求めず、アクセストークンは本人 ID を読んだら捨てる。D1 には保存しない。
- 秘密の値がそろっていない手段は、0029 のとおり「使えない」とし、開始の API は `404`、画面にはボタンを出さない。

### 4. ログインのコールバックのレート制限

- `GET /api/auth/callback/{provider}` に、IP ごとの Workers Rate Limiting（`LOGIN_RATE_LIMITER`、60 秒で 10 回）を、すべての手段に置く。
- 数えるのは、手続きの Cookie と `state` が合い、プロバイダーに `code` を渡す直前。キャンセルや手続きの不一致は数えない。
- 超えたら、プロバイダーを呼ばずに `/login?error=rate_limited` へ `303` で戻し、手続きの Cookie を消す。

### 5. 画面

- `/login` のボタンは、Google、X、Discord の順に縦に並べる。3 つとも同じ大きさと形（白地、灰色の枠、手段のロゴ、「〇〇 でログイン」）にする。
- ロゴは、X は黒の X のマーク、Discord はブランドの青（`#5865F2`）のマーク。Google のロゴと同じく、インラインの SVG の部品にする。
- 表示名は「X」だけにし、「旧 Twitter」は付けない。
- ログイン中の表示（0029 の決定 8）は、手段ごとのロゴと「Discord でログイン中」「X でログイン中」にする。
- `rate_limited` の案内は「短い間にログインが続きました。1 分ほど待ってからお試しください。」。X の残高切れや障害は、ほかの失敗と同じく「ログインを完了できませんでした。もう一度お試しください。」にする。

## 理由

- **本人 ID を旧版と同じ値にする理由:** 0028 の移行で、旧版の `account.accountId` をそのまま `subject` に入れる。同じ値でないと、旧ユーザーが新版で別のアカウントになる。
- **Discord のスコープを `identify` だけにする理由:** 0029 の Google の `openid` と同じく、使わない個人情報を受け取らない。旧版がメールを求めたのは Better Auth の作りのためで、メールでの結び付けはしていなかった。
- **X に `tweet.read` を求める理由:** X の仕様で、`/2/users/me` に要る。TetraBoard は投稿を読まない。
- **Discord に `prompt=consent` を付ける理由:** 0029 の Google の `prompt=select_account` と同じく、許可の画面で今の Discord のアカウントを見せ、意図しないアカウントでのログインと統合を防ぐ。X は `prompt` がなく、X の許可の画面に任せる。
- **トークンを保存しない理由:** 本人 ID を読むためだけに使う。持たなければ、漏れることも、退会で取り消す必要もない。
- **コールバックにレート制限を置く理由:** 0029 は、ログインの道にレート制限を置かなかった。X は 1 回のログインごとに有料の API を呼ぶので、同じ IP から認可を繰り返されると費用が増える。手段ごとに分けると設定が増えるので、すべての手段に同じ制限を置く。10 回/60 秒は、人が手でログインし直す回数を超え、共有の回線の人をほとんど止めない。
- **ボタンを同じ見た目で Google、X、Discord の順に並べる理由:** 旧版と同じ順で、旧ユーザーが見慣れている。X の開発者の決まりの「Sign in with X をほかの方法より目立たなくしない」を、同じ見た目にすることで満たす。
- **X の残高切れを名指しで案内しない理由:** 失敗の理由をプロバイダーの応答から見分けると、応答の中身を読むことになる。どの失敗も、もう一度試すか、ほかの手段を使うかで、本人のすることは変わらない。

## 却下した案

- **Discord に `email` も求める（旧版の形）。** 使い道がない。
- **X に `offline.access` を求め、更新トークンを保存する。** 使い道がない。
- **X の本人 ID をトークンの応答から読む。** X のトークンの応答には入らない。
- **コールバックの制限を X だけに置く。** 手段ごとに道が分かれる。Discord と Google でも、繰り返しの防ぎになる。
- **X のボタンを Google より小さくする、または下に離して置く。** X の開発者の決まりに合わない。

## まだ決めていないこと

- **本番のリダイレクト先:** 2027 年 3 月の切り替えで、`https://tetraboard.net/api/auth/callback/discord` と `https://tetraboard.net/api/auth/callback/x` を、それぞれのアプリに足す。
- **本番の X のアプリ:** 今の X のアプリ（TetraBoard Staging）は、ステージングとローカルの専用にする。本番の X のアプリは切り替えのときに用意する。名前 TetraBoard は旧版のアプリが使っている。
- **X のクレジットの残高の見張り:** 残高が尽きると、X だけで登録した人はログインできない。運営の手順は別に決める。
