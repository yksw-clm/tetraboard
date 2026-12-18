# 0017 画面の Worker は、`vite build` で作った Build Output を `--prebuilt` でデプロイする

- 状態: 採用
- 日付: 2026-12-18

## 状況

[0016](0016-staging-deploy.md) で、ステージングへのデプロイは `cloudflare.config.ts` の `mode` で環境を選び、オーナーは `cf deploy --mode staging`、CI は `cf workers versions create --mode staging` を実行すると決めた。

最初のデプロイで、realtime の Worker はこのとおりに通ったが、画面の Worker（`apps/web`）では、dry run を含めて次のエラーで止まった。

```text
The detected command `vite build` does not currently support `--mode`.
```

分かっていることは次のとおり。

- `cf`（1.1.0）は、ビルドの前にプロジェクトの framework を調べる。framework のビルドのコマンドがあって `--mode` が渡され、その framework が mode に対応していない（`supportsMode` が偽）と、ビルドの前に止める。
- `cf` は `apps/web` を SvelteKit と判定する。SvelteKit は mode に対応していない扱いになっている（Vite と Astro は対応している扱い）。`apps/web` の `@sveltejs/kit` は 3 系で、`cf` が知っている major（2 系まで）より新しい。
- realtime の Worker では、`cf` は framework のビルドのコマンドを使わず、`build` のスクリプト（`vite build`）に `--mode staging` を付けて任せるので、止まらない。
- `apps/web` で `vite build --mode staging` を直接実行すると、`@sveltejs/adapter-cloudflare`（10 系）が `cloudflare.config.ts` を `staging` の mode で読み、`.cloudflare/output` に Build Output を書く。Build Output には、Worker の名前、D1、カスタムドメイン、`workersDev`・`previewUrls`、`DEPLOY_ENV` が `staging` の値で入り、作ったときの mode（`staging`）も記録される。
- `cf deploy` と `cf workers versions create` は、`--prebuilt` を付けると、ビルドをせずに今ある Build Output を使う。`--mode` も付けると、Build Output に記録された mode と違うときに止まる。

あわせて、0016 の「状況」にある「旧版の本番の画面の Worker は `tetraboard-web` という名前」は、今のアカウントには当てはまらないことが分かった。今のアカウントにある旧版の Worker は `tetraboard-2026`、`tetraboard-dev`、`tetraboard-web-dev`、`tetraboard-ai-dev`、`tetraboard-ai-prod` である。

## 決定

### 1. 画面の Worker は、`vite build --mode <mode>` で Build Output を作ってから、`cf` に `--prebuilt --mode <mode>` で渡す

- オーナーが手元で当てるとき（0016 の決定 3）は、`apps/web` で `vite build --mode staging` のあと、`cf deploy --prebuilt --mode staging` を実行する。dry run も同じ順で、`--dry-run` を足す。
- CI（0016 の決定 4）は、`apps/web` で `vite build --mode staging` のあと、`cf workers versions create --prebuilt --mode staging` を実行する。2 つは同じジョブの同じチェックアウトで続けて実行し、`vite build` の段にも `D1_DATABASE_ID` を渡す。
- `--prebuilt` でも `--mode staging` は省かない。Build Output の mode と違う mode でデプロイしようとすると `cf` が止まるので、取り違えを防げる。`--mode` を省くと、`cf` は Build Output の mode を照らし合わせずにそのまま上げる。
- 環境を `mode` で選ぶこと（0016 の決定 2）と、名前・D1・ドメインの値は変えない。
- realtime の Worker は、0016 のとおり `cf` にビルドを任せる。
- `cf` が SvelteKit 3 系の mode に対応したら、0016 の形に戻すかを考える。

### 2. 0016 の旧版の Worker の名前の記述を正す

- 今のアカウントにある旧版の Worker は `tetraboard-2026`、`tetraboard-dev`、`tetraboard-web-dev`、`tetraboard-ai-dev`、`tetraboard-ai-prod` で、`tetraboard-web` はない。
- 名前のテストの旧版の名前の一覧には、`tetraboard-web` を残す。[0005](0005-realtime-worker.md) で画面の Worker に付けていた名前で、ほかの一覧の名前と同じく、新版の資源の名前に使わない。

## 理由

- **`vite build` を直接使う理由:** SvelteKit の adapter が `cloudflare.config.ts` を mode 付きで読み、`cf` が読める Build Output を書くので、`cf` の framework の判定を通さずに、同じ設定でデプロイできる。依存を足さず、画面の構成も変えない。
- **`--prebuilt` でも `--mode` を付ける理由:** Build Output の mode と照らし合わせて、違う環境の Build Output を上げるのを防ぐため。`--mode` を省くと、この照らし合わせが行われない。

## 却下した案

- **`@cloudflare/vite-plugin` を入れて、`cf` に Vite として扱わせる。** SvelteKit の adapter と役目が重なり、画面の組み立てを変えることになる。依存も増える。
- **`mode` を使わずに、環境変数などで環境を選ぶ。** 0016 の決定 2 を変えることになり、2 つの Worker で選び方が分かれる。
- **`cf` が SvelteKit 3 系の mode に対応するのを待つ。** いつになるか分からず、その間ステージングに画面を出せない。
