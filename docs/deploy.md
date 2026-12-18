# ステージングへのデプロイ

ステージングは `next.tetraboard.net` で公開します。画面は `tetraboard-staging-web`、同じホストの `/ws/*` は `tetraboard-staging-realtime` が受け、2 つの Worker は D1 の `tetraboard-staging` を使います。画面の応答には検索に載せないためのヘッダーを付けます。構成の理由と 2027 年 3 月の切り替えの下書きは [ADR 0016](adr/0016-staging-deploy.md) にあります。

## 初回の準備（オーナー）

1. Cloudflare ダッシュボードで `tetraboard.net` の DNS レコードを開き、`next.tetraboard.net` のレコードがないことを確かめます。
2. Cloudflare ダッシュボードの **Workers & Pages → D1** で `tetraboard-staging` を作り、データベースの ID を控えます。
3. CI 用の API トークンを作ります。対象のアカウントに **Workers Scripts** と **D1** の編集権限を付けます。ゾーンの権限は付けません。CI にはアカウント ID も渡します。 [Cloudflare の CI 手順](https://developers.cloudflare.com/cf/ci/)
4. GitHub の **Settings → Environments** で `staging` を作ります。デプロイを許すブランチを `main` に絞り、Environment の Secrets に `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID`、Variables に `D1_DATABASE_ID` を登録します。
5. リポジトリのルートで `bun install --frozen-lockfile` を実行し、次の順番で設定を当てます。最初の `cf deploy` で `GameRoom` の Durable Object と `next.tetraboard.net/ws/*` の route を作り、次の `cf deploy` で `next.tetraboard.net` のカスタムドメインを作ります。各 dry run で、Worker の名前、D1 の参照先、route またはカスタムドメインを確かめてから実際に反映します。

   ```sh
   apps/web/node_modules/.bin/cf auth login
   export D1_DATABASE_ID='<手順 2 で控えた ID>'
   apps/web/node_modules/.bin/cf d1 migrations apply "$D1_DATABASE_ID" --dir apps/web/migrations

   (cd apps/realtime && bun run cf deploy --mode staging --dry-run)
   (cd apps/realtime && bun run cf deploy --mode staging)
   (cd apps/web && bun run cf deploy --mode staging --dry-run)
   (cd apps/web && bun run cf deploy --mode staging)
   ```

   ダッシュボードで `next.tetraboard.net` のカスタムドメインと DNS レコード、`next.tetraboard.net/ws/*` の route を確認します。旧版で使う `tetraboard.net`、`www.tetraboard.net`、`dev.tetraboard.net` の route や DNS が変わっていないことも確認します。

6. <https://next.tetraboard.net> でゲストとして入り、1 局指して、対局を終えられることを確かめます。
7. 以後は `main` へのマージ後、CI が成功したコミットを GitHub Actions がデプロイします。必要なら **Actions → Deploy staging → Run workflow** で `main` を選んで手動で実行できます。

## デプロイとマイグレーション

CI は D1 のマイグレーションを当て、realtime、画面の順で Worker の版を上げて切り替えます。途中で失敗した場合はそこで止まり、完了した手順の変更は残ります。

- D1 のマイグレーションは 1 つ前の版のコードでも動くようにします。列や表は先に足せます。削除、改名、意味の変更は、古い列や表を使うのをやめる PR を先に出し、次の PR で行います。
- Durable Object の SQLite にあるルームの表の移行も同じ順序で行います。
- route やカスタムドメインを変えるとき、Durable Object の class を追加、改名、削除するときは、オーナーが対象アプリで `cf deploy --mode staging` を実行します。CI が Durable Object の class の変更で失敗した場合も、同じ手順で反映します。初回と同じように、先に `--dry-run` で変更を確かめます。

## 前の版に戻す

Cloudflare ダッシュボードの **Workers & Pages → 対象の Worker → Deployments** で、直前に動いていた版のメニューから **Rollback** を選び、トラフィックを 100% 戻します。画面を先に、realtime をそのあとに戻します。CLI で戻す場合は、対象アプリのディレクトリから次を実行します。`<Worker 名>` と `<前の版の ID>` を、ダッシュボードで控えた値に置き換えます。 [Cloudflare のロールバック手順](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)

```sh
bun run cf workers deployments create --worker '<Worker 名>' --strategy percentage --versions '[{"version_id":"<前の版の ID>","percentage":100}]'
```

戻したあと、原因を直すか変更を戻す PR を出します。次に `main` にマージすると、そのコミットが自動でデプロイされます。

D1 のマイグレーションは、修正するマイグレーションを足して直します。データを戻すときは Time Travel を使い、`apps/web` で次を実行します。復元先の時刻よりあとに書き込まれたデータは失われます。ステージングのデータが壊れたときは、消して作り直すこともできます。 [Cloudflare の Time Travel の手順](https://developers.cloudflare.com/d1/reference/time-travel/)

```sh
bun run cf d1 time-travel restore "$D1_DATABASE_ID" --timestamp '<復元先の時刻（ISO 8601）>'
```
