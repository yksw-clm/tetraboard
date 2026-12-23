# 0100 旧版のデータ移行の段と書き出し

- 状態: 採用
- 一部を [0103](0103-legacy-migration-cutover-fixes.md) で変更: 控えの名前、precheck のルームと大会の条件、棋譜の長さと書き出しの行数
- 一部を [0172](0172-tournaments.md) で変更: 書き出す大会の列に旧版の番号（`public_id`）を足し、`legacy_tournaments.number` に入れる
- 日付: 2026-12-22

## 状況

[0097](0097-legacy-match-records.md) の決定 5・8 で、旧版からの投入をアカウントと対局の段に分け、確定した大会の結果の表を足すことにした。切り替えの手順と書き出しの比べ方は [0086](0086-production-and-cutover.md) にある。

## 決定

### 1. 投入の段

1. アカウントの段は、`accounts`、`handle_history`、`profiles`、`account_identities`、`account_merges`、`sessions`、`legacy_profile_ids` を入れる。
2. 対局の段は、`matches`、`match_players`、`match_events`、`legacy_record_accounts`、退会した席の `deleted_accounts`、`rating_changes`、`ratings`、大会の 2 表を入れる。記録だけのアカウントの `accounts` の行も、この段で入れる。

両方の段が書く表は `accounts` だけとする。件数の控えは `accounts` も含めて表全体の件数（`COUNT(*)`）を取る。検算と後片付けで値を比べるのは、その段の変換の出力にある行とする。対局の段の控えは、アカウントの段の投入のあとに取る。対局の段の `--require-empty` は対局の段だけが書く表が空であることを求める。ただし、`deleted_accounts` には新版の退会でも行が入るため、空であることを求めない。

### 2. やり直しと後片付けの順

後片付けは、段も段の中の表も投入の逆順に行う。アカウントの段を投入し直す、検算し直す、または後片付けするときは、先に対局の段を後片付けする。これで、件数を比べるときに後ろの段の行が混ざらない。同じ D1 に後ろの段の控えが残っている間は、前の段の `load --apply`、`verify`、`cleanup --apply` を断る。

### 3. 控えの形

投入前の件数は `reports/baseline-<段>-<D1 の名前か local>.json` に控える。`format` は 2 とし、`stage` に段の名前、`counts` に表ごとの件数を入れる。古い名前の控えや、知らない形、段の違う控えがあれば止める。

### 4. 対局の検算

`legacy_record_accounts` のアカウントが、`account_merges` の統合元にも統合先にも現れないことを、対局の段の検算で確かめる。

### 5. 書き出し

1 回の `export` でアカウント関係の 4 表と、次の表を JSON Lines に書き出す。切り替えの日は 2 回書き出してファイルを `diff` で比べる（[0086](0086-production-and-cutover.md)）。

| 旧版の表（ファイル名は表名 + `.jsonl`） | 順番                    | 1 ページの行数 | 書き出す列                                                                                              |
| --------------------------------------- | ----------------------- | -------------: | ------------------------------------------------------------------------------------------------------- |
| `matches`                               | `id`                    |             20 | `id`、`game`、`mode`、`started_at_ms`、`ended_at_ms`、`record_json`                                     |
| `match_event_chunks`                    | `match_id, chunk_index` |             20 | `match_id`、`chunk_index`、`start_index`、`event_count`、`events_json`                                  |
| `match_participant_accounts`            | `match_id, player_id`   |            500 | `match_id`、`player_id`、`account_id`、`state`                                                          |
| `elo_rating_changes`                    | `match_id, account_id`  |            500 | `game`、`match_id`、`account_id`、`rating_before`、`rating_after`、`rated_games`                        |
| `skill_rating_changes`                  | `match_id, account_id`  |            500 | `game`、`match_id`、`account_id`、`mu_before`、`sigma_before`、`mu_after`、`sigma_after`、`rated_games` |
| `tournaments`                           | `key`                   |            500 | `key`、`name`、`game`、`starts_at_ms`、`ends_at_ms`、`finalized_at_ms`                                  |
| `tournament_entries`                    | `id`                    |            500 | `id`、`tournament_key`、`account_id`、`deleted`                                                         |
| `tournament_scores`                     | `entry_id`              |            500 | `entry_id`、`tournament_key`、`points_units`、`games`、`final_rank`                                     |

大会は `finalized_at_ms IS NOT NULL` の行と、それに属するエントリー・得点を出す。`human_games` は移さないので出さない（[0043](0043-rated-match.md)）。`record_json` と `events_json` は文字列のまま持つ。

必要な列は先に `pragma_table_info` で確かめる。主キーが 2 列の表は `WHERE (a, b) > (?, ?)` で送り、`chunk_index` は数で渡す。最後の鍵が前と同じか、型が違えば止める。`manifest.json` の `format` を 2 にし、全表の行数を `tables` に入れる。変換は書き出しの `format` 2 を読む。作り物の対局・レート・大会の表は空で出す。

本番データを使う作業ディレクトリはオーナーの Mac のパスワード付きの暗号化したディスクイメージに置き、[移行の手順](../legacy-migration.md#作業ディレクトリの置き場所と消す時期)に沿って消す。

### 6. 書き出しの前の確かめ

`precheck --work <dir>` は、待てば消える数として、人間がいて閉じていない対局中（`status = 'playing'`）のルーム、席、参加者の `pending`、Elo と OpenSkill の保存待ち、未完了の退会を数える。

待っても消えない数として、人間がいて閉じていない対局中以外のルームを状態ごとに数える。待機中のルームには移す対局がないので待たない。@ID の重なり、プロフィールの作成時刻・更新時刻・公開 ID の形、@ID を持つゲストと、決定 7 の大会の項目も数える。プロフィールの判断は SQL で近似し、変換で確かめる。

列を確かめてから SELECT だけを流す。件数は `reports/precheck.json` の `wait` と `review` に分けて書き、標準出力には待つかどうかと、0 でない項目名だけを出す。待っても消えない項目は「リハーサルで確かめる（変換で止まるか除かれる見込み）」で知らせる。待てば消える数がすべて 0 なら終了コード 0、ほかは 1 とする。

### 7. 大会の結果

`legacy_tournaments` に旧版の大会の鍵、名前、ゲーム（四人将棋・四人リバーシ・四人五目並べ）、開始・終了・確定時刻を持つ。`legacy_tournament_results` は大会とアカウントを主キーとし、順位、得点、対局数を持つ。順位と対局数は 1 以上、得点は 0 以上とする。順位 1 の行が大会優勝を表す。アカウントを消すと、その人の結果も外部キーで連鎖して消す（[0080](0080-account-deletion.md) の決定 10）。退会したエントリー（`account_id` が NULL か `deleted = 1`）と、対局がないか順位がない行（`games = 0` または `final_rank` が NULL）は移さない。

統合したゲスト（`guest_account_merges.guest_id`）のエントリーは統合先のアカウントに読み替える。統合先に同じ大会の別のエントリーがあれば変換を止める。BOT と、移さない人（旧版の `user` にないアカウント）のエントリーは除き、理由ごとに数える。大会の `game` が `legacy_tournaments.game_id` の CHECK にある `four-shogi`、`four-reversi`、`four-gomoku` のいずれでもなければ変換を止める。

変換は、対局の段の投入を入れるときに実装する。先に `precheck` で、確定した大会（`finalized_at_ms IS NOT NULL`）について、統合先が同じ大会にエントリーを持つゲストのエントリー、`account_id` が NULL でなく `deleted = 0` で旧版の `user` にないエントリー、対象外のゲームの大会を数える。BOT の一覧は `precheck` では持たないので、BOT は変換で数える。

## 理由

- 記録だけのアカウントは棋譜の分類で決まる。対局の段で入れると、アカウントの段を棋譜の変換に依らず流せる。統合したゲストは記録だけのアカウントにならないので、対局の検算で統合の表と突き合わせる。
- 投入と逆の順で消すと、後から入れた行の参照先を先に消さずに済む。控えの形と段を確かめると、別の表や行を数えた結果を検算に使わずに済む。
- 同じコマンドで全表を出せば、同じ時刻を指定した 2 回の書き出しをまとめて比べられる。棋譜と出来事は 1 行が大きいので、1 ページの行数を抑える。
- 得点は旧版の整数の単位（12 で 1 点）で持ち、表示するときに 12 で割る。移すときに丸めが入らない。

## 却下した案

- **記録だけのアカウントをアカウントの段で入れる。** アカウントの段を流す前に棋譜の変換が要る。
- **対局の表を別のコマンドで書き出す。** 切り替えの日に書き出しと比べ合わせをそれぞれ行うことになる。
- **大会の結果を称号の表と順位の表に分ける。** 優勝は順位から分かり、別の表に同じ事実を持つ必要がない。
- **大会の進行の表を移す。** 残すのは確定した結果で、旧版の大会の進行は引き継がない。
