# 0009 アカウントの表と、ゲストのセッション

- 状態: 提案
- 日付: 2026-12-16

## 状況

ルームの入室券（[0007](0007-room-websocket.md)）を出すには、画面の Worker が「誰か」を確かめる必要がある。旧版と同じく、ログインせずにすぐ遊べるゲストを入り口にする。ログイン（Google、Discord、X）、ゲストのログインアカウントへの昇格と統合、ルームの HTTP API、終わった対局の D1 への保存は、この上に乗る。

旧版（旧リポジトリ `yksw-clm/tetraboard-2026` の `docs/inventory/account-auth.md`、`data.md`、`findings.md`）について、次のことが分かっている。

- ゲストも登録者も、同じ `user` の表の行を持つ。ゲストかどうかは `isAnonymous` の列で分ける。棋譜、戦績、レートは `user.id`（内部 ID）に結び付いている。
- 内部 ID の形は 2 通りある。ゲストは `crypto.randomUUID()`、OAuth で登録した人は Better Auth が作る文字列。
- ゲストを登録者に昇格させるときは、ゲストの内部 ID を残し、ログイン手段をその ID に移す。
- ゲストの資格は Cookie（`tetraboard-2026.guest`、16 進 64 文字の乱数）で、D1 には SHA-256 のハッシュだけを置く。期限は最終利用から 180 日。ゲストは Cookie 以外に本人へ戻る手段がない。
- 登録者のセッションは Better Auth の別の表と Cookie で、ゲストとは仕組みが 2 つある。
- 守りの穴として、セッションの期限の比べ方が 2 通り混ざっている（ミリ秒の整数と ISO の文字列）。Origin の検査がルートごとにばらばら。一つの秘密の値が、署名、暗号化、ハッシュの鍵を兼ねていて替えられない。

作り直しでは、旧版のアカウントを内部 ID を保ったまま移すことが決まっている（棋譜がその ID に結び付いているため）。

Cloudflare と SvelteKit について、次のことを確かめた。

- D1 は外部キーを強制する（[Foreign keys](https://developers.cloudflare.com/d1/sql-api/foreign-keys/)）。
  > D1's foreign key enforcement is equivalent to SQLite's PRAGMA foreign_keys = on directive.
- D1 の `batch()` は、1 つのトランザクションで書く（[batch()](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch)）。
  > D1 runs the statements in order in one SQLite transaction and commits them together. If a statement fails or D1 cannot commit the transaction, none of the changes in the batch take effect.
- D1 の migration は `.sql` のファイルで、既定の置き場所は Worker の `migrations/`。`cf d1 migrations apply <DATABASE_ID>` で当て、`--local` で開発の状態に当てる。`cf` では置き場所を `cloudflare.config.ts` ではなく `--dir` で変える（[Migrations](https://developers.cloudflare.com/d1/reference/migrations/)）。
- テストでは、`@cloudflare/vitest-plugin` の `readD1Migrations()`（Node.js の側）と `applyD1Migrations()`（テストの側）で、同じ migration を当てられる（[Test APIs の D1](https://developers.cloudflare.com/workers/testing/vitest-integration/test-apis/#d1)）。
- SvelteKit 3 の CSRF の確認（`csrf.trustedOrigins`）は、フォームの形（`application/x-www-form-urlencoded`、`multipart/form-data`、`text/plain`）の送信だけが対象で、開発では動かない（`@sveltejs/kit` 3.5 の型の説明）。
- SvelteKit の `cookies.set` の `secure` の既定は、`http://localhost` では外れる。

## 決定

### 1. アカウントの ID は、形を決めない文字列にする

- `accounts.id` は `TEXT` の主キーにし、形を決めない。コードも ID の形に頼らない（中を読まない、長さや文字で分けない）。
- 新しく作る ID は `crypto.randomUUID()` にする（旧版のゲストと同じ形）。
- 旧版から移すアカウントは、旧版の `user.id` をそのまま `accounts.id` に入れる。UUID でも Better Auth の文字列でも、そのまま入る。
- アカウントの ID は資格ではない。知っていても本人にはなれない（本人を示すのはセッションだけ）。そのため、ルームの `playerId`（[0006](0006-game-room.md)、ほかの参加者に見せてよい値）に、アカウントの ID をそのまま使ってよい。

### 2. 表は「アカウント」「セッション」の 2 つから始め、ログイン手段は後で別の表に足す

最初の migration（`0001`）で、次の 2 つの表を作る。

| 表         | 列                                                                                                                     | 中身                                        |
| ---------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `accounts` | `id` TEXT 主キー、`created_at` INTEGER（ミリ秒）                                                                       | ゲストも登録者も 1 人 1 行                  |
| `sessions` | `token_hash` TEXT 主キー、`account_id` TEXT（`accounts.id`、削除で連鎖）、`created_at`、`expires_at` INTEGER（ミリ秒） | Cookie の資格のハッシュと、その持ち主と期限 |

- `sessions` には `account_id` と `expires_at` の索引を置く。
- ゲストと登録者で表を分けない。旧版と同じく、どちらも `accounts` の 1 行で、棋譜や戦績は `accounts.id` を指す。
- 「ゲストかどうか」の列は置かない。ログインを足すときに、ログイン手段の表（`account_identities`: `provider`、`subject`、`account_id`。`(provider, subject)` で一意）を足し、ログイン手段を 1 つも持たないアカウントをゲストとする。
  - 昇格は、ゲストの `accounts.id` にログイン手段の行を足すだけになる。ID も記録も動かない（旧版と同じ向き）。
  - 既存のアカウントへの統合は、そのときに統合の記録の表（統合元 → 統合先）と、記録を移す処理を足す。
- プロフィール（名前、アイコン、公開 ID）、同意の記録、退会は、それぞれのタスクで列か表を足す。

### 3. セッションは D1 の行で持ち、Cookie には推測できない乱数だけを入れる

- 資格（トークン）は 32 バイトの乱数を 16 進 64 文字にしたもの。Cookie にはこれだけを入れる。
- D1 には、トークンの文字列の SHA-256 を 16 進にした値だけを置く（`token_hash`）。D1 の中身やバックアップが漏れても、そこからセッションは作れない。
- トークンの形とハッシュの取り方は、旧版のゲストの資格と同じにする。旧版の `guest_sessions` の行は、そのまま `sessions` に移せる（下の「まだ決めていないこと」の切り替えの節）。
- 署名や暗号化の鍵は使わない。秘密の値を持たないので、鍵を替える手順も要らない。
- 本人の確認は、`token_hash` が一致し、`expires_at` が今より後の行があること。期限はすべてミリ秒の整数で持ち、整数どうしで比べる。
- ゲストのセッションの期限は、最後に使ってから 180 日（旧版と同じ）。使われたとき、期限が残り「180 日 − 1 日」より短ければ、D1 の `expires_at` と Cookie の `Max-Age` を 180 日に延ばす。D1 への書き込みは 1 つのセッションで 1 日に 1 回までになる。
- 期限が切れた行は、本人の確認では使わない。消すのは定期処理で行う（下の「まだ決めていないこと」）。
- 失効（ログアウト、統合、退会）は、行を消すだけで、その場で効く。

### 4. Cookie の属性

| 属性 | 値                                                                                |
| ---- | --------------------------------------------------------------------------------- |
| 名前 | `https:` では `__Host-session`、`http:`（開発）では `session`                     |
| 属性 | `HttpOnly`、`SameSite=Lax`、`Path=/`、`https:` では `Secure`。`Domain` は付けない |
| 期限 | `Max-Age` を 180 日（延長のたびに付け直す）                                       |

- `__Host-` の接頭辞で、ほかのサブドメインやほかの経路から同じ名前の Cookie を差し込めないようにする。`__Host-` は `Secure` を要るので、`http://localhost` の開発では接頭辞なしの名前にする。
- 形が合わない Cookie、知らないトークン、期限切れのトークンが来たら、本人なしとして扱い、Cookie を消す応答（`Max-Age=0`）を返す。

### 5. ゲストは、明示の操作（API）で作る。最初のアクセスでは作らない

- `POST /api/session/guest`: ゲストのアカウントとセッションを 1 つの `batch()` で作り、Cookie を付けて `201` で返す。すでに有効なセッションがあれば、何も作らずに今の本人を `200` で返す。
- `GET /api/session`: 今の本人（`{ account: { id } }` か `{ account: null }`）を返す。`Cache-Control: no-store`。
- 画面は、ルームを作る、入る、観戦するなど、本人が要る操作の前にだけ `POST /api/session/guest` を呼ぶ（旧版も、作る契機はルームの作成や参加に限っていた）。
- ゲストの作成には、接続元ごとの回数の上限をかける。Workers の Rate Limiting の binding（[0008](0008-ws-rate-limit.md) と同じ方式）を画面の Worker に足す。
  - binding は `GUEST_RATE_LIMITER`、namespace は `"1002"`、`{ limit: 20, period: 60 }`（旧版と同じ 1 分 20 回）。超えたら `429`（`Retry-After: 60`）。
  - キーは 0008 と同じ作り方（`CF-Connecting-IP`、IPv6 は /64）に、`guest:` を前に付ける。キーの作り方は、realtime の Worker と同じ関数を使うため、小さなパッケージ（`packages/client-address`）に移す。
- 同意の記録は、まだ作らない。作るときは、同じ `batch()` に同意の行を足す（旧版の「同意の記録とゲストの作成を同じ書き込みで確定する」を保つ）。

### 6. 状態を変える API は、Origin を 1 か所で確かめる

- `hooks.server.ts` で、`/api/` の下への `GET`、`HEAD`、`OPTIONS` 以外のリクエストは、`Origin` ヘッダーが自分の origin と一致しなければ `403` で断る。ヘッダーがないときも断る。
- SvelteKit の CSRF の確認はフォームの形だけで、開発では動かないので、それに頼らない。開発とテストでも同じ確認が動く。

### 7. コードの置き場所と、本人の受け渡し

- アカウントとセッションの処理は `apps/web/src/lib/server/account/` に置く。SvelteKit に依存せず、`D1Database`、時刻、乱数、`Request` のヘッダーの値を受け取り、`Set-Cookie` の値を返す関数にする。テストはこの関数を直接呼ぶ。
- `src/hooks.server.ts` は、Cookie があるときだけ D1 を読み、本人を `event.locals.session`（`{ accountId } | null`）に入れ、延長や削除の `Set-Cookie` を応答に足す。Cookie がない（初めてのアクセス、クローラー）ときは D1 を読まない。
- ルート（`src/routes/api/session/…/+server.ts`）は、`locals` と上の関数を呼ぶだけにする。
- D1 の binding は画面の Worker の `cloudflare.config.ts` に `DB` として足す。

### 8. D1 の migration

- migration は `apps/web/migrations/NNNN_名前.sql` に置く（`cf` の既定の `./migrations`、連番は 4 桁）。表を変えるときは、既存のファイルを書き換えず、新しいファイルを足す。
- 開発では、`bun run --filter @tetraboard/web db:migrate` で未適用の migration を当てる。`cf d1 migrations apply` は `--local` でも UUID が要るため、`development` モードでだけ `DB` にローカル用の固定 UUID を渡し、スクリプトとそろえる。`--persist-to .cloudflare/state` で、SvelteKit のアダプタが読む `apps/web/.cloudflare/state/v3` と同じ状態を使う。
- 本番への当て方（`cf d1 migrations apply <DATABASE_ID>` と、デプロイとの順番）は、最初にデプロイするときに手順を書く（0005 の「デプロイ」）。
- 今は D1 を使うのは画面の Worker だけ。realtime の Worker から D1 を使うか（対局の保存）は TB-10 で決める。そのときも migration はこの 1 か所に置く。

### 9. テスト

- 画面の Worker に、`@cloudflare/vitest-plugin` で Workers のランタイムの中で動かすテストの組（`server` の組とは別）を足し、`src/lib/server/**` のテストをそこで動かす。D1 は miniflare が用意し、テストの準備で `readD1Migrations` と `applyD1Migrations` を使って `apps/web/migrations` を当てる。本番と同じ SQL を通すため、D1 を偽物にしない。Workers の組は SvelteKit を読み込まない別の設定に置き、`cloudflareTest({ config: true })` で画面の Worker の設定から binding を読む。
- 受け入れ条件のテスト: ゲストを作った応答の `Set-Cookie` を、次のリクエストの `Cookie` に付けると、同じアカウントと分かる。
- ほかに確かめること: Cookie なしで D1 を読まない、知らないトークンと期限切れは本人なしで Cookie を消す、延長は 1 日に 1 回、すでに本人がいれば作らない、上限を超えたら `429`、Origin が違えば `403`、旧版の形の ID（UUID と、UUID でない文字列）のアカウントにもセッションが結び付く。

## 理由

- **ID の形を決めない理由:** 旧版の ID は 2 通りの形がある。形を決めると、移すときに片方を作り直すことになり、棋譜との結び付きが切れる。
- **ID を `playerId` に使ってよいとする理由:** 旧版は内部 ID を外に出さず、公開用の UUID と表示用 ID を別に持っていた。新しい版では、本人を示すのはセッションのトークンだけで、ID を知っても何もできない。ルームと棋譜がアカウントの ID で結び付くと、TB-10 で終わった対局を D1 に書くときに、別の ID への引き直しが要らない。公開プロフィールの URL に何を使うかは、プロフィールのタスクで決める。
- **ゲストと登録者を同じ表にする理由:** 昇格で ID を変えないため（旧版の引き継ぎの注意）。表を分けると、昇格のたびに、記録を指す ID を書き換えるか、2 つの表をまたいで引くことになる。
- **「ゲストかどうか」の列を置かない理由:** ログイン手段の有無と、ゲストの印の 2 か所で同じことを持つと、ずれたときにどちらが正しいか決められない。旧版では `isAnonymous` と `guest_sessions.registered_at_ms` と統合の記録が重なっていた。
- **D1 の行のセッションにする理由:**
  - その場で失効できる。統合、退会、ログアウトで、ほかのブラウザのセッションも消せる。署名した Cookie だけでは、期限まで止められない。
  - 秘密の鍵が要らない。旧版では 1 つの秘密が署名と暗号化とハッシュを兼ね、替えられなくなっていた。
  - 旧版のゲストのセッションを、そのまま移せる（Cookie の値は同じで、ハッシュも同じ）。
  - 費用は、Cookie を持つリクエストごとの D1 の読み 1 回と、セッションごとに 1 日 1 回の書き込み。
- **トークンを 16 進 64 文字にする理由:** 旧版のゲストの資格と同じ形で、移した行と新しい行を同じ道で確かめられる。長さは 256 ビットで、推測できない。
- **180 日にする理由:** ゲストは Cookie 以外に本人へ戻れない。旧版と同じ期限にして、切り替えのあとも遊べる期間を変えない。ログインのセッションの期限は、ログインのタスクで決める（行ごとに `expires_at` を持つので、同じ表に入る）。
- **明示の操作で作る理由:** クローラーやボット、ページを見るだけの人の分の行が増えない。ゲストを作る前に同意の版を受け取る形（旧版）も、あとで足せる。
- **作成に上限をかける理由:** `POST /api/session/guest` は認証なしで D1 に行を足す。上限がないと、1 つの接続元から行を増やし続けられる。0008 と同じ方式なら、開発とテストでも動き、設定がコードの外に増えない。
- **Origin を 1 か所で確かめる理由:** 旧版は、Origin の検査がルートごとにばらばらだった（`findings.md`）。`SameSite=Lax` は同じサイトの別のサブドメインからの送信を止めないので、Origin の確認も合わせて置く。
- **関数を SvelteKit から切り離す理由:** Workers のランタイムの中のテストで、SvelteKit の `RequestEvent` を作らずに、本物の D1 とヘッダーで確かめられる。

## 却下した案

- **署名した Cookie だけでセッションを持つ（D1 を読まない）。** 鍵の管理が要り、期限まで失効できない。統合や退会で、ほかのブラウザのセッションを止められない。
- **最初のアクセスでゲストを作る。** クローラーやボットの分だけ行が増える。
- **ゲストと登録者を別の表にする。** 昇格で ID が変わるか、記録が 2 つの表を指すことになる。
- **新しい ID を UUIDv7 などの時刻順の形にする。** 移す ID と形がそろわず、作った時刻は `created_at` に持つので、形で並べる利点がない。
- **ゲストの作成に上限をかけない（ルームの API のタスクに回す）。** 公開した時点で、認証なしに行を増やせる道になる。
- **Better Auth などの認証のライブラリを使う。** 旧版では内部を 3 か所差し替えて、版を上げられなくなっていた。ゲストのセッションだけなら、表 2 つと関数数個で足りる。ログイン（OAuth）を足すときに、ライブラリを使うかを改めて決める。

## まだ決めていないこと

- **期限切れのセッションを消す定期処理:** 定期処理は realtime の Worker に置く（0003）。realtime の Worker が D1 を使うか（TB-10）を決めるときに、あわせて作る。それまでは、期限切れの行は使われずに残る。
- **使われなくなったゲストのアカウント:** セッションが切れたゲストの `accounts` の行は残る（旧版と同じ。記録がその ID を指すため）。対局の記録がないまま残った行を消すかは、対局の保存（TB-10）のあとで決める。
- **旧版からの切り替え:** 旧版の `user.id` を `accounts.id` に、使える `guest_sessions`（期限内で、登録済みでないもの）を `sessions` に移す。旧版の Cookie（`tetraboard-2026.guest`）を読んで新しい Cookie に付け替える処理は、データ移行のタスクで足す。旧版の登録者のセッションは移さず、もう一度ログインしてもらう。
- **ログイン（OAuth）、昇格、統合:** 決定 2 の形で足す。ログインしたときはセッションを作り直す（セッションの固定を防ぐ）。
- **同意の記録:** 規約のタスクで、ゲストの作成と同じ `batch()` に足す。
- **公開プロフィールの ID と URL:** プロフィールのタスクで決める。
- **本番の D1 の作成と、migration を当てる順番:** 最初のデプロイで手順を書く。
- **開発用の `ping`（0005、0006、0007）:** 画面の Worker が入室券を出す道（TB-9）ができたら消す。
