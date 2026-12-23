# 0008 `/ws/*` に、接続元ごとのアクセス回数の上限を Workers の Rate Limiting の binding でかける

- 状態: 採用
- 一部を [0016](0016-staging-deploy.md) で変更: 決定 1 の `WS_RATE_LIMITER` の namespace（ステージングは `2001`、それ以外は `1001`）
- 一部を [0117](0117-connection-count-limit.md) で変更: 「まだ決めていないこと」の、同じ人が多くの接続を同時に開くことの制限を決める
- 一部を [0137](0137-reconnect-spread.md) で変更: 「まだ決めていないこと」の、つなぎ直しの方法を決める
- 日付: 2026-12-16

## 状況

[0007](0007-room-websocket.md) で、realtime の Worker に公開の道 `/ws/rooms/:roomId` ができた。知らないルーム名で叩かれてもストレージは残らないが、叩かれるたびに Worker から `GameRoom` が呼ばれ、Durable Object が起動して、その分の処理の費用がかかる。本番の道を切り替える前に、同じ接続元から大量に叩かれても、その多くが Durable Object に届かないようにしたい。

上限をかける方法は 2 つある。

- **Workers の Rate Limiting の binding**（[Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)）。Worker のコードの中で `env.X.limit({ key })` を呼び、`{ success }` を受け取る。
  - 設定は `namespace_id`（アカウントの中で一意の正の整数の文字列）、`simple.limit`、`simple.period` で、period は 10 秒か 60 秒だけ（[Configuration](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/#configuration)）。
  - 数は Cloudflare の拠点ごとに数え、拠点の間では合算しない（[Locality](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/#locality)）。
    > Rate limits that you define and enforce in your Worker are local to the Cloudflare location that your Worker runs in.
  - 上限はおおよそで、拠点の中でも少し超えて通ることがある（[Accuracy](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/#accuracy)）。
    > The Rate Limiting API provides an approximate limit.
  - 数は手元の値を使うので、待ち時間はほとんど増えない（[Performance](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/#performance)）。
  - キーには IP アドレスを勧めていない。多くの人が 1 つのアドレスを分け合うことがあるため（[Best practices](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/#best-practices)）。
  - ダッシュボードには出ない（[Monitoring](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/#monitoring)）。
  - `cf` の設定（0005）では `bindings.rateLimit({ namespace, simple: { limit, period } })` と書け、`cf workers types` が `RateLimit` の型を付ける。
  - 開発とテストでは miniflare が実際に数える。窓は壁時計に揃えた固定の窓（`Math.floor(Date.now() / period)`）で、テストの偽の時計（`vi.useFakeTimers`）は効かない。
- **Cloudflare のダッシュボードの rate limiting の規則**（WAF、[Rate limiting rules](https://developers.cloudflare.com/waf/rate-limiting-rules/)）。Worker より前で断るので、Worker の費用もかからない。
  - Free の plan では、規則は 1 つ、数える期間と断る期間は 10 秒だけ、数える単位は IP だけ（[Availability](https://developers.cloudflare.com/waf/rate-limiting-rules/#availability)）。期間の長さを選べるのは Pro 以上。
  - 設定はコードの外にあり、開発とテストでは動かない。

いまの接続の流れは、ブラウザが画面の Worker から入室券（0007）を受け取り、`/ws/rooms/:roomId?ticket=...` へつなぐ。アカウント（ゲストとログイン）はまだ無く、接続のときに分かる接続元の手がかりは IP アドレスだけ。

## 決定

### 1. Workers の Rate Limiting の binding で、realtime の Worker の `fetch` の入口でかける

- `apps/realtime/cloudflare.config.ts` に binding `WS_RATE_LIMITER` を足す。
  - `namespace`: `"1001"`。アカウントの中で一意にする。ほかの Worker で rate limiting の binding を足すときは、別の番号にする。
  - `simple`: `{ limit: 60, period: 60 }`（同じ接続元から、同じ拠点で、60 秒に 60 回まで）。
- realtime の Worker の `fetch` は、道が `/ws/` で始まるとき、道の照合と `GameRoom` を呼ぶ前に `limit` を呼ぶ。`success` が `false` なら、`429`（`Retry-After: 60`）を返し、Durable Object を呼ばない。
- `/ws/` で始まらない道は数えずに、今までどおり 404 を返す。Durable Object を呼ばないので、数える理由がない。
- ダッシュボードの規則は、いまは使わない（「却下した案」）。そのため、デプロイの手順に書き足すことはない。

### 2. キーは接続元の IP アドレスにする。IPv6 は /64 にまとめる

- キーは `CF-Connecting-IP` の値から作る。
  - IPv4 は、そのアドレスにする。
  - IPv6 は、先頭の 64 ビット（/64）にまとめる。1 つの回線に /64 が割り当てられることが多く、アドレスを 1 つずつ変えて上限を逃れられないようにするため。
- `CF-Connecting-IP` が無いとき（開発の Vite とテスト）は、すべて同じ 1 つのキーにまとめる。本番では Cloudflare が必ず付ける。
- ゾーンの Pseudo IPv4 の設定が「Overwrite Headers」でないことを前提にする。Overwrite Headers にすると、`CF-Connecting-IP` が IPv6 のアドレスから作った IPv4（`240.x.x.x`）に書き換わり、本当の IPv6 は `CF-Connecting-IPv6` に移る（[Pseudo IPv4](https://developers.cloudflare.com/network/pseudo-ipv4/)）。そのときは /64 のまとめが効かない。既定は Off。最初のデプロイで、tetraboard.net のゾーンの設定を確かめる。
- キーには、上の値の前に `ws:` を付ける。後で同じ namespace でほかのものを数えることになっても、混ざらないようにするため。

### 3. 値の根拠

ふつうの対局で、1 つの接続元が 60 秒に開く接続は、多くて 10 回程度と見積もる。

- 対局の画面を開くと 1 回つなぐ。対局中は接続を保つので、つなぎ直さない（Hibernation、0007）。
- 切断からのつなぎ直しは、画面の側で間隔を延ばしながら（1、2、4、8、16 秒…）試すことにする。60 秒で 6 回程度。つなぎ直しの方法は画面を作るときに決めるが、この上限に収まるようにする（「まだ決めていないこと」）。
- タブを再読み込みする、別のタブで開く、観戦するルームを次々に変える、のような操作を足しても、1 人で 60 秒に 60 回には届かない。
- 学校や携帯の回線（CGNAT）では、多くの人が 1 つの IP アドレスを分け合う。上限を 1 人の分の約 6 倍にして、同じ拠点・同じアドレスで数人が同時につなぎ直しても断られないようにする。

費用の側では、上限が 60 回/60 秒なら、1 つの接続元から届く Durable Object の呼び出しは、1 つの拠点で 1 日に約 8.6 万回まで。止めたいのは、1 つの接続元から毎秒何百回も叩かれる形で、それは確実に断られる。

上限に引っかかる人が出たら、値を上げる。拠点ごとに数えること、おおよその値であることから、上限を小さくして細かく合わせることはできない。

### 4. テスト

- 入口の処理を、`fetch` から、上限（`limit` を持つもの）と `GameRoom` の namespace（`getByName` を持つもの）を受け取る関数に分ける。テストでは偽物を渡し、上限を超えたときに `429` を返し、`getByName` が呼ばれないことを確かめる。上限の中なら `getByName` に渡ることも確かめる。時計や窓に左右されない。
- キーの作り方（IPv4、IPv6 の /64、ヘッダーが無いとき）は、関数のテストで確かめる。
- `exports.default.fetch` を通したテストでも、miniflare の binding が実際に効くことを 1 つ確かめる。同じ `CF-Connecting-IP` で、上限を超えるまでつなぎ、`429` が返ることを見る。窓は壁時計で区切られるので、途中で窓が変わっても必ず `429` に届くように、`limit` の 2 倍より多く送る。
- テストの binding の数は、テストの間で消えるとは限らない。ほかのテスト（`room-socket.test.ts`）が同じキーを分け合うと、テストが増えたときに上限に届いて落ちる。そのため、`/ws/*` を叩くテストは、テストごとに別の `CF-Connecting-IP` を付ける。
- 開発でも binding は miniflare で動き、本番と同じ値で数える。開発で引っかかることはふつう無い。

## 理由

- **binding にする理由:**
  - コードと一緒に変わり、開発とテストでも動く。上限を超えた接続が Durable Object に届かないことを、テストで確かめられる。
  - plan に左右されない。Free の plan のダッシュボードの規則は 10 秒の窓と 10 秒の遮断だけで、つなぎ直しが少し重なっただけでも引っかかりやすく、引っかかっても 10 秒で解ける。
  - 設定をコードの外に増やさない。
- **Worker の費用が残ることについて:** binding では、断る接続にも Worker の呼び出しがかかる。ただ、Worker の呼び出しは Durable Object の起動よりずっと安く、断るのにかかる時間も短い。止めたいのは Durable Object の起動の分。
- **IP アドレスをキーにする理由:** 文書は IP アドレスを勧めていないが、接続のときに分かる手がかりはそれしかない。入室券は 1 回で使い終わり、付けずに叩くこともできるので、キーにならない。ルーム名をキーにすると、名前を変えながら叩けば上限に届かない。分け合うアドレスの問題は、値を大きめにして避ける（決定 3）。
- **IPv6 を /64 にまとめる理由:** 1 つの回線が持つ /64 の中のアドレスを変えるだけで、上限を逃れられるため。
- **`/ws/` で始まる道だけ数える理由:** 上限は Durable Object を守るため。ほかの道は Durable Object に届かない。

## 却下した案

- **ダッシュボードの rate limiting の規則だけにする。** 開発とテストで動かず、確かめられない。Free の plan では窓が 10 秒だけで、設定がコードの外に増える。
- **binding とダッシュボードの規則の両方にする。** Worker の呼び出しの費用まで止めたいほどの量は、いまは見込んでいない。量が増えたら、plan とあわせて決める。
- **Durable Object で、すべての拠点をまとめて正確に数える。** 数えるために Durable Object を呼ぶことになり、守りたい費用と同じものがかかる。
- **ルーム名や入室券をキーにする。** 上の「理由」のとおり、名前や券を変えれば逃れられる。

## まだ決めていないこと

- **つなぎ直しの方法:** 画面を作るときに決める。間隔を延ばしながら試し、この上限（60 秒に 60 回）に届かないようにする。
- **同じ人が多くの接続を同時に開くことの制限:** 0007 のとおり、公開する前に決める。この ADR は、接続を開く回数を数えるだけで、開いたままの数は数えない。
- **画面の Worker の API（入室券を出す道など）の上限:** その道を作るタスクで決める。
- **環境ごとの namespace の番号:** 同じアカウントで同じ `namespace_id` を持つ binding は、別の Worker でも、拠点ごとに同じキーの数を分け合う（[Configuration](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/#configuration)）。検証用などの環境を同じ `cloudflare.config.ts` から作ると、`"1001"` のままでは本番と数を分け合う。環境を分けるときは、namespace の番号も環境ごとに分ける。番号の割り当てをどこに書くかは、最初のデプロイで決める。
- **ダッシュボードの規則を足すか:** 本番で量を見てから、plan とあわせて決める。
