# 0110 HTML の応答を Cloudflare に書き換えさせない

- 状態: 採用
- 日付: 2026-12-22

## 状況

新版の利用状況の計測は、自分の Worker から書く形に決めた（TB-93）。Cloudflare の Web Analytics は使わない。

ところが、ステージングのページの HTML には、Web Analytics の beacon のスクリプトが `</body>` の前に差し込まれていた。差し込まれるのは、ブラウザーらしい要求（ページの移動）のときだけである。旧版の本番と同じゾーンで、Web Analytics の自動の設定が有効になっているためと見られる。

Cloudflare は応答の CSP ヘッダーを読み、差し込むスクリプトに同じ nonce を付ける。そのため、[0094](0094-security-headers.md) の CSP（`script-src 'self' 'nonce-…'`）はこの差し込みを止めない。送り先は自分のオリジンの `/cdn-cgi/rum` なので、`connect-src 'self'` も通る。0094 の決定 4 にある「自動の埋め込みは CSP で止まる」は誤りだった。

ゾーンの設定は旧版の本番と共有している。新版の作業では、ゾーンの設定を変えない。

## 決定

1. 画面の Worker の `handle` は、HTML の応答（`Content-Type` が `text/html`）の `Cache-Control` に `no-transform` を足す。ルートが付けた値は残し、`no-transform` だけを後ろに足す。HTML でない応答（JSON、画像、`__data.json`）には足さない。静的なファイルは Worker を通らず、差し込みもない。
2. `no-transform` があると、Cloudflare は HTML を圧縮しない。その代わりに、デプロイした Worker（ステージングと本番）が圧縮の方式を選ぶ。
   - 方式は、利用者が送った `Accept-Encoding` から br、gzip の順に選ぶ。値は `request.cf.clientAcceptEncoding` から読む（Cloudflare は Worker に渡す前に `Accept-Encoding` を書き換えるため）。読めないときは `Accept-Encoding` を読む。
   - 選んだ方式を `Content-Encoding` に付けると、ランタイムが本文を圧縮する（`encodeBody` の既定の `automatic`）。`Vary: Accept-Encoding` も付ける。
   - どちらも受け取れない利用者には、圧縮せずに送る。
   - 本文のない応答（HEAD、204、304）と、もう `Content-Encoding` が付いている応答には付けない。
3. 手元の開発サーバー（`DEPLOY_ENV` が staging でも production でもない）では、圧縮を頼まない。開発サーバーは、圧縮した本文を Node の側で元に戻しながら `Content-Encoding` だけを残すので、ブラウザーが本文を読めなくなる。
4. ゾーンの Web Analytics の設定は変えない。旧版の Web Analytics はそのまま動く。切り替えのあとに新版のページに beacon がないことを確かめる行を、[切り替えの手順](../cutover.md)に足す。

## 理由

- **ヘッダーで止める理由:** Cloudflare の文書（Web Analytics の Get started と FAQ）には、`Cache-Control` に `no-transform` があると beacon を自動で差し込まない、とある。新版の応答だけに効き、旧版と共有するゾーンの設定に触れずに済む。コードと一緒にテストでき、戻すときもこの変更を戻すだけで済む。
- **Worker で圧縮する理由:** ステージングで測った HTML は、非圧縮で 12〜51 KB、gzip で 3〜6 KB だった。圧縮しないと、最初に開いたページで 1 ページあたり最大で約 45 KB 増える。画面の中の移動は `__data.json`（JSON）なので影響はない。しかし、最初の表示はスマートフォンの回線で待つ時間に効くので、転送量を前と同じに保つ。
- **ほかに止まるもの:** Cloudflare の文書によると、`no-transform` があると Polish と、Bot の JavaScript Detections の差し込みも止まる。新版はどちらも HTML には使っていない。また、Cloudflare は `Content-Length` を消さなくなる。`no-transform` はキャッシュしてよいかどうかを変えないので、キャッシュの扱いは今のまま。

## 却下した案

- **`no-transform` だけを付け、圧縮はしない。** 変更は最も小さく、二重の圧縮も起きない。ただ、上のとおり最初に開いたページの転送量が数倍になる。Worker の側の圧縮に問題が出たときは、この形に戻す（決定 2 だけを外す）。
- **静的なファイルの `_headers` で付ける。** Cloudflare の文書によると、`_headers` は静的なファイルの応答にしか効かず、Worker が作る応答には効かない。新版の HTML はすべて Worker が作る。
- **`Cache-Control` のほかの組み合わせ（`private` など）。** 差し込みを止めると文書にあるのは `no-transform` だけである。
- **CSP の nonce をやめて hash にし、差し込まれたスクリプトを CSP で止める。** 差し込み自体は止まらず、ページごとに CSP の違反がコンソールに出る。また、Cloudflare が今後 hash にも合わせてきたら止まらなくなる。SvelteKit の `auto` から外れるので、[0094](0094-security-headers.md) の CSP の作りも変わる。
- **Worker の中で HTMLRewriter を使ってスクリプトを消す。** 差し込みは Worker が応答を返したあと、Cloudflare の端で起きるので、Worker からは消せない。
- **ゾーンの設定で止める（Web Analytics の Rules で新版のホストを除く、Configuration Rules で切る）。** 旧版の本番と共有するゾーンの設定を変えることになる。設定はコードと一緒に確かめられない。ヘッダーで止まらなかったときの次の手として、オーナーの作業で行う。

## まだ決めていないこと

- `no-store, no-transform` の組み合わせで差し込みが止まるかどうか。文書の例は `public, no-transform` だけなので、ステージングに出たあとに確かめる。止まらなければ、ゾーンの設定で止める手順を切り替えの手順に足し、オーナーに頼む。
- Worker の側の圧縮が、門番（[0096](0096-gatekeeper.md)）の service binding を通しても二重にならないか。また、門番が `request.cf.clientAcceptEncoding` を新版へ渡せるか（渡せないと、Cloudflare が書き換えた `Accept-Encoding` から方式を選ぶ）。どちらもステージングで確かめる。
- 門番が自分で返す画面と、門番が通す旧版の HTML には `no-transform` が付かない。門番の画面の CSP には nonce がないので、差し込まれたスクリプトは CSP で止まり、console に違反が出る。切り替えの期間だけのことなので、そのままにする。
