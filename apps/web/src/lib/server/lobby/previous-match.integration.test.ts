import { env } from "cloudflare:workers";
import { fourShogi } from "@tetraboard/four-shogi";
import { expect, test } from "vitest";
import { readPreviousMatch } from "./previous-match";

const settings = {
  mode: "doubles",
  timeControl: { mainMs: 300_000, byoyomiMs: 30_000 },
  threePlayerAttackProhibited: true,
};
const parseSettings = (gameId: string, input: unknown) =>
  gameId === fourShogi.id ? fourShogi.parseSettings(input) : null;

async function saveMatch(
  id: string,
  endedAt: number,
  players: readonly ({ account: string } | { level: unknown })[],
  gameId = "four-shogi",
  settingsJson = JSON.stringify(settings),
) {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO matches (id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
         VALUES (?, ?, 1, ?, ?, 0, ?, '{}')`,
    ).bind(id, gameId, settingsJson, players.length, endedAt),
    ...players.map((player, seat) =>
      env.DB.prepare(
        "INSERT INTO match_players (match_id, seat, kind, account_id, rank, cpu_level, ended_at) VALUES (?, ?, ?, ?, 1, ?, ?)",
      ).bind(
        id,
        seat,
        "account" in player ? "human" : "cpu",
        "account" in player ? player.account : null,
        "level" in player ? JSON.stringify(player.level) : null,
        endedAt,
      ),
    ),
  ]);
}

test("本人と統合元のうち、最新の対局の席と CPU の強さを読む", async () => {
  const account = "lobby-member";
  const source = "lobby-merged-guest";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(account),
    env.DB.prepare(
      "INSERT INTO account_merges (source_account_id, target_account_id, merged_at) VALUES (?, ?, 0)",
    ).bind(source, account),
  ]);
  const cpu = { level: 1 };
  await saveMatch("lobby-earlier", 1, [{ account }, cpu, cpu, cpu]);
  await saveMatch("lobby-latest", 2, [cpu, { account: source }, { level: 3 }, cpu]);
  await saveMatch("lobby-unrelated", 3, [{ account: "other" }, cpu, cpu, cpu]);

  expect(await readPreviousMatch(env.DB, account, parseSettings)).toEqual({
    gameId: "four-shogi",
    settings,
    seat: 1,
    cpus: [
      { seat: 0, level: 1 },
      { seat: 2, level: 3 },
      { seat: 3, level: 1 },
    ],
    endedAt: 2,
    kind: "cpu",
  });
});

test("ほかの人と CPU の両方がいた対局は友達との対局とする", async () => {
  const account = "lobby-friends";
  await saveMatch("lobby-friends-match", 4, [
    { account },
    { account: "friend" },
    { level: 1 },
    { level: 3 },
  ]);
  expect(await readPreviousMatch(env.DB, account, parseSettings)).toMatchObject({
    kind: "friends",
    seat: 0,
    cpus: [
      { seat: 2, level: 1 },
      { seat: 3, level: 3 },
    ],
  });
});

test.each([
  ["gomoku", "{}"],
  ["four-shogi", "{}"],
  ["four-shogi", "{"],
])("最新の対局 %s の設定 %s を使えなければカードを出さない", async (gameId, json) => {
  const account = `lobby-unavailable-${gameId}-${json}`;
  const players = [{ account }, { level: 1 }, { level: 1 }, { level: 1 }];
  await saveMatch(`${account}-earlier`, 1, players);
  await saveMatch(`${account}-latest`, 2, players, gameId, json);
  expect(await readPreviousMatch(env.DB, account, parseSettings)).toBeNull();
});

test("対局がなければカードを出さない", async () => {
  expect(await readPreviousMatch(env.DB, "lobby-new", parseSettings)).toBeNull();
});

test("ルームの局より新しい旧版の局は、前回の対局の候補にしない", async () => {
  const account = "lobby-legacy";
  const players = [{ account }, { level: 1 }, { level: 1 }, { level: 1 }];
  await saveMatch("lobby-legacy-match", 2, players);
  await env.DB.prepare(
    "UPDATE matches SET origin = 'legacy' WHERE id = 'lobby-legacy-match'",
  ).run();
  expect(await readPreviousMatch(env.DB, account, parseSettings)).toBeNull();
  await saveMatch("lobby-room-match", 1, players);
  expect(await readPreviousMatch(env.DB, account, parseSettings)).toMatchObject({ endedAt: 1 });
});

test("前回がレート戦なら設定や CPU の席を引き継がない", async () => {
  const account = "lobby-rated-member";
  const cpu = { level: { rated: "r1" } };
  await saveMatch("lobby-rated", 10, [{ account }, cpu, cpu, cpu]);
  await env.DB.prepare("UPDATE matches SET rated = 1 WHERE id = 'lobby-rated'").run();
  expect(await readPreviousMatch(env.DB, account, parseSettings)).toEqual({
    kind: "rated",
    gameId: "four-shogi",
    endedAt: 10,
  });
});

test("大会の対局は前回の続きから除き、その前のふつうの対局を読む", async () => {
  const account = "lobby-tournament";
  const cpu = { level: 1 };
  await saveMatch("lobby-before-tournament", 10, [{ account }, cpu, cpu, cpu]);
  await saveMatch("lobby-tournament-match", 11, [{ account }, cpu, cpu, cpu]);
  await env.DB.prepare("UPDATE matches SET tournament_id = 'winter' WHERE id = ?")
    .bind("lobby-tournament-match")
    .run();
  expect(await readPreviousMatch(env.DB, account, parseSettings)).toMatchObject({
    kind: "cpu",
    endedAt: 10,
  });
});
