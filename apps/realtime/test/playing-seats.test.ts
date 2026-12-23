import { env } from "cloudflare:workers";
import {
  claimPlayingSeatStatements,
  isUniqueConflict,
  playingSeatGraceMs,
  releaseInactivePlayingSeatsStatement,
  releasePlayingSeatsStatement,
  resolvePlayingSeats,
  type Database,
  type PlayingSeatRow,
  type Statement,
} from "@tetraboard/playing-seats";
import { expect, test, vi } from "vitest";

test("60 秒ぴったりの印と RPC に失敗した印を残し、古く所在のない印だけを条件つきで消す", async () => {
  const now = 100_000;
  const rows = [
    { account_id: "fresh", room_id: "first", created_at: now - playingSeatGraceMs },
    { account_id: "error", room_id: "second", created_at: 0 },
    { account_id: "stale", room_id: "third", created_at: 1 },
  ] satisfies PlayingSeatRow[];
  const run = vi.fn<(query: string, params: unknown[]) => void>();
  class FakeStatement implements Statement<FakeStatement> {
    constructor(
      private query: string,
      private params: unknown[] = [],
    ) {}
    bind(...params: unknown[]) {
      return new FakeStatement(this.query, params);
    }
    async first<T>() {
      return null as T | null;
    }
    async all<T>() {
      return { results: rows as T[] };
    }
    async run() {
      run(this.query, this.params);
    }
  }
  const db: Database<FakeStatement> = { prepare: (query) => new FakeStatement(query) };
  const askRoom = vi.fn<(id: string, accountId: string) => Promise<boolean>>(async (id) => {
    if (id === "second") throw new Error("RPC");
    return false;
  });
  expect(
    await resolvePlayingSeats(
      db,
      rows.map((row) => row.account_id),
      { now, askRoom },
    ),
  ).toEqual(
    new Map([
      ["fresh", { roomId: "first", createdAt: 40_000 }],
      ["error", { roomId: "second", createdAt: 0 }],
    ]),
  );
  expect(askRoom.mock.calls).toEqual([
    ["second", "error"],
    ["third", "stale"],
  ]);
  expect(run).toHaveBeenCalledExactlyOnceWith(
    "DELETE FROM playing_seats WHERE account_id = ? AND room_id = ? AND created_at = ?",
    ["stale", "third", 1],
  );
});

test("D1 の衝突は一括書き込みを取り消し、前の局の遅れた削除は次の局に届かない", async () => {
  const db = env.DB;
  const claim = (roomId: string, matchId: string, accountIds: string[]) =>
    db.batch(
      claimPlayingSeatStatements(db, { roomId, matchId, accountIds, now: 100, replaceRoom: true }),
    );
  const first = "playing-seats-store-first";
  const second = "playing-seats-store-second";
  await claim(first, "old", ["store-a", "store-b"]);
  await expect(claim(second, "blocked", ["store-c", "store-a"])).rejects.toSatisfy(
    isUniqueConflict,
  );
  const read = () =>
    db
      .prepare(
        "SELECT account_id, match_id FROM playing_seats WHERE room_id IN (?, ?) ORDER BY account_id",
      )
      .bind(first, second)
      .all()
      .then((result) => result.results);
  expect(await read()).toEqual([
    { account_id: "store-a", match_id: "old" },
    { account_id: "store-b", match_id: "old" },
  ]);
  await claim(first, "new", ["store-a", "store-b"]);
  await releasePlayingSeatsStatement(db, { roomId: first, matchId: "old" }).run();
  await releaseInactivePlayingSeatsStatement(db, {
    roomId: first,
    matchId: "new",
    activeAccountIds: ["store-b"],
  }).run();
  expect(await read()).toEqual([{ account_id: "store-b", match_id: "new" }]);
});

test("退会と利用停止の人に印を書かない", async () => {
  const db = env.DB;
  await db.batch([
    db.prepare("INSERT INTO deleted_accounts VALUES ('playing-deleted', 0)"),
    db.prepare("INSERT INTO accounts VALUES ('playing-suspended', 0)"),
    db.prepare(`INSERT INTO account_suspensions
      (account_id, reason, admin_id, starts_at, ends_at)
      VALUES ('playing-suspended', 'harassment', 'admin', 0, NULL)`),
  ]);
  const results = await db.batch(
    claimPlayingSeatStatements(db, {
      roomId: "eligibility",
      matchId: "",
      accountIds: ["playing-deleted", "playing-suspended", "playing-eligible"],
      now: 100,
      replaceRoom: false,
    }),
  );
  expect(results.map(({ meta }) => meta.changes)).toEqual([0, 0, 1]);
});
