import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { fourShogi } from "@tetraboard/four-shogi";
import {
  TICKET_PROTOCOL,
  tournamentQueueClose,
  type TournamentQueueInfo,
  type TournamentQueueMessage,
} from "@tetraboard/realtime-api";
import { afterEach, assert, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { GameRoom } from "../src/room/game-room.ts";
import { consume, issue } from "../src/queue/tickets.ts";
import { START_SWITCH_NAME } from "../src/start-switch.ts";
import { saveProgress } from "../src/tournament/queue-storage.ts";
import { handleRequest } from "../src/ws-route.ts";
import { readAlarm, runAlarmLikeProduction } from "./alarm.ts";
import { ticketProtocolHeaders } from "./socket-headers.ts";
import { waitWithFrozenDate } from "./wait.ts";

let info: TournamentQueueInfo;
let queue: ReturnType<typeof exports.TournamentQueue.getByName>;
const firstDeparture = () => info.startsAt + 300_000;
const player = (name: string) => info.id + name;
const startSwitch = () => exports.StartSwitch.getByName(START_SWITCH_NAME);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const startsAt = Date.now();
  info = {
    id: crypto.randomUUID(),
    gameId: "four-shogi",
    startsAt,
    endsAt: startsAt + 900_000,
    settings: { timeControl: { mainMs: 0, byoyomiMs: 30_000 } },
  };
  queue = exports.TournamentQueue.getByName(info.id);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await startSwitch().resume();
  vi.useRealTimers();
});

async function ticket(name: string, mu = 25, session = "session", address: string | null = null) {
  const result = await queue.issueTicket({
    tournament: info,
    accountId: player(name),
    session,
    mu,
    address,
  });
  assert(result.ok, JSON.stringify(result));
  return result.value.ticket;
}

function request(token: string) {
  return new Request(`https://example.com/ws/tournaments/${info.id}`, {
    headers: { Upgrade: "websocket", ...ticketProtocolHeaders(token) },
  });
}

async function join(name: string, mu = 25, token?: string) {
  const { webSocket: ws } = await queue.fetch(request(token ?? (await ticket(name, mu))));
  assert(ws);
  const messages: TournamentQueueMessage[] = [];
  const first = new Promise<TournamentQueueMessage>((resolve) =>
    ws.addEventListener("message", ({ data }) => resolve(JSON.parse(String(data))), { once: true }),
  );
  ws.addEventListener("message", ({ data }) => {
    messages.push(JSON.parse(String(data)));
  });
  const closed = new Promise<CloseEvent>((resolve) => ws.addEventListener("close", resolve));
  ws.accept();
  onTestFinished(() => ws.close());
  return { ws, first, messages, closed };
}

async function tick(at = Date.now() + 1) {
  vi.setSystemTime(at);
  expect(await runAlarmLikeProduction(queue)).toBe(true);
}

function players() {
  return runInDurableObject(queue, (_, { storage }) =>
    storage.sql
      .exec<{
        account_id: string;
        seq: number;
        state: string;
        room_id: string | null;
      }>("SELECT account_id, seq, state, room_id FROM players ORDER BY seq")
      .toArray(),
  );
}

function rooms() {
  return runInDurableObject(queue, (_, { storage }) =>
    storage.sql.exec("SELECT room_id, state, match_id FROM rooms").toArray(),
  );
}

async function joinFour() {
  const sockets = [];
  for (const name of ["a", "b", "c", "d"]) sockets.push(await join(name));
  return sockets;
}

test("券は一度だけ使え、つないだ人に人数と次回の出発時刻を送る", async () => {
  const token = await ticket("a");
  const response = await handleRequest(request(token), {
    rooms: exports.GameRoom,
    tournaments: exports.TournamentQueue,
    limiter: { limit: async () => ({ success: true }) },
  });
  expect(response.status).toBe(101);
  expect(response.headers.get("Sec-WebSocket-Protocol")).toBe(TICKET_PROTOCOL);
  const ws = response.webSocket!;
  const message = new Promise((resolve) =>
    ws.addEventListener("message", ({ data }) => resolve(JSON.parse(String(data))), { once: true }),
  );
  ws.accept();
  onTestFinished(() => ws.close());
  expect(await message).toEqual({
    type: "waiting",
    people: 1,
    nextDepartureAt: firstDeparture(),
    lastDepartureAt: info.startsAt + 600_000,
    paused: false,
    serverNow: Date.now(),
  });
  expect((await queue.fetch(request(token))).status).toBe(401);
  const second = await join("b");
  expect(await second.first).toMatchObject({ type: "waiting", people: 2 });
});

test("4 人そろったら出発時刻の前に組む", async () => {
  const sockets = await joinFour();
  const create = vi.spyOn(GameRoom.prototype, "createTournament");
  await tick();
  const [room] = await rooms();
  expect(room).toMatchObject({ state: "created", match_id: null });
  await Promise.all(sockets.map(({ closed }) => closed));
  for (const { messages } of sockets)
    expect(messages.at(-1)).toEqual({ type: "matched", roomId: room?.room_id });
  expect(create.mock.calls[0]?.[0].seats.map(({ kind }) => kind)).toEqual(Array(4).fill("human"));
});

test.each(["four-shogi", "four-reversi"])("%s は出発時刻に 1 人でも CPU と組む", async (gameId) => {
  info.gameId = gameId;
  const tier = fourShogi.ratedCpu!.tiers[0]!;
  const create = vi.spyOn(GameRoom.prototype, "createTournament");
  vi.setSystemTime(firstDeparture() - 1000);
  const a = await join("a", tier.rating);
  await tick(firstDeparture());
  expect((await a.closed).code).toBe(1000);
  expect(create).toHaveBeenCalledOnce();
  const input = create.mock.calls[0]?.[0];
  expect(input?.cpuLevel).toEqual(gameId === "four-shogi" ? { rated: tier.id } : 2);
  expect(input?.seats.filter(({ kind }) => kind === "cpu")).toHaveLength(3);
});

test("指している人を外して、ほかの人を元の順に戻す", async () => {
  const [a] = await joinFour();
  await env.DB.prepare("INSERT INTO playing_seats VALUES (?, 'other-room', 'match', ?)")
    .bind(player("a"), Date.now())
    .run();
  await tick();
  expect(await a!.closed).toMatchObject({ code: tournamentQueueClose.playing_elsewhere });
  expect((await players()).map(({ seq, state }) => [seq, state])).toEqual([
    [2, "waiting"],
    [3, "waiting"],
    [4, "waiting"],
  ]);
});

test.each(["tournament_ended", "match_start_paused"] as const)(
  "%s で印を解放する",
  async (code) => {
    const [a] = await joinFour();
    vi.spyOn(GameRoom.prototype, "createTournament").mockResolvedValue({
      ok: false,
      error: { code },
    });
    await tick();
    expect(
      await env.DB.prepare("SELECT 1 FROM playing_seats WHERE account_id = ?")
        .bind(player("a"))
        .first(),
    ).toBeNull();
    const ended = code === "tournament_ended";
    const reason = ended ? (await a!.closed).reason : null;
    expect(reason).toBe(ended ? "closed" : null);
    expect((await players()).map(({ state }) => state)).toEqual(
      ended ? [] : Array(4).fill("waiting"),
    );
  },
);

test("最後の出発を止めたまま終わりの時刻になったら、待っている人を閉じ、発行済みの券も断る", async () => {
  info.endsAt = info.startsAt + 620_000;
  const closing = info.startsAt + 600_000;
  vi.setSystemTime(closing - 1000);
  const a = await join("a");
  const old = await ticket("b");
  await startSwitch().pause(info.endsAt + 60_000);
  await tick(closing);
  expect(await players()).toMatchObject([{ state: "waiting" }]);
  await tick(info.endsAt);
  expect(await a.closed).toMatchObject({ reason: "closed" });
  expect((await queue.fetch(request(old))).status).toBe(404);
  expect(await players()).toEqual([]);
});

test("最後の出発でつながっている人を組み、切れていた人は残さない", async () => {
  const closing = info.startsAt + 600_000;
  vi.setSystemTime(closing - 1000);
  const a = await join("a");
  const b = await join("b");
  b.ws.close();
  await waitWithFrozenDate(() => expect(a.messages.at(-1)).toMatchObject({ people: 1 }));
  await tick(closing);
  expect(await a.closed).toMatchObject({ code: 1000 });
  expect(await players()).toMatchObject([{ account_id: player("a"), state: "matched" }]);
});

test("セッションを終えると一致する接続と未使用の券を無効にする", async () => {
  const a = await join("a", 25, await ticket("a", 25, "ending"));
  const ending = await ticket("a", 25, "ending");
  const current = await ticket("a", 25, "current");
  await queue.endSession({ playerId: player("a"), session: "ending" });
  expect(await a.closed).toMatchObject({ reason: "session_ended" });
  expect((await queue.fetch(request(ending))).status).toBe(401);
  expect(await (await join("a", 25, current)).first).toMatchObject({ people: 1 });
});

test("cancel は行を消し、心拍が途切れた接続は 45 秒の猶予を持つ", async () => {
  const a = await join("a");
  const b = await join("b");
  a.ws.send("cancel");
  expect(await a.closed).toMatchObject({ reason: "cancelled" });
  expect((await players()).map(({ seq }) => seq)).toEqual([2]);
  await tick(Date.now() + 45_000);
  expect(await b.closed).toMatchObject({ reason: "heartbeat_timeout" });
  const rejoined = await join("b");
  expect(await rejoined.first).toMatchObject({ people: 1 });
  expect((await players()).map(({ seq }) => seq)).toEqual([2]);
});

test("組の記録を起き直して続ける", async () => {
  const a = await join("a");
  const roomId = "recover-tournament";
  await runInDurableObject(queue, (_, { storage }) => {
    storage.sql.exec("UPDATE players SET state = 'matching', room_id = ?", roomId);
    saveProgress(storage.sql, {
      step: "claim",
      accountIds: [player("a")],
      createdAt: Date.now(),
      input: {
        tournamentId: info.id,
        roomId,
        gameId: "four-reversi",
        settings: info.settings,
        endsAt: info.endsAt,
        cpuLevel: 2,
        seats: [
          { kind: "human", playerId: player("a") },
          { kind: "cpu" },
          { kind: "cpu" },
          { kind: "cpu" },
        ],
      },
    });
  });
  await evictDurableObject(queue);
  await tick();
  await a.closed;
  expect(a.messages.at(-1)).toEqual({ type: "matched", roomId });
  expect(await rooms()).toEqual([{ room_id: roomId, state: "created", match_id: null }]);
});

test("取りやめで戻す人は元の順になり、始めた局と保存した局を記録する", async () => {
  await joinFour();
  await tick();
  const roomId = (await players())[0]?.room_id;
  assert(roomId);
  await env.DB.prepare("DELETE FROM playing_seats WHERE room_id = ?").bind(roomId).run();
  await queue.tournamentRoomAborted({ roomId, reason: "paused", returnees: [player("b")] });
  expect(await rooms()).toEqual([{ room_id: roomId, state: "aborted", match_id: null }]);
  vi.setSystemTime(Date.now() + 1);
  for (const name of ["e", "b", "f", "g"]) await join(name);
  expect((await players()).map(({ seq }) => seq)).toEqual([2, 5, 6, 7]);
  await tick();
  const nextRoomId = (await players())[0]?.room_id;
  assert(nextRoomId);
  await queue.tournamentRoomStarted({ roomId: nextRoomId, replaced: [player("b")] });
  expect(await players()).toEqual([]);
  expect(await rooms()).toContainEqual({ room_id: nextRoomId, state: "started", match_id: null });
  await queue.tournamentRoomSaved({ roomId: nextRoomId, matchId: "match" });
  expect(await rooms()).toContainEqual({ room_id: nextRoomId, state: "saved", match_id: "match" });
});

test("大会の券の種類を確かめ、旧式の券はレート戦用として読む", async () => {
  await runInDurableObject(queue, (_, { storage: { sql } }) => {
    const input = {
      accountId: "a",
      gameId: "four-shogi",
      rating: { rating: 25, sigma: null, games: 0 },
    };
    const legacy = issue(sql, { ...input, kind: "rated" });
    sql.exec("UPDATE tickets SET data = ? WHERE token = ?", JSON.stringify(input), legacy);
    expect(consume(sql, legacy, "rated")).toMatchObject({ ...input, kind: "rated" });
    const rated = issue(sql, { ...input, kind: "rated" });
    expect(consume(sql, rated, "tournament")).toBeNull();
  });
});

test("開始を止めている間の出発は持ち越し、解けたら組む", async () => {
  const create = vi.spyOn(GameRoom.prototype, "createTournament");
  vi.setSystemTime(firstDeparture() - 1000);
  const a = await join("a");
  await startSwitch().pause(firstDeparture() + 60_000);
  await tick(firstDeparture());
  expect(create).not.toHaveBeenCalled();
  expect(await players()).toMatchObject([{ state: "waiting" }]);
  await startSwitch().resume();
  await tick(firstDeparture() + 30_000);
  expect((await a.closed).code).toBe(1000);
  expect(create.mock.calls[0]?.[0].seats.filter(({ kind }) => kind === "cpu")).toHaveLength(3);
});

function cpuCounts(create: { mock: { calls: [{ seats: readonly { kind: string }[] }][] } }) {
  return create.mock.calls.map(
    ([input]) => input.seats.filter(({ kind }) => kind === "cpu").length,
  );
}

test.each([
  [
    "指している人",
    "playing_elsewhere",
    ["INSERT INTO playing_seats VALUES (?1, 'other-room', 'match', ?2)"],
  ],
  ["退会した人", "account_deleted", ["INSERT INTO deleted_accounts VALUES (?1, ?2)"]],
  [
    "利用停止の人",
    "account_suspended",
    [
      "INSERT INTO accounts (id, created_at) VALUES (?1, ?2)",
      "INSERT INTO account_suspensions VALUES (?1, 'other', ?2, NULL, 'admin')",
    ],
  ],
] as const)(
  "出発の組の%sを外し、残りの人で同じ出発をやり直す",
  async (_label, reason, statements) => {
    const create = vi.spyOn(GameRoom.prototype, "createTournament");
    vi.setSystemTime(firstDeparture() - 1000);
    const [a, b, c] = [await join("a"), await join("b"), await join("c")];
    await env.DB.batch(statements.map((sql) => env.DB.prepare(sql).bind(player("a"), Date.now())));
    await tick(firstDeparture());
    expect(await a!.closed).toMatchObject({ reason });
    await tick();
    await Promise.all([b!.closed, c!.closed]);
    expect(b!.messages.at(-1)).toMatchObject({ type: "matched" });
    expect(cpuCounts(create)).toEqual([2]);
    expect((await players()).map(({ account_id }) => account_id)).not.toContain(player("a"));
  },
);

test("ルームが開始を止めていたら、少し待って同じ出発をやり直す", async () => {
  const create = vi
    .spyOn(GameRoom.prototype, "createTournament")
    .mockResolvedValueOnce({ ok: false, error: { code: "match_start_paused" } });
  vi.setSystemTime(firstDeparture() - 1000);
  const a = await join("a");
  await tick(firstDeparture());
  expect(await players()).toMatchObject([{ state: "waiting" }]);
  await tick(firstDeparture() + 2000);
  expect((await a.closed).code).toBe(1000);
  expect(cpuCounts(create)).toEqual([3, 3]);
});

test("ルームが開始を止め続けたら、やり直しの間隔を延ばす", async () => {
  const create = vi
    .spyOn(GameRoom.prototype, "createTournament")
    .mockResolvedValueOnce({ ok: false, error: { code: "match_start_paused" } })
    .mockResolvedValueOnce({ ok: false, error: { code: "match_start_paused" } })
    .mockResolvedValueOnce({ ok: false, error: { code: "match_start_paused" } });
  vi.setSystemTime(firstDeparture() - 1000);
  const a = await join("a");
  await tick(firstDeparture());
  await tick(firstDeparture() + 2000);
  expect(create).toHaveBeenCalledTimes(2);
  await tick(firstDeparture() + 2000 + 3999);
  expect(create).toHaveBeenCalledTimes(2);
  await tick(firstDeparture() + 6000);
  expect(create).toHaveBeenCalledTimes(3);
  await tick(firstDeparture() + 6000 + 7999);
  expect(create).toHaveBeenCalledTimes(3);
  await tick(firstDeparture() + 14_000);
  expect((await a.closed).code).toBe(1000);
  expect(create).toHaveBeenCalledTimes(4);
});

test("最後の出発でも、やり直しが済んでから受け付けを閉じる", async () => {
  const closing = info.startsAt + 600_000;
  vi.setSystemTime(closing - 1000);
  const a = await join("a");
  const b = await join("b");
  await env.DB.prepare("INSERT INTO playing_seats VALUES (?, 'other-room', 'match', ?)")
    .bind(player("a"), Date.now())
    .run();
  await tick(closing);
  expect(await a.closed).toMatchObject({ reason: "playing_elsewhere" });
  expect(await players()).toMatchObject([{ account_id: player("b"), state: "waiting" }]);
  await tick();
  expect((await b.closed).code).toBe(1000);
});

test("出発の時刻に 4 人の組と CPU の組を同じ Alarm で作る", async () => {
  const create = vi.spyOn(GameRoom.prototype, "createTournament");
  vi.setSystemTime(firstDeparture() - 1000);
  for (const name of ["a", "b", "c", "d", "e"]) await join(name);
  await tick(firstDeparture());
  expect(cpuCounts(create).toSorted()).toEqual([0, 3]);
});

test("結果の分からない組は、印の猶予のあとに組み直す", async () => {
  const create = vi
    .spyOn(GameRoom.prototype, "createTournament")
    .mockRejectedValue(new Error("届かない"));
  vi.setSystemTime(firstDeparture() - 1000);
  const a = await join("a");
  await tick(firstDeparture());
  expect(create).toHaveBeenCalledTimes(3);
  const retryAt = Date.now() + 60_000;
  expect(
    await runInDurableObject(queue, (_, { storage }) =>
      storage.sql.exec("SELECT state, retry_at, departure_due FROM players").toArray(),
    ),
  ).toEqual([{ state: "waiting", retry_at: retryAt, departure_due: 1 }]);
  create.mockRestore();
  await env.DB.prepare("DELETE FROM playing_seats").run();
  await runInDurableObject(queue, (_, { storage }) =>
    storage.sql.exec("UPDATE players SET retry_at = ?", Date.now() + 1),
  );
  await tick(Date.now() + 1);
  expect((await a.closed).code).toBe(1000);
});

test("ルームを作る段から起き直して続ける", async () => {
  const a = await join("a");
  const roomId = "recover-create";
  const create = vi.spyOn(GameRoom.prototype, "createTournament");
  await env.DB.prepare("INSERT INTO playing_seats VALUES (?, ?, '', ?)")
    .bind(player("a"), roomId, Date.now())
    .run();
  await runInDurableObject(queue, (_, { storage }) => {
    storage.sql.exec("UPDATE players SET state = 'matching', room_id = ?", roomId);
    saveProgress(storage.sql, {
      step: "create",
      attempts: 1,
      accountIds: [player("a")],
      createdAt: Date.now(),
      input: {
        tournamentId: info.id,
        roomId,
        gameId: "four-reversi",
        settings: info.settings,
        endsAt: info.endsAt,
        cpuLevel: 2,
        seats: [
          { kind: "human", playerId: player("a") },
          { kind: "cpu" },
          { kind: "cpu" },
          { kind: "cpu" },
        ],
      },
    });
  });
  await evictDurableObject(queue);
  await tick();
  await a.closed;
  expect(a.messages.at(-1)).toEqual({ type: "matched", roomId });
  expect(create).toHaveBeenCalledOnce();
});

test("知らせが組み終わる前に届いても、2 回届いても、順が入れ替わっても記録は壊れない", async () => {
  await runInDurableObject(queue, (_, { storage }) =>
    saveProgress(storage.sql, {
      step: "create",
      attempts: 0,
      accountIds: [],
      createdAt: 1,
      input: {
        tournamentId: info.id,
        roomId: "early",
        gameId: "four-reversi",
        settings: info.settings,
        endsAt: info.endsAt,
        cpuLevel: 2,
        seats: [],
      },
    }),
  );
  await queue.tournamentRoomStarted({ roomId: "early", replaced: [] });
  expect(await rooms()).toEqual([{ room_id: "early", state: "started", match_id: null }]);
  await queue.tournamentRoomSaved({ roomId: "early", matchId: "m" });
  await queue.tournamentRoomSaved({ roomId: "early", matchId: "m" });
  await queue.tournamentRoomStarted({ roomId: "early", replaced: [] });
  expect(await rooms()).toEqual([{ room_id: "early", state: "saved", match_id: "m" }]);
});

test("2 つ目のタブが前のタブを置き換え、前のタブの cancel は効かない", async () => {
  const first = await join("a");
  const second = await join("a");
  expect(await first.closed).toMatchObject({ reason: "replaced" });
  try {
    first.ws.send("cancel");
  } catch {
    // 閉じたあとは送れない。
  }
  expect(await second.first).toMatchObject({ type: "waiting", people: 1 });
  expect(await players()).toMatchObject([{ account_id: player("a"), state: "waiting" }]);
});

test("組まれたあとに抜けた人は、90 秒より前でも並び直せ、始めた知らせで消えない", async () => {
  const sockets = await joinFour();
  await tick();
  await Promise.all(sockets.map(({ closed }) => closed));
  const roomId = (await players())[0]?.room_id;
  assert(roomId);
  vi.setSystemTime(Date.now() + 1000);
  const again = await join("a");
  expect(await again.first).toMatchObject({ type: "waiting", people: 1 });
  await queue.tournamentRoomStarted({ roomId, replaced: [] });
  expect(await players()).toMatchObject([{ account_id: player("a"), state: "waiting" }]);
});

test("続きが例外を投げる組はほかの組を止めず、終わりの時刻を過ぎたらあきらめて Alarm を止める", async () => {
  info.endsAt = info.startsAt + 30_000;
  const sockets = await joinFour();
  const batch = vi.spyOn(env.DB, "batch").mockRejectedValue(new Error("壊れた"));
  await tick();
  batch.mockRestore();
  const others = [];
  for (const name of ["e", "f", "g", "h"]) others.push(await join(name));
  await tick();
  await Promise.all(others.map(({ closed }) => closed));
  for (const { messages } of others) expect(messages.at(-1)).toMatchObject({ type: "matched" });
  vi.spyOn(env.DB, "batch").mockRejectedValue(new Error("壊れた"));
  await tick(info.endsAt);
  for (const { closed } of sockets) expect(await closed).toMatchObject({ reason: "create_failed" });
  expect(
    await runInDurableObject(queue, (_, { storage }) =>
      storage.sql.exec("SELECT room_id FROM groups_pending").toArray(),
    ),
  ).toEqual([]);
  // 組めた人の行と券の見切りが済めば、Alarm は鳴りやむ。
  for (let i = 0; i < 5; i++) {
    const at = await readAlarm(queue);
    if (at === null) break;
    await tick(Math.max(at, Date.now() + 1));
  }
  expect(await readAlarm(queue)).toBeNull();
});

test("接続元は大会ごとの鍵で HMAC にし、元の値を持たない", async () => {
  await join("a", 25, await ticket("a", 25, "session", "192.0.2.1"));
  await join("b", 25, await ticket("b", 25, "session", "192.0.2.1"));
  await join("c", 25, await ticket("c", 25, "session", null));
  const rows = await runInDurableObject(queue, (_, { storage }) =>
    storage.sql
      .exec<{ address_key: string | null }>("SELECT address_key FROM players ORDER BY seq")
      .toArray(),
  );
  expect(rows[0]?.address_key).toMatch(/^[0-9a-f]{32}$/);
  expect(rows[1]?.address_key).toBe(rows[0]?.address_key);
  expect(rows[2]?.address_key).toBeNull();
  const stored = await runInDurableObject(queue, (_, { storage }) =>
    JSON.stringify(storage.sql.exec("SELECT * FROM players").toArray()),
  );
  expect(stored).not.toContain("192.0.2.1");
});

test("切れてつなぎ直しても、並んだ時刻は変えない", async () => {
  vi.setSystemTime(firstDeparture() - 10_000);
  const joinedAt = Date.now();
  const a = await join("a");
  a.ws.close();
  vi.setSystemTime(joinedAt + 5000);
  const again = await join("a");
  expect(await again.first).toMatchObject({ type: "waiting", people: 1 });
  expect(
    await runInDurableObject(queue, (_, { storage }) =>
      storage.sql.exec("SELECT joined_at FROM players").toArray(),
    ),
  ).toEqual([{ joined_at: joinedAt }]);
});

async function formWithWaitingSeat(aborted: boolean) {
  const original = GameRoom.prototype.createTournament;
  vi.spyOn(GameRoom.prototype, "createTournament").mockImplementation(async function (
    this: GameRoom,
    input,
  ) {
    const result = await original.call(this, input);
    if (aborted)
      await exports.TournamentQueue.getByName(info.id).tournamentRoomAborted({
        roomId: input.roomId,
        reason: "nobody",
        returnees: [],
      });
    return result;
  });
  const leave = vi.spyOn(GameRoom.prototype, "leaveWaiting").mockResolvedValue(undefined as never);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO open_rooms (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
       VALUES (?3, 'four-shogi', 'r', '{}', 'waiting', '[]', ?1, 3, 1, ?2)`,
    ).bind(player("a"), Date.now(), player("waiting-room")),
    env.DB.prepare("INSERT INTO open_room_seats VALUES (?, ?)").bind(
      player("waiting-room"),
      player("a"),
    ),
  ]);
  const sockets = await joinFour();
  await tick();
  return { leave, sockets };
}

test("組めたら、ほかの待っているルームの席を外す", async () => {
  const { leave, sockets } = await formWithWaitingSeat(false);
  await Promise.all(sockets.map(({ closed }) => closed));
  await vi.waitFor(() => expect(leave).toHaveBeenCalledOnce());
});

test("作る間に取りやめになったルームでは、待っているルームの席を外さず待ち順に戻す", async () => {
  const { leave } = await formWithWaitingSeat(true);
  expect((await players()).map(({ state }) => state)).toEqual(Array(4).fill("waiting"));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(leave).not.toHaveBeenCalled();
});
