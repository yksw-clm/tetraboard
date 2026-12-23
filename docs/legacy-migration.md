# 旧版からのデータ移行

2027 年 3 月末の切り替えで、旧版（旧リポジトリ `yksw-clm/tetraboard-2026`）の D1 から新版の D1 へデータを一度だけ移す。判断とその理由は [ADR 0028](adr/0028-legacy-data-migration.md) に書いた。この文書には、表の対応、棋譜の変え方、検算の項目を書く。当日の手順と戻し方は [切り替えの手順書](cutover.md) にある。

件数などの事業の数字は、この文書にも道具のログにも書かない。件数はリポジトリの外のレポートに書く。

## 道具の構成

道具は `scripts/legacy-migration/` に置く。各段は、前の段のファイルを読んでファイルを書く。

| 段         | 入力                                               | 出力                                                             |
| ---------- | -------------------------------------------------- | ---------------------------------------------------------------- |
| 1 書き出し | 旧版の D1（SELECT だけ）                           | 表ごとの JSON Lines、書き出しの時刻                              |
| 2 変換     | 1 の出力、BOT のアカウントの一覧（リポジトリの外） | 新版の表ごとの行、対局の分類（移す、または除く理由）、照合の結果 |
| 3 投入     | 2 の出力                                           | 新版の D1 に入れる SQL（アカウントは 1 文あたり 90 KB 以下）     |
| 4 検算     | 2 の出力、新版の D1                                | 検算の結果（すべて一致すれば成功、1 つでも違えば失敗）           |

- 旧版の D1 は、D1 の読み取りだけの権限を持つ API トークンで読む。書き込みとスキーマの変更をする道はつくらない。
- BOT の一覧はリポジトリの外のファイルで渡す。旧版の D1 の読み取りのトークンは環境変数で渡す。
- 同じ書き出しのファイルと BOT の一覧から、何度流しても同じ出力になるようにする。書き出しは表ごとの鍵で並べる（[ADR 0100](adr/0100-legacy-migration-stages.md)）。変換した対局は `(started_at, id)`、アカウントは `id` で並べる。
- 書き出しの時刻（本番では旧版を読み取り専用にした時刻）を 1 の出力に記録する。2 から後の段の「期限内」などの判定は、流した時刻ではなく、この時刻で決める。
- 2 から後の段は、旧版のリポジトリも旧版のエンジンも使わない。照合の期待値は、旧版が保存した `record_json` の `game`（最終局面と `result`）から取る。

## 作業ディレクトリの置き場所と消す時期

本番のデータを使うときは、[D1 のバックアップと同じ置き方](d1-backup.md#2-危ない作業の前に書き出す)で、作業ディレクトリ（`--work`）をオーナーの Mac のパスワード付きの暗号化したディスクイメージの中に置く。リポジトリ、クラウドの共有の置き場所、チャットには置かない。中身を PR、チャット、課題に貼らない。

本番の分は、切り替えから 30 日後の比べ合わせが済んだその日に消す。本番のデータを使ったリハーサルの分は、確かめが終わったその日に消す。作り物だけの作業ディレクトリはこの決まりの外とする。

## 移行の道具

`bun run legacy-migration` にコマンドとオプションを続ける。すべてのコマンドで `--work <dir>` にリポジトリの外の作業ディレクトリを指定する。作り直す段の出力や同名のレポートが既にあるときは `--force` を付ける。`--force` で投入の段を作り直すと、`load/` の中を入れ替える。行の値をログに出さず、件数はレポートに書く。[ADR 0046](adr/0046-legacy-account-migration-tool.md)

| コマンド                                    | 入力と指定                                                                                                                                                        | 出力                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `precheck`                                  | `export` と同じ旧版の D1 と環境変数                                                                                                                               | `reports/precheck.json` に待てば消える件数とリハーサルで確かめる件数                                                                                                                                                                                                                                                                                                                                                                                          |
| `export --exported-at <ISO 8601>`           | 旧版の D1。環境変数 `LEGACY_CF_ACCOUNT_ID`、`LEGACY_D1_DATABASE_ID`、`LEGACY_D1_TOKEN` を渡す。時刻は旧版を読み取り専用にした時刻を指定する。省くと開始時刻になる | `export/` の `user.jsonl`（`publicProfileId`、`name`、`username`、`avatarPresetId`、`updatedAt`、`isAnonymous`、`guestNameCustomized` を含む）、`account.jsonl`、`guest_sessions.jsonl`、`guest_account_merges.jsonl`、`matches.jsonl`、`match_event_chunks.jsonl`、`match_participant_accounts.jsonl`、`elo_rating_changes.jsonl`、`skill_rating_changes.jsonl`、`tournaments.jsonl`、`tournament_entries.jsonl`、`tournament_scores.jsonl`、`manifest.json` |
| `synth --seed <整数> --accounts <整数>`     | 作り物のデータを作るための種とアカウントの数                                                                                                                      | `export` と同じ出力と `bots.txt`                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `convert --bots <file>`                     | `export/` と BOT の一覧。内部 ID を 1 行ずつ書く。空行と `#` で始まる行は読み飛ばす                                                                               | `convert/` の `accounts.jsonl`、`account_identities.jsonl`、`account_merges.jsonl`、`sessions.jsonl`、`legacy_profile_ids.jsonl`、`profiles.jsonl`、`handle_history.jsonl`、`manifest.json` と `reports/convert.json`                                                                                                                                                                                                                                         |
| `convert-matches --bots <file>`             | format 2 の `export/`、`convert/`、`convert` と同じ BOT の一覧。大会の選択は `--tournament-choices <file>`（省略可）                                              | `convert-matches/` と `reports/convert-matches.json`                                                                                                                                                                                                                                                                                                                                                                                                          |
| `load [--apply <接続先> [--require-empty]]` | `convert/` の行。投入する D1 にはマイグレーションを先に当てる                                                                                                     | `load/0001-accounts.sql` から始まる連番の SQL。1 ファイルに 1 文                                                                                                                                                                                                                                                                                                                                                                                              |
| `verify <接続先>`                           | `convert/` と投入先の D1                                                                                                                                          | `reports/verify.json` に検算項目ごとの一致と不一致の数                                                                                                                                                                                                                                                                                                                                                                                                        |
| `cleanup [--apply <接続先>]`                | `convert/` の行                                                                                                                                                   | `load/cleanup.sql`                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `check-identities <接続先>`                 | `export/account.jsonl` と新版の D1                                                                                                                                | `reports/check-identities.json` にログイン手段ごとの D1 の行数と、書き出しにあった数                                                                                                                                                                                                                                                                                                                                                                          |
| `export-avatars`                            | 同じ時点の `export/` と旧版の D1                                                                                                                                  | `export-avatars/` に画像キーと削除対象のキー                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `synth-avatars --seed <n>`                  | 作り物の `export/` と `bots.txt`                                                                                                                                  | `export-avatars/` と `legacy-avatars/`                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `convert-avatars`                           | `export-avatars/` と `convert/`                                                                                                                                   | `convert-avatars/candidates.jsonl` と除いた理由ごとの数                                                                                                                                                                                                                                                                                                                                                                                                       |
| `copy-avatars`                              | 候補と旧版の R2 か作り物の画像                                                                                                                                    | `copy-avatars/copied.jsonl` と通らなかった理由ごとの数                                                                                                                                                                                                                                                                                                                                                                                                        |
| `load-avatars [--apply <接続先>]`           | コピーした画像の一覧                                                                                                                                              | `load-avatars/load.sql`。投入時は件数の控えと事前の確かめも保存                                                                                                                                                                                                                                                                                                                                                                                               |
| `verify-avatars`                            | コピーした画像の一覧と新版の D1・R2                                                                                                                               | `reports/verify-avatars.json`                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `cleanup-avatars`                           | 作り物の画像の一覧と投入前の控え                                                                                                                                  | `load-avatars/cleanup.sql`。適用時は新版の D1 と R2 を戻す                                                                                                                                                                                                                                                                                                                                                                                                    |
| `reconcile-images`                          | 新版の D1 と R2                                                                                                                                                   | `reports/reconcile-images.json`。適用時は D1 の不整合を直す                                                                                                                                                                                                                                                                                                                                                                                                   |

手元の接続先は `--local` で指定する。`apps/web` の `bun run db:migrate` と同じ D1 を使う。リモートの接続先は `--database <ID> --database-name <名前> --remote` で指定する。道具は、D1 の名前が一致したときだけ接続する。リモートへの `--apply` には `--yes` も付ける。

書き出しと変換の manifest には `synthetic` の印が要る。作り物の本人 ID は `synthetic-` で始まり、実データの本人 ID はこの接頭辞を持たない。リモートへの書き込みは、`cf d1 get` で読んだ実際の D1 名で確かめる。作り物の書き込み先は `tetraboard-staging-apac`、実データは `tetraboard-prod` に限る。旧版の読み取り元と同じ D1 には書き込めない。実データをリモートに入れるときは、読み取り元の D1 の指紋が入った書き出しを使う。`cleanup` は作り物だけで使う。

移行はアカウントの段（`accounts`、`handle_history`、`profiles`、`account_identities`、`account_merges`、`sessions`、`legacy_profile_ids`）から始め、画像の段、対局の段の順に流す（ADR 0114）。段の順は道具の `stages.ts` の `migrationStages` で決める。段は `load`、`verify`、`cleanup` の `--stage accounts`、`--stage avatars`、`--stage matches` で選ぶ。省くとアカウントの段を使う。`load-avatars`、`verify-avatars`、`cleanup-avatars` は `--stage avatars` と同じ。対局の段の SQL は `load-matches/`、レポートは `reports/preflight-matches.json`、`reports/verify-matches.json`、`reports/cleanup-matches.json` に書く。後片付けは投入の逆順（対局、画像、アカウント）に行う。前の段を投入し直す、検算し直す、または後片付けするときは、先に後ろの段を後片付けする。同じ D1 に後ろの段の控えが残っている間は、前の段の `load --apply`、`verify`、`cleanup --apply` を断る。

`precheck` は待てば消える数を `reports/precheck.json` の `wait` に書く。閉じていない対局中（`closed = 0 AND status = 'playing'`）のルーム、席、参加者の `pending`、Elo と OpenSkill の保存待ち、未完了の退会を数える。この数がすべて 0 なら終了コード 0、それ以外は 1 を返す。

待っても消えない数は `review` に書く。閉じていない対局中以外（`closed = 0 AND status <> 'playing'`）のルームの状態ごとの数、プロフィールの 7 項目と大会の 5 項目を数える。プロフィールは変換の決まりを SQL で近似し、確かな判断は変換で行う。ログイン手段がある人のひとことはコードポイント数、制御文字、URL らしい形で近似し、好きなゲームは値が JSON の配列かを確かめる。どちらも件数だけを出す。大会ではゲストと統合先の両方のエントリーが移す対象のときの重なり（`tournament_merged_collision`）、退会済みを除いた旧版の `user` にないアカウントのエントリー、対象外のゲームの大会、確定した大会のうち番号が NULL・1 以上の整数でない・ほかの確定した大会と重なる行（`tournament_invalid_number`）、公開したが確定していない大会（`tournament_unfinalized_published`）を数える。BOT の一覧は `precheck` では持たないので、BOT かどうかは見ない。BOT は変換で除いて数える。端末には判断と 0 でない項目名だけを出し、同じ作業ディレクトリで流すとレポートを更新する。

`precheck` は文を 1 つずつ、1 要求で送る。旧版の D1 が失敗を返したら、そこで止まる。端末には何番目の文かと Cloudflare の誤り番号だけを出し、文の名前と D1 の誤りの文面を `reports/precheck-error.json` に書く。文面は引用符の中を伏せ、200 文字までに切る。通った文の結果は `reports/precheck-progress.json` に控え、同じ作業ディレクトリで流し直すと、通った文は送らずに失敗した文から続ける。控えた結果と続きの結果は数えた時刻が違う。列の不足のような検査の違反で止まったときは控えを消し、次は初めから流す。すべて通ってレポートを書いたら、控えと誤りのファイルを消す。そのため、レポートを更新するために流し直すと、すべての文を送り直す。

`review.size` には `matches.record_json` と `match_event_chunks.events_json` の最大の長さをバイト数で書く。NULL 以外の値がなければ 0 とする。大きさの目安なので、端末の「リハーサルで確かめる」には入れない。書き出しでは、この 2 表を 1 ページ 5 行ずつ読む。precheck の最大 × 5 が数 MB を超えるなら、該当する表の 1 ページの行数をさらに減らす。

書き出しの `manifest.json` は `format` が 2 で、`tables` に全表の行数を持つ。変換はこの形の書き出しを読む。`reports/convert.json` には、道具のコミットと作業ツリーの変更の有無も出す。Git からコミットを取れないときは `commit` が NULL になる。

`load` と `cleanup` は、`--apply` を付けたときだけ SQL を流す。`load --apply` は投入前に同じ鍵を持つ行を読み、全列が一致するときに限って流し直せる。ログイン手段は本人 ID とアカウントごとのログイン手段の両方で照合する。@ID は `profiles` と `handle_history` の両方で照合する。対局の段の初回は、既存の行と鍵が重なれば、値が同じでも止める。再試行で途中まで入った棋譜は、変換した棋譜の先頭からの一部と一致すれば流し直せる。対局の段の `--require-empty` は `accounts` と `deleted_accounts` を除いた表を確かめる。衝突の数は段ごとの事前の確かめのレポートに出す。`--require-empty` を付けると、アカウント関係の 7 表がすべて空のときだけ投入する。

最初の投入前に、両方の段が書く `accounts` も含めて表全体の行数（`COUNT(*)`）を取り、`reports/baseline-<段>-<D1 の名前>-<D1 の ID>.json` に控える。手元では名前と ID をともに `local` とする。検算と後片付けで値を比べるのは、その段の変換の出力にある行とする。アカウントの段では `{ "format": 2, "stage": "accounts", "counts": { <表>: <件数> } }` の形で 7 表を控える。ID がない控え、段も ID もない控え、`format` が 2 でない控え、段が違う控えがあれば止まる。途中で止まったら、`--require-empty` を外して `--force` を付け、最初の控えを使って流し直す。アカウントの変換をやり直した場合も控えはそのまま使う。対局の段の再試行と後片付けには、最初の投入で使った変換の出力を使う。`cleanup --apply` には投入前の控えが要る。アカウントの段は作り物の変換結果と全列が一致する行だけを消す。`profiles` の NULL も列の値として比べる。`profiles` を消してから `handle_history` を消す。残ったプロフィールが使う @ID の履歴は残す。対局の段は変換の出力の主キーで対象を絞り、棋譜以外は列の値も比べる。途中まで入った棋譜は `match_id` で消す。控えとの差を段の後片付けのレポートに書き、一致すれば控えを消す。

対局の段の `load` と `verify` には、リハーサルで受け入れると決めたレートの食い違いを `--accept-rating-mismatch <file>` で渡す。一覧はリポジトリの外に置き、`reports/convert-matches-rating-mismatch.jsonl` の旧版の対局 ID（`id`）と食い違いの種類（`reason`。`ratedWithoutChanges` か `changesWithoutRated`）を空白で区切り、1 行に 1 局書く。ID と種類がともに明細と合う食い違いだけを受け入れる。空行と `#` で始まる行は読み飛ばす。投入と検算で同じ一覧を使う。省くと空の一覧として扱う。当日に一覧にない食い違い（ID が一覧にあっても種類が違うものを含む）が出たら止まる。変換レポートの合計と明細の行数が合わないときや、`unsupported_game` があるときも止まる。受け入れた食い違いの数と、一覧にない食い違いと食い違いに出てこなかった一覧の ID（数と ID そのもの）は、手元のレポート（`reports/preflight-matches.json`、`reports/verify-matches.json`）だけに書く。

アカウントと対局の投入・後片付けは、順序を保って複数の SQL 文を `cf --batch` で流す。小さい棋譜は複数局を 1 文にまとめる。大きい棋譜は初めの文で先頭を入れ、続く文で直前の長さが合うときだけ続きを足す。

対局の段の投入の最後に未集計の局をランキングに足し、後片付けの最後に残った局から集計を作り直す。集計と `tallied` を同時に書くため、集計の SQL は複数の文を 1 つのクエリとして流す（[ADR 0187](adr/0187-count-ranking.md)）。

1 文は 90 KB 以下、変数は 100 個以下。束は 24 文までで、引数は macOS では 600 KB（1 MiB から環境変数と起動時の余裕 32 KiB を引いた大きさのほうが小さければそちら）、ほかの OS では 120 KB までとする。macOS で引数が 900 KB ほどを超えると、cf が起動の直後に落ちたためである。アカウントと対局の書き込みは、すべての文が引数に収まることを最初に確かめる。投入前の照合と検算も複数の読み取りを束ねる。読み取る文字列の大きさと JSON のエスケープを見積もり、1 束の応答を 24 MB 以下に抑える。

`cf` の読み取りと、流し直しても結果が同じと明示した書き込みは、混雑、タイムアウト、429・5xx、診断のない応答の欠落などで失敗したときに 1 秒、3 秒、9 秒待ってやり直す。認証や SQL の誤り、道具の検査で見つけた違反、判別できない診断では止める。端末にはやり直した回数だけを出す。集計以外の書き込みは、各文を単独で流し直せる形にしている。束が途中まで効いたときも、打ち切った要求が遅れて実行されたときも、流し直せば同じ結果になる。

### アカウントの検算

- 変換した 7 表の行を主キーで読み、すべての列を比べる。各表の行数が、投入前に控えた行数に変換した行数を足した数と同じかを確かめる。控えがなければ検算は失敗する。
- 移したセッションは、書き出しの時刻で期限内である。アカウントがあり、ログイン手段を持たない。
- 移した統合の記録の統合元は `accounts` に存在せず、統合先は存在する。
- 移したログイン手段のアカウントが `accounts` にある。
- 移した `legacy_profile_ids` の `account_id` が、`accounts.id` か `account_merges.source_account_id` にある。
- 移した `profiles` と `handle_history` のアカウントが `accounts` にある。移した @ID ごとに `handle_history.claimed_at` が変換した作成時刻に一致し、書き出しの時刻と異なることを確かめる。

### 移した @ID の履歴の時刻

旧版の `updatedAt` は名前やアイコンを変えても進む。`profiles.updated_at` にはその時刻を UNIX ミリ秒にそろえて入れる。@ID の履歴には旧版のアカウントの `createdAt` を同じ単位にそろえて入れる。切り替えの時刻やプロフィールの更新時刻を使うと、@ID を変えていない人でも、TB-108 の変更回数の上限で最近 30 日の変更に数えられるため。

`accounts`、`handle_history`、`profiles` の順に入れる。先に履歴を入れておくと、`profiles` のトリガーは同じ @ID の行を見つけて何も足さない（[ADR 0081](adr/0081-public-player-page.md) の決定 3）。

### ステージングでの作り物のリハーサル

作り物のセッションは期限切れで定期処理が消すため、投入から検算までが毎時 23 分をまたがないように始める。

1. `cf d1 time-travel get-bookmark <ID>` で投入前のブックマークを控える。
2. `synth --seed <整数> --accounts <整数>`、`convert --bots <dir>/bots.txt`、`synth-avatars --seed <整数>`、`convert-avatars`、`convert-matches --bots <dir>/bots.txt` を順に流す。各コマンドは `bun run legacy-migration` に続け、同じ `--work <dir>` を指定する。
3. `load --stage accounts --apply --database <ID> --database-name tetraboard-staging-apac --remote --yes` を流し、`verify --stage accounts --database <ID> --database-name tetraboard-staging-apac --remote` で確かめる。続けて `copy-avatars --bucket tetraboard-staging-images --remote --from-dir <dir>/legacy-avatars` のあと、同じ接続先で `--stage avatars`（検算には `--bucket tetraboard-staging-images`）、`--stage matches` の順に投入と検算を流す。
4. `cleanup --stage matches --apply --database <ID> --database-name tetraboard-staging-apac --remote --yes` を流し、`reports/cleanup-matches.json` の差がすべて 0 であることを確かめる。続けて `--stage avatars`（`--bucket tetraboard-staging-images`）、`--stage accounts` の順に後片付けし、`reports/cleanup-avatars.json` と `reports/cleanup.json` を確かめる。
5. 再試行を確かめる回では、投入の途中で止め、`load --force --apply` で同じ段を初めから流し直す。段と接続先を同じように指定し、`verify --force` を通す。後片付けの SQL がすでにあるときは `cleanup` にも `--force` を付ける。
6. うまくいかないときは、[D1 の戻す操作](d1-backup.md#戻す操作)に沿って、控えたブックマークに Time Travel で戻す。

ステージングは、ほかの作業の確かめでもゲストのアカウントとセッションが増える。投入から検算、後片付けまでの間にほかの書き込みがあると、行数の項目（`<表>_count` と `reports/cleanup.json`）だけが外れる。そのときは、作り物の本人 ID（`synthetic-` で始まる）と変換の出力の ID が投入先に残っていないことを SELECT で確かめる。本番の切り替えとローカルの D1 には、ほかの書き込みがない。

実データを使う最初のリハーサルは、道具のマージ後の別タスクで行う。投入先は手元の空のローカル D1 に限り、`load --apply --local --require-empty` を使う。投入の前に、オーナーが新版の OAuth アプリでステージングに Google・Discord・X でログインする。そのあと、`check-identities --database <ID> --database-name tetraboard-staging-apac --remote` でステージングの D1 を読み、実データの書き出しと照合する。ステージングへの実データの投入は行わない。オーナーが旧版で持っていない手段は、オーナーのログインでは照合にならない（書き出しに同じ本人 ID がないので、いつも「なし」になる）。その手段は、旧版でその手段を持つ協力者に、本人の同意を得てステージングでログインしてもらい、照合する。作り物の本人 ID では照合しない。協力者が見つからない手段をどうするかは、まだ決めていない（[ADR 0046](adr/0046-legacy-account-migration-tool.md) の「まだ決めていないこと」）。

## 対局の分類

対局ごとに、上から順に当てはめる。

1. `unknown_shape` は JSON、必要な欄、棋譜の形式・版、チャンクのつながり、出来事の形を読めない対局。
2. `unsupported_game` は変換を登録していないゲームの対局。旧版の 6 ゲームすべてを登録したため、これらのゲームでは 0 件になる。この理由が残っている間は投入しない。対局の段の検算で 0 件を確かめる。
3. `cpu_game` は人間が 2 人以上おらず、人間が 1 人以上のレート戦にも当たらない対局。BOT は人間に数えない。同じ人の席は 1 人と数え、統合元は数えるときだけ統合先に読み替える。将棋とリバーシのレート戦は `rating.kind` が `human` か `cpu`。四人リバーシのレート戦は `fourReversiRating` があり、設定と結果がシングルスで、持ち時間が 0 秒・秒読み 30 秒か、持ち時間が 3 分・秒読みなしの局。四人将棋は `fourShogiRating` があり、同じ設定・結果・持ち時間の条件に加えて三人攻撃禁止が有効な局。
4. `replay_mismatch` は新版の規則で手順が通らないか、自動でできた出来事、最後の盤、順位の照合が合わない対局。

`convert-matches/` には `matches.jsonl`、`match_players.jsonl`、`match_events.jsonl`、`legacy_record_accounts.jsonl`、記録だけの `accounts.jsonl`、`deleted_accounts.jsonl`、`rating_changes.jsonl`、`ratings.jsonl`、`legacy_tournaments.jsonl`、`legacy_tournament_results.jsonl`、`manifest.json` を書く。各表の行数は manifest の `tables` に入る。`convert` と `convert-matches` を `--force` で流し直して変換が途中で止まった場合は、前の変換結果と成功時のレポートが残る。対局とチャンクの書き出しはファイル上の位置を索引にし、開始時刻と ID の順に 1 局ずつ読んで棋譜を 1 行ずつ書く。大きな棋譜が重なっても、棋譜の本文はまとめてメモリに持たない。レポートにはゲームごとの移した数と理由ごとの除いた数、記録だけのアカウント数、退会した席数、同一アカウント ID に付いた移行局数の最大と道具の版を書く。

`match_players.turn_order`（[ADR 0133](adr/0133-detailed-stats.md)）や `match_players.knockouts`（[ADR 0176](adr/0176-stats-scope-and-knockouts.md)）を足す前の道具で作った `convert-matches/` には、これらの列がない。その出力を `load` や `cleanup` に渡すと、整数でない列として止まる。前の変換結果は使い回さず、`convert-matches --force` で作り直す（リハーサルの作業ディレクトリを使い回さない理由の 1 つ）。投入先の D1 には、旧版の対局を入れる前（切り替えの日より前）に `apps/web/migrations/0028_match_players_turn_order.sql` と `apps/web/migrations/0042_match_players_knockouts.sql` が当たっていることを前提とする。

`byGame[game].details` には、次の下位の理由のうち 0 でない数を書く（[ADR 0106](adr/0106-legacy-match-conversion-checks.md)）。

| 理由              | 下位の理由                  | 検査                                                                                      |
| ----------------- | --------------------------- | ----------------------------------------------------------------------------------------- |
| `unknown_shape`   | `record`                    | JSON、対局 ID、`game`、`replay`、`replay.initial`、設定のゲーム名                         |
| `unknown_shape`   | `participants`              | 参加者の形と席番号                                                                        |
| `unknown_shape`   | `replay_format`             | 棋譜の形式、版、出来事の総数の形                                                          |
| `unknown_shape`   | `chunks`                    | チャンク番号、開始位置、件数、総数のつながり                                              |
| `unknown_shape`   | `seats`                     | ゲームごとの席と色の対応                                                                  |
| `unknown_shape`   | `settings`                  | ゲームの設定の形                                                                          |
| `unknown_shape`   | `rated_settings`            | レート情報がある四人リバーシ・四人将棋でレート戦の設定と結果の条件を満たすこと            |
| `unknown_shape`   | `initial`                   | 最初の局面の形                                                                            |
| `unknown_shape`   | `result`                    | 最終局面と結果の形                                                                        |
| `unknown_shape`   | `too_large`                 | `matches` または `match_events` の行が 1,900,000 バイトの変換上限を超える                 |
| `unknown_shape`   | `event`                     | 旧版の出来事の形                                                                          |
| `replay_mismatch` | `initial_board`             | 初期の盤と手番の一致                                                                      |
| `replay_mismatch` | `rejected`                  | `decide` と `forfeit` の受理                                                              |
| `replay_mismatch` | `auto_events`               | 着手などのあとに自動でできた出来事（自動パスの数と色、五目並べの `blocked` の有無）の一致 |
| `replay_mismatch` | `auto_events_after_forfeit` | 四人リバーシの脱落（`eliminate`）直後の自動パスの数と色の一致                             |
| `replay_mismatch` | `not_finished`              | 全部の出来事を通したあとの終局                                                            |
| `replay_mismatch` | `final_board`               | 最後の盤の一致                                                                            |
| `replay_mismatch` | `result`                    | 終局の理由、石の数や連、席ごとの順位と理由の一致                                          |
| `exceptions`      | `mutual_perpetual_check`    | 将棋で両者が王手を続けた千日手を新版の引分として移した局                                  |
| `exceptions`      | `no_humans`                 | 四人将棋で `legacyEnded` を足し、旧版の順位に合った局                                     |
| `replay_mismatch` | `replay`                    | 作り直した状態と新版の `replay` で再生した状態の一致                                      |

移す局の人間の席に旧版のアカウントが付くときは、先に変換した `accounts.jsonl` の `id` か `account_merges.jsonl` の `source_account_id` にあることを確かめる。BOT の一覧にあるアカウントは CPU の席にし、照合から外す。人間の席のアカウントが見つからなければ変換を止める。アカウントの欠落、参加者 ID・公開 ID の重なり、順位の欠落で止まったときは、手元の `reports/convert-matches-stopped.json` を見る。このファイルには最後に止めた局の旧版の対局 ID（`id`）、作った `public_id`、理由の名前（`reason`）だけを書く。変換が最後まで通ったら、前の停止報告を消す。

変換した局でレートの変化との食い違いがあれば、`reports/convert-matches-rating-mismatch.jsonl` に旧版の対局 ID（`id`）、`public_id`、`game`、`reason`（`ratedWithoutChanges` または `changesWithoutRated`）だけを書く。食い違いのない実行ではこのファイルを残さない。

レート戦でゲームごとの代わりの手の印がある局は `rated = 1` とし、`rating_exclusion` に `cpu_error` を入れる（ADR 0043）。リバーシの印は `aiFallback` または `rating.usedFallback`、四人リバーシの印は `fourReversiRating.usedFallback`、将棋は `rating.usedFallback`、四人将棋は `fourShogiRating.usedFallback` が `true` のときとする。

移す局について、`rated = 1` で `cpu_error` が付かないのにレートの変化がない局と、それ以外で変化がある局を数える。リバーシは `elo_rating_changes`、四人リバーシは `skill_rating_changes` の `match_id` を使う。食い違いがあっても変換を続ける。リハーサルで手元の集計と明細を見て、受け入れる対局を決める。

記録だけのアカウントの作成時刻は最も早い局の開始時刻、名前は `(started_at, id)` 順で最後の局の名前にする。退会した席の `deleted_at` は、ADR 0080 の「移行した時刻」とし、同じ入力から同じ出力になるよう書き出しの時刻（`exportedAt`）を使う。

## 表の対応

### アカウントとログイン

| 旧版の表                                                                                       | 新版                                 | 移し方                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `user`                                                                                         | `accounts`                           | `id` はそのまま。`created_at` は `createdAt` を UNIX ミリ秒にそろえる。統合したゲストと BOT は移さない                                                                                                                                                                                                                                                             |
| `user`（`name`、`username`、`avatarPresetId`、`profileMessage`、`favoriteGames`、`updatedAt`） | `profiles`（ADR 0062、0202）         | `name` → `display_name`（ゲストも）、ログイン手段がある人の `username` → `handle`、6 種の `avatarPresetId` → `avatar_preset`。ログイン手段がある人の `profileMessage` → `message`、`favoriteGames` → `favorite_games`。今の決まりに合わない値は NULL。5 つとも NULL の人、BOT、統合したゲストの行は作らない。旧版のアップロード画像は[画像の段](#画像の段)で移す。 |
| `user`（`username`、`createdAt`）                                                              | `handle_history`（ADR 0081）         | 移した @ID ごとに 1 行。`claimed_at` は旧版のアカウントの作成時刻。                                                                                                                                                                                                                                                                                                |
| `user`（`publicProfileId`）                                                                    | `legacy_profile_ids`                 | `publicProfileId` を小文字の UUID にして `public_profile_id` に、`id` を `account_id` に入れる。形が違うか、小文字にして重なったら止める。BOT と NULL を除き、統合したゲストもアカウントの段で入れる。旧版の `/players/<UUID>` の転送に使う（ADR 0088）                                                                                                            |
| `account`                                                                                      | `account_identities`（TB-24）        | `(providerId, accountId)` を `(provider, subject)` に。`twitter` は `x` にする。トークンは移さない                                                                                                                                                                                                                                                                 |
| `guest_sessions`                                                                               | `sessions`                           | 書き出しの時刻で期限内で、`registered_at_ms` が NULL の行だけ。`token_hash` はそのまま。`created_at` は発行の時刻（`expires_at_ms` − 180 日）、`expires_at` は `expires_at_ms`、`max_age_ms` は 180 日。変換時に `id` を 16 バイトの乱数から小文字の 16 進 32 桁で作り、`device` は NULL とする。同じ作業ディレクトリで変換し直すときは前の `id` を引き継ぐ        |
| `guest_account_merges`                                                                         | `account_merges`（TB-24）            | `guest_id` → `source_account_id`、`account_id` → `target_account_id`、`merged_at_ms` → `merged_at`。記録の中の ID は書き換えず、読み出すときに引き直す                                                                                                                                                                                                             |
| `legal_consents`                                                                               | 同意の記録の表（規約のタスク）       | 同意した版と時刻を、旧版の規約の版として残す。新版の規約への同意は規約のタスクが求める                                                                                                                                                                                                                                                                             |
| 棋譜のアカウントのない人間の席                                                                 | `accounts`、`legacy_record_accounts` | 記録だけのアカウント。ID は参加者 ID、`created_at` はその対局の開始時刻。`legacy_record_accounts.display_name` は棋譜の名前。退会した席は、どちらの表にも入れず `deleted_accounts` に入れる（ADR 0080）                                                                                                                                                            |

旧版の初期値（ひとことは `""`、好きなゲームは `"[]"`）は値がないものとして扱う。変換では、通らないひとことを `profile_message_invalid`、JSON の配列として読めない好きなゲームを `profile_favorite_games_invalid` に数える。好きなゲームは今の一覧の順にそろえ、知らない ID と重複を除いて 3 つまで残す。要素が減った行は `profile_favorite_games_trimmed` に数え、空の配列は NULL にする。ゲストにあった値は移さず、`profile_message_of_guest`、`profile_favorite_games_of_guest` に数える。

移さない表: `session`、`verification`、`rateLimit`、`login_provider_links`、`oauth_write_boundary`、`guest_oauth_flows`、`guest_promotions`、`guest_room_link_commits`、`registration_flows`、`registration_oauth_states`、`oauth_legal_consents`、`avatar_deletions`、`privacy_*`、`deletion_*`、`deleted_accounts`（旧版の退会の台帳。新版の同じ名前の表とは別）。どれもログインと退会の手続きの途中の状態で、切り替えの前に空になるか、新版では使わない。

### 対局とレート

| 旧版の表                                                 | 新版                                              | 移し方                                                                                                                                                                                                                                  |
| -------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `matches`、`match_event_chunks`                          | `matches`                                         | `id`、`started_at`、`ended_at` はそのまま。`room_id` は NULL、`origin` は `legacy`。`public_id` は旧 `id` の SHA-256 から（ADR 0047）。`game_id`、`rules_version`（1）、`settings`、`seat_count`、`outcome_detail` は作り直した棋譜から |
| `matches.record_json` の参加者                           | `match_players`                                   | 人間の席は内部 ID をそのまま（統合したゲストも書き換えない。空なら記録だけのアカウント）。CPU と BOT の席は `kind = 'cpu'`、`cpu_level` は `{"legacy": "<旧版の強さ>"}`。`rank`、`team` は新版で再生した結果から                        |
| `match_event_chunks`                                     | `match_events`                                    | 作り直した出来事                                                                                                                                                                                                                        |
| `match_participant_accounts`（`applied`）                | `match_players.account_id`                        | あとで席に結び付けたアカウントがあれば、それを使う                                                                                                                                                                                      |
| `elo_rating_changes`、`skill_rating_changes`             | `rating_changes`、`ratings`                       | 除いた局の行も履歴に。内部 ID と対局 ID は書き換えず、対局 ID は `matches` への外部キーにしない。今のレートは、アカウント自身の最新の行から（統合元の行は統合先に足さない）。BOT の行は移さない                                         |
| `tournaments`、`tournament_entries`、`tournament_scores` | `legacy_tournaments`、`legacy_tournament_results` | 確定した大会と、退会しておらず対局したアカウントの順位を移す。最終順位が 1 位の行が「大会優勝」。得点は旧版と同じ単位（12 で 1 点）                                                                                                     |

移さない表: `match_uploads`（途中の状態）、`account_match_history`（`match_players` から作れる）、`four_shogi_formation_usages`、`elo_rating_pending`、`skill_rating_pending`（切り替えの前に空にする）、`room_match_sequences`、大会の進行の表（`tournament_matches`、`tournament_match_players`、`tournament_point_events`、`tournament_wait_reservations`）。

大会で移す対象は、`deleted = 0` かつ `account_id` が NULL でなく、確定した大会で `games >= 1` かつ `final_rank` が NULL でない得点の行があるエントリーとする。アカウントは BOT を除いた旧版の `user` とアカウントの段の `accounts` にある人とする。統合したゲストは旧版の `user` にあることを確かめ、`accounts` に入る統合先に読み替える。ゲストと統合先の両方が同じ大会で対象なら、下の段落の選択に従う（変換は止めない）。片方だけが対象なら、そのエントリーを移す。

重なりはリハーサルで precheck の `tournament_merged_collision` と変換レポートの `tournaments.overlaps` を使って確かめる。作業者はその大会の重なりの件数だけをオーナーに見せる。オーナーが選んだ扱いを、`convert-matches --tournament-choices <file>` に渡す。ファイルは 1 行に `<大会のキー> keep-target` か `<大会のキー> skip` を書く。空行と `#` で始まる行は読み飛ばす。書き出しにないキー、同じキーの 2 行目、書き方の違う行があれば止める。

大会のキーは旧版の `tournaments.key` をそのまま `legacy_tournaments.id` にする。旧版の大会作成では下書きを作る時に `crypto.randomUUID()` でキーを発行し、公開や日時の変更でも同じキーを使う。同じ書き出しからは同じキーになる。`name` はそのまま、`game` は `game_id` に、`starts_at_ms`・`ends_at_ms`・`finalized_at_ms` は対応する新版の時刻の列に入れる。結果の `rank` は `final_rank`、`points_units` と `games` は旧版の値を使う。

旧版の `tournaments.public_id` は `legacy_tournaments.number` に入れる。書き出しの行で番号がない、1 以上の整数でない、または重なる行があれば変換を止める。旧版では公開時に一意の番号を振るので、確定した大会にこのような行があれば旧版のデータの異常としてオーナーに知らせる。移さなかった大会の番号は欠ける。新しい大会は新旧の最大の番号の次から振るため、移した最大の番号までの欠けは使い直さない。移した最大より大きい番号は新しい大会に使い直されるので、レポートの `numbersAboveMoved` で確かめる。

当日初めて見つかった重なりも含め、入力のない大会と `keep-target` の大会では統合先のエントリーを残す。統合先に移す対象のエントリーがなく、複数の統合元が重なったときは旧版のエントリー ID が辞書順で先の行を残す。`skip` では大会ごと移さない（[ADR 0106](adr/0106-legacy-match-conversion-checks.md)）。

`reports/convert-matches.json` の `tournaments` には移した大会数と結果の行数（`tournaments`・`results`）、大会のキーごとの重なりの数（`overlaps`）、`skip` で移さなかった大会数（`skippedTournaments`）、選択があり重なりがなかった大会数（`choicesWithoutOverlap`）を書く。`numbersAboveMoved` には、書き出しにあって移さなかった大会のうち、移した最大の番号より大きい番号を昇順で書く。移した大会がなければ、移さなかった番号をすべて書く。`excluded` には、残さなかったエントリーを理由ごとに数える。未確定・対象外のゲーム・不明な大会は `unfinalized_tournament`・`unsupported_game`・`unknown_tournament`、対象の大会で条件を満たさない行は `not_eligible`、アカウントが見つからない行は `unknown_account`、BOT は `bot` とする。対象の行のうち、重なりで除いた行は `merged_duplicate`、`skip` で除いた行は `skipped_tournament` に数える。

#### レートの列と食い違い

`rating_changes` は `match_id`、`account_id` をそのまま、`game` を `game_id` に、`rated_games` を `games` に入れる。Elo の `rating_before`・`rating_after` はそのままで、`sigma_before`・`sigma_after` は NULL。OpenSkill は μ を `rating_before`・`rating_after` に、σ を `sigma_before`・`sigma_after` に入れる。`created_at` は `matches.ended_at_ms` を使う。対局が書き出しになければ、書き出しの時刻（`exportedAt`）を使う。

同じ内部 ID・ゲーム・局数の履歴が複数あれば、終局時刻が分かる行を優先し、その中で終局時刻が最も遅い行を残す。同時刻かいずれも時刻が分からないときは対局 ID が辞書順で先の行を残す。局数が飛んでいても値は補わない。

`ratings` はアカウントの段で移したアカウントを対象にする。ゲームごとに、そのアカウント自身の局数が最大の履歴の後の値を `rating` と `sigma` に、局数を `games` に、履歴の `created_at` を `updated_at` にする。旧版はゲストを統合してもレートの行を移さず、今のレートとランキングをアカウント自身の行だけから読むので、それに合わせて統合元の履歴は統合先の今のレートに使わない（統合元の履歴は `rating_changes` に残る）。BOT の履歴と今のレート、退会した人と記録だけのアカウントの今のレートは作らない。対局を除いた場合や、両者が王手を続けた千日手で新版の結果を使った場合も、レートは旧版の値を移し、計算し直さない。

レポートの `ratings` には `ratings` の総行数を、`ratings.byGame` にはゲームごとの `changes`（移した履歴）、`ratings`（今のレート）、`bot`（除いた履歴）、`missingMatch`（書き出しに対局がない履歴）、`duplicateGames`（同じ局数で除いた履歴）、`gaps`（内部 ID とゲームごとに、最初が 1 でない箇所と局数が連続しない箇所）、`mergedSources`（履歴がある統合元。今のレートには使わない）を書く。

### そのほか（移さない）

| 旧版の表                                                                      | 理由                                                                          |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `room_index` ほかルームと席の表、`matchmaking_wait_reservations`              | 動作の途中の状態。新版のルームは別の仕組み                                    |
| `board_*`、`lobby_chat_*`、`reports`                                          | 掲示板と公開チャットは移さない（ADR 0028 の決定 9）                           |
| `notification_*`、`account_notification_*`、`announcements`、`announcement_*` | 通知とお知らせは移さない                                                      |
| `account_badge_*`                                                             | バッジは移さない。移した棋譜から作り直せる                                    |
| `feedback*`                                                                   | フィードバックは移さない。送り主のハッシュが旧版の秘密に依存する              |
| `payment_*`、`supporter_*`                                                    | 決済の機能は新版にない                                                        |
| `kpi_monthly`                                                                 | 新版で計測し直す                                                              |
| `daily_puzzles`、`daily_puzzle_results`                                       | 最初の公開に入るかが決まってから決める（ADR 0028 の「まだ決めていないこと」） |

## 棋譜の作り直し

### 手順

対局ごとに次のことをする。

1. 旧版の設定を、新版のゲームの設定の形に変える（持ち時間、四人将棋の三人攻撃の禁止、五目並べの禁じ手の規則など）。
2. 旧版の参加者から席の順番を決め、新版の `started` を作る。色は四人リバーシと四人五目並べでは `started.colors`、手番の向きは将棋と四人将棋では参加者の向きから取る。
3. 旧版の出来事を前から順に読み、下の表で新版の操作に直す。操作は `decide`（または `forfeit`）に `ctx.now = started_at` で渡し、返った出来事を当てはめる。断られたら、その局は `replay_mismatch`。
4. 旧版の出来事のうち、規則が自分で作るもの（自動パス、自動の脱落）は、新版の規則が同じものを作ったかを確かめるだけにする。
5. 終わったら、`outcome` の順位と最後の局面を、旧版が保存した `game`（最終局面と `result`）と比べる。

### 操作の対応

旧版の出来事の形の詳細は、各ゲームの ADR の旧版の節にある。

| ゲーム       | 旧版の出来事                                                                           | 新版の操作                                                             |
| ------------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| リバーシ     | 着手（色と位置、自動パスした色）、脱落（色と理由）                                     | その色の席の着手と `forfeit`。自動パスは規則が作るので比べる           |
| 四人リバーシ | 着手（色と位置、自動パスした色）、脱落（色と理由）                                     | その色の席の着手。自動パスは規則が作るので比べるだけ。脱落は `forfeit` |
| 五目並べ     | 着手、脱落（[0024](adr/0024-gomoku-port.md)）                                          | その色の席の着手と `forfeit`。`blocked` は規則が作る                   |
| 四人五目並べ | 着手、脱落（[0025](adr/0025-four-gomoku-port.md)）                                     | 席の着手、`forfeit`                                                    |
| 将棋         | `action`、`drawProposal`、`declaration`、`eliminate`（[0023](adr/0023-shogi-port.md)） | 指し手、引分の提案、宣言、`forfeit`。`end` は規則が作る                |
| 四人将棋     | 指し手、引分の提案、脱落                                                               | 指し手、引分の提案、`forfeit`                                          |

- 脱落の理由は、新版の `ForfeitReason`（`resigned`、`left`、`timeout`、`disconnected`）に対応させる。対応のない理由の局は `unknown_shape` で除く。
- 四人将棋で、旧版が保存した `game.result.reason` が `no_humans` の局は、最後に `legacyEnded`（`no_humans`）を足す。残っている陣営が全員 1 位になる。

四人リバーシは参加者の `seat` の順に色を並べて `started.colors` にし、設定の `mode` と時計を新版の形に直す。自動パスは着手・脱落ごとに新版が返した順と旧版の `passedColors` を比べる。脱落後にパスを数え直す違い（[ADR 0021](adr/0021-four-reversi-port.md) の決定 4）で合わない局は `replay_mismatch` の `auto_events_after_forfeit` で数える。脱落直後のパスだけが違い、最後の盤・理由・順位が合う局を移すかは、リハーサルの数を見てオーナーと決める。シングルスの結果は `standings` の色ごとの順位と石の数、ダブルスは勝ったチーム、色ごとの石の数とチームの合計を照合する。

五目並べは黒の席を `started.black` に入れ、設定の禁手の有無と時計を新版の形に直す。終局の理由、勝った色、石の数、勝ちを決めた連を照合する。旧版の終局理由が `no_legal_moves` の局は、最後の着手に続いて新版の `decide` が `blocked` を返す。返したかどうかが旧版の終局理由と合わない局は `replay_mismatch` の `auto_events` で数える。

四人五目並べは参加者の色を席順に並べて `started.colors` にし、設定のモードと時計を新版の形に直す。色ごとの最後の着手は再生で作る。`omittedLastMoves` は途中局面に `lastMoves` がなかった手順の番号で、棋譜の作り直しには使わない。番号が 0 から始まる出来事の範囲に収まる整数の配列として読めないときは、`unknown_shape` の `initial` で数える。終局の理由と、シングルスでは `standings` の色ごとの順位と理由、ダブルスでは勝ったチームを照合する。五目並べと四人五目並べはすべて非レート戦として扱う。

将棋・四人将棋は参加者の `side` を席順に並べて `started.sides` にする。旧版の `movePiece` と `dropPiece` は新版の `move` と `drop` に変え、着手や脱落から生じる終局・自動脱落は新版の規則で作る。最後の盤・持ち駒・手数と、終局理由・席ごとの順位を照合する。

旧版の保存と再生が受け付ける規則版は、両ゲームとも `rulesVersion: 1` のみ。千日手、持将棋・入玉宣言、打ち歩詰め、四人将棋の脱落と駒の扱いには、旧版で版による分岐がない。新版と裁定が異なる場合は下の例外を適用し、それ以外は照合で除く。版 1 以外の入力は `unknown_shape` の `replay_format` で数える。

### 照合の例外

| 場合                               | 扱い                                                             |
| ---------------------------------- | ---------------------------------------------------------------- |
| 将棋の、両者が王手を続けた千日手   | 旧版は先手の負け、新版は引分。新版の結果で移す。レートはそのまま |
| 四人将棋の、人間がいなくなった終局 | `legacyEnded` を足し、旧版と同じ順位になることを確かめる         |

これ以外の食い違いは、すべて `replay_mismatch` で除く。

### 大きな棋譜の投入

出力の `match_events.events` は出来事の配列を改行なしの JSON にした文字列で、D1 では 1 局 1 行に収める。変換では行の上限 2 MB に余裕を持たせ、`matches` と `match_events` の各行を検査する。`too_large` で除いた局は、変換が最後まで通ったときに手元の `reports/convert-matches-too-large.jsonl` に書く。各行には旧版の対局 ID（`id`）、`public_id`、`game`、`matches` と `match_events` の行の大きさ（`matchBytes`・`eventBytes`、バイト数）だけを入れる。該当する局がなければ前の実行のファイルを消す。

対局を投入するときは、親の `matches` の行を作った後、`matchEventStatements(matchId, events, location)` の返す文を順に流す。最初の文は `INSERT ... ON CONFLICT ... DO UPDATE`、残りは同じ行の `events` が直前まで入っている長さなら続きを足す `UPDATE`。SQL の引用符のエスケープを含めて各文を 90 KB 以下にし、UTF-8 の文字の途中で切らない。再試行では対局の棋譜を先頭から書き直す。

## 検算

投入のあとに次のことを確かめる。1 つでも違えば失敗にする。

- アカウントの段は「アカウントの検算」の項目を確かめる。リハーサルでは、変換した `legacy_profile_ids` の行数を、書き出した `user` のうち BOT でなく `publicProfileId` を持つ行の数と比べる。
- 対局の段は、全表の行数が投入前の控えに変換した行数を足した数と同じかを確かめる。移した行を主キーで読み、全列を変換の出力と比べる。棋譜は D1 から少数ずつ読み、文字列全体を比べる。レートは変換で選んだ旧版の最新の値と一致することを確かめる。
- 変換で新版の `replay` を通し、順位を照合する。投入後は棋譜、対局の設定と結果、席の順位が変換の出力と同じであることを確かめる。
- 移した対局はすべて `origin = 'legacy'` で `room_id` が NULL。人間の席の `account_id` は `accounts`、`deleted_accounts`、`account_merges` の統合元のいずれかにある。`ratings` と `legacy_tournament_results` のアカウントは、投入した直後は `accounts` にある。`legacy_tournament_results` は `accounts` への外部キーを持たないので、そのあとに退会しても結果の行は残る。
- `legacy_record_accounts` のアカウントはログイン手段もセッションも持たず、統合元にも統合先にも現れない。
- 旧版の全対局が、移した局か理由を付けて除いた局の数に入っている。`unsupported_game` がなく、レートの食い違いがすべて一覧にあることを確かめる。
- リハーサルでは同じ入力から 2 回変換し、出力をファイルごとに比べる。

## リハーサル

全体のリハーサルは、上の作り物でのリハーサルのあとに 3 回する。1 回目と 2 回目は、旧版の本番の D1 を SELECT で書き出したものを、手元の空のローカル D1 に入れる。空のローカル D1 にマイグレーションを当て、`convert` と `convert-matches` を流す。アカウント、対局の順に `load --apply --local --require-empty` と `verify --local` を流す。対局の段には `--stage matches` を付ける。1 回目の投入前には上の手順でステージングの本人 ID と照合する。

| 回  | 時期                     | 目的                                                                                                                                   |
| --- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 道具ができたとき         | 分類と棋譜の作り直しを確かめる。除く局の数を理由ごとに出し、オーナーに見せる                                                           |
| 2   | 移す先の表がそろったとき | 全部の表を通しで移し、検算を通す。旧版の開発の D1 のデータで、旧版の Cookie の付け替え（戻す判断の期間の内と外の両方）を画面で確かめる |
| 3   | 切り替えの 2 週間前      | [当日と同じ手順書](cutover.md)で、新版の本番の D1（まだ公開していない空の D1）に入れ、時間を測る。終わったら D1 を作り直す             |

実データのリハーサルでは、`reports/convert-matches.json` から、ゲームごとに除いた理由と `details` の下位の理由を数える。`ratingMismatch` の集計を明細と照合して受け入れる対局の一覧をリポジトリの外に作り、対局の投入と検算に渡す。`too_large` の件数と大きさ、`exceptions` の件数を確かめる。将棋の `byGame.shogi.details.exceptions.mutual_perpetual_check` が 1 件でもあれば、PM がオーナーに扱いを聞く。大会の重なりは `tournament_merged_collision`、`tournaments.overlaps`、変換で除いたエントリーと大会の数を確かめ、[大会の手順](#対局とレート)に沿って扱いを決める。番号は precheck の `tournament_invalid_number` と `tournament_unfinalized_published`、変換レポートの `tournaments.numbersAboveMoved` を確かめる。

2 回目と 3 回目のリハーサルでは、旧版の対局を入れたあとに、管理画面の「数字」の D1 の問い合わせ（`apps/web/src/lib/server/admin/numbers.ts`、[ADR 0116](adr/0116-admin-numbers.md)）を `EXPLAIN QUERY PLAN` で見て `match_players_ended` の索引を使うことと、読む行の数（D1 の応答の `meta.rows_read`）が 8 週分の行の数に見合うことを確かめる。

合格の条件は、検算がすべて通り、除く局の数が 1 回目に見せた範囲から増えておらず、手順が読み取り専用の時間（3 時間）に収まること。

## 画像の段

旧版を読み取り専用にした同じ時点の `export/` に、`export-avatars` で画像キーの書き出しを足す。小文字の UUID を持つ `avatars/<UUID>.webp` のうち、アカウントを移せてログイン手段がある人の画像を候補にする。退会・削除の表にあるキーとゲストの画像は移さない。旧版の URL からの転送に同じ UUID を使う。

`copy-avatars` の接続先は `--local` か `--remote`。実データの取得には `LEGACY_CF_ACCOUNT_ID`、`LEGACY_R2_BUCKET`、`LEGACY_R2_TOKEN` を環境変数で渡す。旧版の R2 を読むだけの権限を使う。新版のバケットは `cf` の通常の認証で確認する。リモートの書き込み先は、作り物は `tetraboard-staging-images`、実データは `tetraboard-prod-images` に限り、旧版の読み取り元（`LEGACY_R2_BUCKET`）と同じ名前には書き込めない。`tetraboard-prod-images` への書き込みは `AVATAR_R2_WRITE_TOKEN` でだけ行い、渡さなければ書く前に止まる。付加情報を取り除き、新版のアップロードと同じ寸法と長さの検査を通った WebP を置く。通らないものはプリセット（なければ自動の絵柄）に戻り、理由ごとの数が `reports/` に残る。端末には判断と該当項目名を出す。再実行時は同じ中身を置き直さない。

画像は `origin = 'legacy'` で投入し、アップロードの回数から外す。既存のプリセットを残し、プロフィールの行がなければ画像だけのプロフィールを作る。アカウントの投入と検算を済ませて画像の段を流す。作り物の後片付けは画像の段から始める。画像の控えが残る接続先では、アカウントの投入、検算、後片付けは止まる。

### 作り物で確かめる

リポジトリの外に新しい作業ディレクトリを用意し、下の各コマンドに `bun run legacy-migration` と `--work <dir>` を付ける。先に `apps/web` の `bun run db:migrate` で手元の D1 を用意する。

1. `synth --seed 17 --accounts 50`、`convert --bots <dir>/bots.txt`、`load --apply --local --require-empty`、`verify --local`。
2. `synth-avatars --seed 17`、`convert-avatars`。
3. `copy-avatars --bucket tetraboard-local-images --local --from-dir <dir>/legacy-avatars`。
4. `load-avatars --apply --local`、`verify-avatars --local --bucket tetraboard-local-images`。理由ごとの数と検算の結果は作業ディレクトリの `reports/` で見る。
5. `cleanup-avatars --apply --local --bucket tetraboard-local-images`、`cleanup --apply --local`。

作り物をリモートで使うときの行き先は `tetraboard-staging-images`。実データのコピーにはこのバケットを使わない。

## 切り替えの当日

当日の手順と戻し方は [切り替えの手順書](cutover.md) にある。移行の道具は、アカウントの段を先に流す。

## 切り替えのあとに足すとき

30 日の間に移し漏れが見つかったら、道具の投入の段（空の D1 が前提）は使わず、個別の作業として足す。

1. 旧版の D1 から、足す行を SELECT で読む。
2. 新版の形に変える。棋譜なら、道具の変換の段を 1 局だけに流す。
3. 足す SQL を作り、新版の D1 に同じ ID の行がないことを確かめる。あれば止める。
4. 運用中の D1 に入れ、その行について検算と同じ項目を確かめる。
5. 何を足したかを、リポジトリの外の作業の記録に残す。

既存の四人将棋の戦法を埋めるには、migration を当ててから `bun run legacy-migration backfill-tactics --apply --local` を流す。接続先と `--apply` を省くと手元の D1 で件数だけを確かめる。
