import { createScheduledController } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { cleanupGuests } from "../src/guest-cleanup.ts";
import worker from "../src/index.ts";
import { GUEST_SESSION_GRACE_MS } from "../src/session-cleanup.ts";

const now = 86_400_011;
const enable = "INSERT INTO guest_cleanup VALUES (1, 'on', 10, '', 0)";
const guest = "INSERT INTO accounts VALUES ('guest', 11)";
// 期限から 30 日を過ぎた行。セッションの片付けがこの回で消す。
const expired = `INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms, id, device) VALUES ('token','guest',11,${now - GUEST_SESSION_GRACE_MS},86400000, lower(hex(randomblob(16))), NULL)`;
// 「引き継がない」で期限を今にした行。30 日は残る。
const discarded =
  "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms, id, device) VALUES ('discarded','guest',11,86400011,86400000, lower(hex(randomblob(16))), NULL)";
const failUpdate =
  "CREATE TRIGGER fail_update BEFORE UPDATE ON guest_cleanup BEGIN SELECT RAISE(ABORT, '更新失敗'); END";

async function seed(...statements: string[]) {
  await env.DB.batch(statements.map((sql) => env.DB.prepare(sql)));
}

afterEach(async () => {
  await seed(
    "DROP TRIGGER IF EXISTS fail_update",
    ...[
      "guest_cleanup",
      "account_merges",
      "matches",
      "rating_changes",
      "rated_entries",
      "playing_seats",
      "open_room_seats",
      "reports",
      "moderation_actions",
      "feedback",
      "avatar_images",
      "cover_images",
      "accounts",
      "legacy_tournament_results",
      "legacy_tournaments",
      "tournament_results",
      "tournament_points",
      "tournaments",
    ].map((table) => `DELETE FROM ${table}`),
  );
});

async function ids() {
  return (await env.DB.prepare("SELECT id FROM accounts ORDER BY id").raw<string>()).flat();
}

function cursor() {
  return env.DB.prepare("SELECT cursor FROM guest_cleanup").first("cursor");
}

test("ちょうど1日経ったゲストと設定を消し、退会の印は残さない", async () => {
  await seed(
    enable,
    guest,
    "INSERT INTO profiles (account_id,display_name,updated_at) VALUES ('guest','名前',11)",
    "INSERT INTO account_favorite_games VALUES ('guest','reversi',11)",
    "INSERT INTO appearance_choices VALUES ('guest','board','wood',11)",
    "INSERT INTO notification_state (account_id, seen_at) VALUES ('guest',11)",
    `INSERT INTO notifications (account_id, kind, created_at, tournament_id, rank, tied, units, games, entrants)
      VALUES ('guest','tournament',11,'tournament',1,0,12,1,2)`,
  );
  expect(await cleanupGuests(env.DB, now)).toBe(1);
  for (const table of [
    "accounts",
    "profiles",
    "account_favorite_games",
    "appearance_choices",
    "notification_state",
    "notifications",
    "deleted_accounts",
  ]) {
    expect(await env.DB.prepare(`SELECT * FROM ${table}`).first()).toBeNull();
  }
});

test.each(["行なし", "停止中"])("スイッチが%sなら消さない", async (state) => {
  await seed(guest);
  if (state === "停止中") await seed(enable, "UPDATE guest_cleanup SET state='off'");
  expect(await cleanupGuests(env.DB, now)).toBeNull();
  expect(await ids()).toEqual(["guest"]);
});

test("残す人も窓に数え、端まで進んだら先頭から見直す", async () => {
  await seed(enable, "INSERT INTO accounts VALUES ('a',12),('b',11),('c',11)");
  expect(await cleanupGuests(env.DB, now, { windowSize: 2 })).toBe(1);
  expect(await ids()).toEqual(["a", "c"]);
  expect(await cursor()).toBe("b");
  expect(await cleanupGuests(env.DB, now + 1, { windowSize: 2 })).toBe(1);
  expect(await ids()).toEqual(["a"]);
  expect(await cursor()).toBe("");
  expect(await cleanupGuests(env.DB, now + 1, { windowSize: 1 })).toBe(1);
  expect(await cursor()).toBe("a");
  expect(await cleanupGuests(env.DB, now + 1, { windowSize: 1 })).toBe(0);
  expect(await cursor()).toBe("");
});

test("カーソルの更新に失敗したら削除も取り消す", async () => {
  await seed(enable, guest, failUpdate);
  await expect(cleanupGuests(env.DB, now, { windowSize: 1 })).rejects.toThrow(/更新失敗/u);
  expect(await ids()).toEqual(["guest"]);
  expect(await cursor()).toBe("");
});

test.each(["cursor = 'other'", "state = 'off'"])(
  "読み取り後に %s になったら何もしない",
  async (change) => {
    await seed(enable, guest);
    const db = env.DB;
    const batch = db.batch.bind(db);
    using spy = vi.spyOn(db, "batch").mockImplementationOnce(async (statements) => {
      await db.prepare(`UPDATE guest_cleanup SET ${change}`).run();
      return batch(statements);
    });
    expect(await cleanupGuests(db, now, { windowSize: 1 })).toBe(0);
    expect(spy).toHaveBeenCalledOnce();
    expect(await ids()).toEqual(["guest"]);
    expect(await cursor()).toBe(change.startsWith("cursor") ? "other" : "");
  },
);

function scheduled() {
  return worker.scheduled(
    createScheduledController({ scheduledTime: now, cron: "23 * * * *" }),
    env,
  );
}

test("定期処理で期限切れの行が消えたゲストは次の回に消す", async () => {
  await seed(enable, guest, expired);
  await scheduled();
  expect(await ids()).toEqual(["guest"]);
  expect(await env.DB.prepare("SELECT * FROM sessions").first()).toBeNull();
  await scheduled();
  expect(await ids()).toEqual([]);
});

test("期限から 30 日たっていないゲストの行が残るあいだは、定期処理でもゲストを消さない", async () => {
  await seed(enable, guest, discarded);
  await scheduled();
  await scheduled();
  expect(await ids()).toEqual(["guest"]);
  expect(await env.DB.prepare("SELECT token_hash FROM sessions").first("token_hash")).toBe(
    "discarded",
  );
});

test("ゲストの片付けに失敗しても期限切れの行を消してから定期処理を失敗にする", async () => {
  await seed(enable, guest, expired, failUpdate);
  await expect(scheduled()).rejects.toThrow(/更新失敗/u);
  expect(await env.DB.prepare("SELECT * FROM sessions").first()).toBeNull();
});

const match =
  "INSERT INTO matches (id,game_id,rules_version,settings,seat_count,started_at,ended_at,outcome_detail) VALUES ('m','reversi',1,'{}',2,11,12,'{}')";
const players = "INSERT INTO match_players (match_id,seat,kind,account_id,rank) VALUES";
const report =
  "INSERT INTO reports (id,reporter_id,target_kind,target_id,target_account_id,snapshot,reason,dedup_key,created_at) VALUES";

const protectedGuests = [
  [
    "sessions.account_id",
    "期限内のセッション",
    "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms, id, device) VALUES ('token','guest',11,86400012,86400001, lower(hex(randomblob(16))), NULL)",
  ],
  ["sessions.account_id", "期限切れのセッション", expired],
  ["sessions.account_id", "「引き継がない」で期限を今にしたセッション", discarded],
  ["match_players.account_id", "自分の対局", match, `${players} ('m',1,'human','guest',1)`],
  [
    "match_players.account_id",
    "他人の対局の相手",
    match,
    `${players} ('m',1,'human','other',1),('m',2,'human','guest',2)`,
  ],
  [
    "rating_changes.account_id",
    "レートの変化",
    "INSERT INTO rating_changes VALUES ('m','guest','reversi',1,1500,1510,NULL,NULL,11)",
  ],
  ["ratings.account_id", "レート", "INSERT INTO ratings VALUES ('guest','reversi',1500,NULL,1,11)"],
  [
    "tournament_points.account_id",
    "大会の点だけがある",
    "INSERT INTO tournament_points VALUES ('m', 'guest', 't', 4, 0, NULL)",
  ],
  [
    "tournament_results.account_id",
    "大会の結果だけがある",
    "INSERT INTO tournaments VALUES ('t', 1, 'four-shogi', 'special', 1, 2, '{}', NULL, 3, 0)",
    "INSERT INTO tournament_results VALUES ('t', 'guest', 1, 12, 1, 1, NULL, 1, 0, 0, 0)",
  ],
  [
    "legacy_tournament_results.account_id",
    "旧版の大会結果",
    "INSERT INTO legacy_tournaments (id, name, game_id, starts_at, ends_at, finalized_at) VALUES ('t','大会','four-shogi',NULL,NULL,11)",
    "INSERT INTO legacy_tournament_results VALUES ('t','guest',1,12,1)",
  ],
  [
    "playing_seats.account_id",
    "対局中の印",
    "INSERT INTO playing_seats VALUES ('guest','room','match',11)",
  ],
  [
    "rated_entries.account_id",
    "レート戦の印",
    "INSERT INTO rated_entries VALUES ('guest','reversi','room',11)",
  ],
  [
    "open_room_seats.account_id",
    "ルームの席",
    "INSERT INTO open_room_seats VALUES ('room','guest')",
  ],
  [
    "reports.reporter_id",
    "通報した記録",
    `${report} ('r','guest','account','other','other','{}','other','key',11)`,
  ],
  [
    "reports.target_account_id",
    "通報された記録",
    `${report} ('r','other','account','guest','guest','{}','other','key',11)`,
  ],
  [
    "moderation_actions.target_id",
    "運営の操作",
    "INSERT INTO moderation_actions (id,admin_id,action,target_kind,target_id,report_count,created_at) VALUES ('m','admin','suspend','account','guest',1,11)",
  ],
  [
    "account_suspensions.account_id",
    "利用停止",
    "INSERT INTO account_suspensions VALUES ('guest','理由',11,NULL,'admin')",
  ],
  [
    "feedback.account_id",
    "フィードバック",
    "INSERT INTO feedback (id,account_id,kind,body,created_at) VALUES ('f','guest','bug','本文',11)",
  ],
  [
    "avatar_images.account_id",
    "アイコンの画像",
    "INSERT INTO avatar_images (id,account_id,format,state,created_at) VALUES ('i','guest','png','active',11)",
  ],
  [
    "cover_images.account_id",
    "カバー画像",
    "INSERT INTO cover_images VALUES ('i','guest','jpeg','retired',11,12)",
  ],
  [
    "account_identities.account_id",
    "ログイン手段",
    "INSERT INTO account_identities VALUES ('google','subject','guest',11)",
  ],
  [
    "legacy_record_accounts.account_id",
    "旧版から移した記録だけの人",
    "INSERT INTO legacy_record_accounts VALUES ('guest','名前')",
  ],
  [
    "account_merges.target_account_id",
    "統合先",
    "INSERT INTO account_merges VALUES ('source','guest',11)",
  ],
  ["accounts.id", "開始時刻より前", "UPDATE accounts SET created_at=9"],
  ["accounts.id", "開始時刻と同時", "UPDATE accounts SET created_at=10"],
  ["accounts.id", "作成から1日未満", "UPDATE accounts SET created_at=12"],
] satisfies [string, string, ...string[]][];

test.each(protectedGuests)("%s（%s）に該当する人を残す", async (_field, _reason, ...statements) => {
  await seed(enable, guest, ...statements);
  expect(await cleanupGuests(env.DB, now)).toBe(0);
  expect(await ids()).toEqual(["guest"]);
});

test("内部 ID を持つ列はゲストの片付けでの扱いを決めた一覧に載っている", async () => {
  // 名前で拾う列に加え、accounts を指す外部キーの列も拾う。名前の決まりから外れた列が増えても落ちる。
  const { results } = await env.DB.prepare(`
    SELECT tables.name || '.' || columns.name AS field
    FROM sqlite_master AS tables JOIN pragma_table_info(tables.name) AS columns
    WHERE tables.type = 'table' AND (
      columns.name LIKE '%account_id%' OR columns.name LIKE '%\\_by' ESCAPE '\\' OR columns.name IN (
        'reporter_id', 'admin_id', 'host_id', 'player_id', 'target_id', 'owner_id', 'user_id'
      )
      OR (tables.name = 'accounts' AND columns.name = 'id')
      OR (tables.name = 'open_rooms' AND columns.name = 'seats')
      OR (tables.name = 'reports' AND columns.name = 'snapshot')
      OR EXISTS (
        SELECT 1 FROM pragma_foreign_key_list(tables.name) AS keys
        WHERE keys."table" = 'accounts' AND keys."from" = columns.name
      )
    )
    ORDER BY field
  `).all<{ field: string }>();
  // 条件で守る列は、残ることを上で確かめたものに限る。
  const protectedFields = new Set(protectedGuests.map(([field]) => field));
  const cascaded = [
    "profiles.account_id",
    "account_favorite_games.account_id",
    "appearance_choices.account_id",
    "board_posting_bans.account_id",
    "match_tallies.account_id", // 集計の元の席は match_players で守る。
    "notification_state.account_id",
    "notifications.account_id",
  ];
  const unrelated = [
    "account_merges.source_account_id", // 統合元は統合時に削除済み。
    "account_suspensions.admin_id", // 管理者。
    "announcements.updated_by", // 管理者。
    "board_posting_bans.admin_id", // 管理者。
    "board_settings.updated_by", // 管理者。
    "board_posts.author_account_id", // ゲストは書けない。
    "board_posts.deleted_by", // 削除の理由。
    "board_topics.author_account_id", // ゲストは話題を作れない。
    "deleted_accounts.account_id", // 退会済み。
    "feedback.checked_by", // 管理者。
    "handle_history.account_id", // ゲストは @ID を持てない。
    "image_switch.updated_by", // 管理者。
    "legacy_profile_ids.account_id", // 旧版の人は開始時刻より前。
    "moderation_actions.admin_id", // 管理者。
    "open_rooms.host_id", // 席は open_room_seats で守る。
    "open_rooms.seats", // 同上。
    "premium_customers.account_id", // ゲストは加入できない。
    "premium_subscriptions.account_id", // 同上。
    "push_subscriptions.owner_id", // 購読は通知の片付けが扱う。
    "reports.snapshot", // 通報者と対象者は専用の列で守る。
    "reports.target_id", // アカウントが対象なら target_account_id で守る。
  ];
  expect(results.map(({ field }) => field)).toEqual(
    [...protectedFields, ...cascaded, ...unrelated].toSorted(),
  );
});
