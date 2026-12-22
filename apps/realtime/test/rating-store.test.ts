import { env } from "cloudflare:workers";
import {
  blockingRatedEntry,
  prepareRatedArchive,
  ratedEntryGraceMs,
  ratedEntryStatements,
  ratingChangeStatements,
  resolveRatedEntries,
  type AskRoomEntryStatus,
  type LiveRatedEntry,
  type RoomEntryStatus,
} from "@tetraboard/rating-store";
import { expect, test, vi } from "vitest";

const now = 100_000;
const gameId = "reversi";

function archive(name: string, games = 0) {
  return {
    matchId: `match-${name}`,
    gameId,
    roomId: `room-${name}`,
    changes: [change(name, games)],
    now,
  };
}

function change(accountId: string, games = 0) {
  return {
    snapshot: { accountId, games, rating: 1500, sigma: null },
    games: games + 1,
    rating: 1532,
    sigma: null,
  };
}

function account(id: string) {
  return env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").bind(id, now).run();
}

function entries(roomId: string, accountIds: string[], game = gameId, createdAt = now) {
  return ratedEntryStatements(env.DB, { gameId: game, roomId, accountIds, now: createdAt });
}

async function readEntries(accountId: string) {
  return (
    await env.DB.prepare(
      "SELECT game_id, room_id FROM rated_entries WHERE account_id = ? ORDER BY game_id",
    )
      .bind(accountId)
      .all()
  ).results;
}

function readRating(accountId: string) {
  return env.DB.prepare(
    "SELECT rating, sigma, games, updated_at FROM ratings WHERE account_id = ? AND game_id = ?",
  )
    .bind(accountId, gameId)
    .first();
}

async function readChanges(matchId: string) {
  return (
    await env.DB.prepare("SELECT * FROM rating_changes WHERE match_id = ?").bind(matchId).all()
  ).results;
}

test("初めての局でレートと履歴を保存し、そのルームの印を消す", async () => {
  const id = "rating-first";
  const input = archive(id);
  await account(id);
  await env.DB.batch([
    ...entries(input.roomId, [id]),
    ...entries("room-first-other", [id], "shogi"),
  ]);
  const prepared = await prepareRatedArchive(env.DB, input);
  expect(prepared).toMatchObject({ exclusion: null, conflicts: [] });
  await env.DB.batch(prepared.statements);
  expect(await readRating(id)).toEqual({ rating: 1532, sigma: null, games: 1, updated_at: now });
  expect(await readChanges(input.matchId)).toEqual([
    {
      match_id: input.matchId,
      account_id: id,
      game_id: gameId,
      games: 1,
      rating_before: 1500,
      rating_after: 1532,
      sigma_before: null,
      sigma_after: null,
      created_at: now,
    },
  ]);
  expect(await readEntries(id)).toEqual([{ game_id: "shogi", room_id: "room-first-other" }]);
});

test("保存の確定のあとに呼び直しても、ずれと見ず、レートと履歴は 1 局分だけ残る", async () => {
  const id = "rating-replay";
  const input = archive(id);
  await account(id);
  await env.DB.batch((await prepareRatedArchive(env.DB, input)).statements);
  // 応答だけが失われ、ADR 0011 の再試行で呼び直した場合。
  const retried = await prepareRatedArchive(env.DB, input);
  expect(retried).toMatchObject({ exclusion: null, conflicts: [] });
  await env.DB.batch(retried.statements);
  expect(await readChanges(input.matchId)).toHaveLength(1);
  expect(await readRating(id)).toEqual({ rating: 1532, sigma: null, games: 1, updated_at: now });
});

test("既存のレートを控えの 3 局から 4 局に更新する", async () => {
  const id = "rating-update";
  const input = archive(id, 3);
  await account(id);
  await env.DB.prepare("INSERT INTO ratings VALUES (?, ?, 1500, NULL, 3, ?)")
    .bind(id, gameId, now - 1)
    .run();
  const { statements } = await prepareRatedArchive(env.DB, input);
  await env.DB.batch(statements);
  expect(await readRating(id)).toEqual({ rating: 1532, sigma: null, games: 4, updated_at: now });
  expect(await readChanges(input.matchId)).toMatchObject([
    { games: 4, rating_before: 1500, rating_after: 1532 },
  ]);
});

test("控えの局数がずれていれば、印だけを消す", async () => {
  const id = "rating-conflict";
  const input = archive(id);
  const missingId = "rating-conflict-missing";
  await account(id);
  await account(missingId);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO ratings VALUES (?, ?, 1500, NULL, 3, ?)").bind(id, gameId, now),
    ...entries(input.roomId, [id]),
  ]);
  const before = await readRating(id);
  const prepared = await prepareRatedArchive(env.DB, {
    ...input,
    changes: [...input.changes, change(missingId, 2)],
  });
  expect(prepared).toMatchObject({
    exclusion: "rating_conflict",
    conflicts: [
      { accountId: id, expectedGames: 0, actualGames: 3 },
      { accountId: missingId, expectedGames: 2, actualGames: 0 },
    ],
  });
  expect(prepared.statements).toHaveLength(1);
  await env.DB.batch(prepared.statements);
  expect(await readRating(id)).toEqual(before);
  expect(await readChanges(input.matchId)).toEqual([]);
  expect(await readEntries(id)).toEqual([]);
});

test("確認後に履歴の局数が競合すると batch 全体を取り消す", async () => {
  const id = "rating-race";
  const other = "rating-race-other";
  const input = archive(id);
  await account(id);
  await account(other);
  await env.DB.batch(entries(input.roomId, [id, other]));
  const prepared = await prepareRatedArchive(env.DB, {
    ...input,
    changes: [change(other), ...input.changes],
  });
  const winningMatch = "match-race-winner";
  await env.DB.batch(ratingChangeStatements(env.DB, { ...input, matchId: winningMatch }));
  await expect(env.DB.batch(prepared.statements)).rejects.toThrow(/rating_changes\.account_id/);
  expect(await readChanges(input.matchId)).toEqual([]);
  expect(await readChanges(winningMatch)).toHaveLength(1);
  expect(await readRating(other)).toBeNull();
  expect(await readEntries(id)).toEqual([{ game_id: gameId, room_id: input.roomId }]);
  expect(await readEntries(other)).toEqual([{ game_id: gameId, room_id: input.roomId }]);
});

test("ほかの対局の履歴に控えの次の局がある人は、ratings が合っていてもずれとする", async () => {
  const id = "rating-history-ahead";
  const deleted = "rating-history-ahead-deleted";
  const input = archive(id, 3);
  await account(id);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO ratings VALUES (?, ?, 1500, NULL, 3, ?)").bind(id, gameId, now),
    ...ratingChangeStatements(env.DB, {
      ...input,
      matchId: "match-history-ahead-other",
      changes: [change(id, 3), change(deleted, 0)],
    }).filter((_, index) => index % 2 === 0),
    ...entries(input.roomId, [id]),
  ]);
  const prepared = await prepareRatedArchive(env.DB, {
    ...input,
    changes: [...input.changes, change(deleted, 0)],
  });
  expect(prepared).toMatchObject({
    exclusion: "rating_conflict",
    conflicts: [
      { accountId: id, expectedGames: 3, actualGames: 4 },
      { accountId: deleted, expectedGames: 0, actualGames: 1 },
    ],
  });
  await env.DB.batch(prepared.statements);
  expect(await readChanges(input.matchId)).toEqual([]);
  expect(await readEntries(id)).toEqual([]);
});

test("退会した人はずれに数えず、履歴は保存でき、現在のレートは作らない", async () => {
  const id = "rating-deleted";
  const input = archive(id, 3);
  const prepared = await prepareRatedArchive(env.DB, input);
  expect(prepared).toMatchObject({ exclusion: null, conflicts: [] });
  const { statements } = prepared;
  await env.DB.batch(statements);
  expect(await readRating(id)).toBeNull();
  expect(await readChanges(input.matchId)).toHaveLength(1);
});

test("控えから 1 局増えていない変化を拒む", () => {
  const input = archive("rating-invalid");
  expect(() =>
    ratingChangeStatements(env.DB, {
      ...input,
      changes: [{ ...change("rating-invalid"), games: 2 }],
    }),
  ).toThrow(/局数/);
});

test("印の競合で batch 全体を取り消し、別のゲームの印は書ける", async () => {
  const id = "entry-conflict";
  const other = "entry-conflict-other";
  await env.DB.batch(entries("entry-original-room", [id]));
  await expect(env.DB.batch(entries("entry-conflicting-room", [other, id]))).rejects.toThrow(
    /rated_entries\.account_id/,
  );
  expect(await readEntries(other)).toEqual([]);
  await env.DB.batch(entries("entry-shogi-room", [id], "shogi"));
  expect(await readEntries(id)).toEqual([
    { game_id: gameId, room_id: "entry-original-room" },
    { game_id: "shogi", room_id: "entry-shogi-room" },
  ]);
});

test("新しい印は RPC を呼ばず、古い印はルームの返答に従って片付ける", async () => {
  const id = "entry-resolve";
  const old = now - ratedEntryGraceMs;
  await env.DB.batch([
    ...entries("entry-recent", [id], "recent", old + 1),
    ...entries("entry-future", [id], "future", now + 1),
    ...entries("entry-playing", [id], "playing", old),
    ...entries("entry-finished", [id], "finished", old),
    ...entries("entry-none", [id], "none", old),
    ...entries("entry-missing", [id], "missing", old),
  ]);
  const replies = new Map<string, RoomEntryStatus>([
    ["entry-playing", "playing"],
    ["entry-finished", "finished"],
    ["entry-none", "none"],
    ["entry-missing", "room_not_found"],
  ]);
  const askRoom = vi.fn<AskRoomEntryStatus>(async (roomId: string, _accountId: string) => {
    const reply = replies.get(roomId);
    if (reply === undefined) throw new Error(`予期しない RPC: ${roomId}`);
    return reply;
  });
  const resolved = await resolveRatedEntries(env.DB, id, { now, askRoom });
  expect(askRoom.mock.calls.toSorted()).toEqual(
    [...replies.keys()].toSorted().map((roomId) => [roomId, id]),
  );
  expect(resolved.toSorted((a, b) => a.gameId.localeCompare(b.gameId))).toEqual([
    { gameId: "finished", roomId: "entry-finished", createdAt: old, status: "finished" },
    { gameId: "future", roomId: "entry-future", createdAt: now + 1, status: "playing" },
    { gameId: "playing", roomId: "entry-playing", createdAt: old, status: "playing" },
    { gameId: "recent", roomId: "entry-recent", createdAt: old + 1, status: "playing" },
  ]);
  expect(await readEntries(id)).toEqual([
    { game_id: "finished", room_id: "entry-finished" },
    { game_id: "future", room_id: "entry-future" },
    { game_id: "playing", room_id: "entry-playing" },
    { game_id: "recent", room_id: "entry-recent" },
  ]);
});

test("RPC を待つ間に別のルームに書き直された印は消さない", async () => {
  const id = "entry-replaced";
  await env.DB.batch(entries("entry-old-room", [id], gameId, now - ratedEntryGraceMs));
  const askRoom = vi.fn<AskRoomEntryStatus>(async (): Promise<RoomEntryStatus> => {
    await env.DB.prepare(
      "UPDATE rated_entries SET room_id = ?, created_at = ? WHERE account_id = ? AND game_id = ?",
    )
      .bind("entry-new-room", now, id, gameId)
      .run();
    return "none";
  });
  expect(await resolveRatedEntries(env.DB, id, { now, askRoom })).toEqual([]);
  expect(askRoom).toHaveBeenCalledExactlyOnceWith("entry-old-room", id);
  expect(await readEntries(id)).toEqual([{ game_id: gameId, room_id: "entry-new-room" }]);
});

test("RPC の失敗を呼び出し側に伝え、印を残す", async () => {
  const id = "entry-rpc-failure";
  const roomId = "entry-rpc-failure-room";
  await env.DB.batch([
    ...entries(roomId, [id], gameId, now - ratedEntryGraceMs),
    ...entries("entry-rpc-none-room", [id], "shogi", now - ratedEntryGraceMs),
  ]);
  const failure = new Error("RPC failure");
  const askRoom = vi.fn<AskRoomEntryStatus>(async (room: string): Promise<RoomEntryStatus> => {
    if (room === roomId) throw failure;
    return "none";
  });
  await expect(resolveRatedEntries(env.DB, id, { now, askRoom })).rejects.toBe(failure);
  expect(await readEntries(id)).toEqual([
    { game_id: gameId, room_id: roomId },
    { game_id: "shogi", room_id: "entry-rpc-none-room" },
  ]);
});

test("対局中の印は全ゲームを、保存待ちの印は同じゲームだけを止める", () => {
  const finished: LiveRatedEntry = {
    gameId,
    roomId: "blocking-finished",
    createdAt: now,
    status: "finished",
  };
  const playing: LiveRatedEntry = {
    gameId: "shogi",
    roomId: "blocking-playing",
    createdAt: now,
    status: "playing",
  };
  expect(blockingRatedEntry([finished, playing], gameId)).toBe(playing);
  expect(blockingRatedEntry([finished], "shogi")).toBeNull();
  expect(blockingRatedEntry([finished], gameId)).toBe(finished);
});
