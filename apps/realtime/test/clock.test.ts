import { ticketProtocolHeaders } from "./socket-headers.ts";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { runAlarmLikeProduction, startReadyMatch } from "./alarm.ts";
import { env, exports } from "cloudflare:workers";
import type { GameRoomRpc, RoomResult, RoomSnapshot } from "@tetraboard/realtime-api";
import { reversi, type ReversiView } from "@tetraboard/reversi";
import { afterEach, assert, expect, onTestFinished, test, vi } from "vitest";

type RoomStub = DurableObjectStub & GameRoomRpc;

const hostId = "host";
const guestId = "guest";
const mainMs = 1000;
const byoyomiMs = 500;

afterEach(() => vi.useRealTimers());

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

async function startGame(name: string) {
  // 実時間で Alarm が起きる前に、テストから明示的に起こす。
  const startedAt = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(startedAt);
  const room: RoomStub = exports.GameRoom.getByName(name);
  unwrap(
    await room.create({
      name: "ルーム",
      roomId: name,
      gameId: reversi.id,
      hostId,
      settings: { timeControl: { mainMs, byoyomiMs } },
    }),
  );
  unwrap(await room.join({ playerId: hostId }));
  unwrap(await room.join({ playerId: guestId }));
  // 終局後も状態と棋譜を確かめられるよう、着席者の接続を残す。
  const { ticket } = unwrap(await room.issueTicket({ playerId: hostId }));
  const { webSocket } = await room.fetch("https://example.com/", {
    headers: { Upgrade: "websocket", ...ticketProtocolHeaders(ticket) },
  });
  assert(webSocket);
  webSocket.accept();
  onTestFinished(() => webSocket.close(1000));
  const snapshot = await startReadyMatch(room, hostId);
  await runAlarmLikeProduction(room);
  return { room, snapshot, startedAt, deadline: startedAt + mainMs + byoyomiMs };
}

function turn(snapshot: RoomSnapshot) {
  const [seat] = snapshot.pendingSeats;
  assert(seat !== undefined);
  const occupant = snapshot.seats[seat];
  assert(occupant?.kind === "human");
  const { playerId } = occupant;
  return { seat, playerId };
}

function move(snapshot: RoomSnapshot) {
  const { playerId } = turn(snapshot);
  const [square] = (snapshot.game as ReversiView).legalMoves;
  assert(square !== undefined);
  return { playerId, action: { type: "place", ...square } };
}

function readAlarm(room: RoomStub) {
  return runInDurableObject(room, (_, state) => state.storage.getAlarm());
}

async function expectTimeout(room: RoomStub, seat: number, at: number) {
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(unwrap(await room.snapshot({ playerId: null })).status).toBe("waiting");
  const match = await env.DB.prepare(
    "SELECT events, started_at, outcome_detail FROM matches JOIN match_events ON match_id = id WHERE room_id = ?",
  )
    .bind(room.id.name)
    .first<{ events: string; started_at: number; outcome_detail: string }>();
  assert(match);
  expect(JSON.parse(match.outcome_detail)).toMatchObject({ reason: "last_player" });
  expect(JSON.parse(match.events).at(-1)).toEqual({
    type: "forfeited",
    at,
    seat,
    reason: "timeout",
  });
  expect(await readAlarm(room)).toBe(match.started_at + 45_000);
}

test("開始時に Alarm を合わせ、期限ちょうどに時間切れで終局する", async () => {
  const { room, snapshot, deadline } = await startGame("clock-timeout");
  expect(await readAlarm(room)).toBe(deadline);
  vi.setSystemTime(deadline);
  await expectTimeout(room, turn(snapshot).seat, deadline);
});

test("持ち時間を使い切っても手番ごとに秒読みで打て、秒読みを過ぎると時間切れになる", async () => {
  const { room, snapshot, startedAt, deadline } = await startGame("clock-byoyomi");
  const { seat } = turn(snapshot);
  let now = startedAt + mainMs + 400;
  vi.setSystemTime(now);
  let current = unwrap(await room.act(move(snapshot)));
  expect(turn(current).seat).not.toBe(seat);
  expect((current.game as ReversiView).clock.remainingMs[seat]).toBe(0);
  expect(await readAlarm(room)).toBe(deadline);
  vi.setSystemTime(deadline);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(await readAlarm(room)).toBe(now + mainMs + byoyomiMs);

  for (let i = 0; i < 2; i += 1) {
    now += 100;
    vi.setSystemTime(now);
    current = unwrap(await room.act(move(current)));
    expect(turn(current).seat).toBe(seat);
    expect(await readAlarm(room)).toBe(now + byoyomiMs);

    now += 400;
    vi.setSystemTime(now);
    current = unwrap(await room.act(move(current)));
    expect(turn(current).seat).not.toBe(seat);
    expect((current.game as ReversiView).clock.remainingMs[seat]).toBe(0);
  }

  now += 100;
  vi.setSystemTime(now);
  current = unwrap(await room.act(move(current)));
  expect(turn(current).seat).toBe(seat);
  expect(await readAlarm(room)).toBe(now + byoyomiMs);
  now += byoyomiMs + 1;
  vi.setSystemTime(now);
  await expectTimeout(room, seat, now);
});

test("期限前に Alarm が起きても棋譜を変えず、同じ期限に合わせ直す", async () => {
  const { room, deadline } = await startGame("clock-early-alarm");
  const before = unwrap(await room.record());
  vi.setSystemTime(deadline - 1);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(unwrap(await room.record())).toEqual(before);
  expect(await readAlarm(room)).toBe(deadline);
});

test("Alarm が起きる前でも期限を過ぎた手を断り、棋譜を変えない", async () => {
  const { room, snapshot, deadline } = await startGame("clock-late-move");
  const before = unwrap(await room.record());
  vi.setSystemTime(deadline + 1);
  expect(await room.act(move(snapshot))).toEqual({
    ok: false,
    error: { code: "rejected", reason: "time_expired" },
  });
  expect(unwrap(await room.record())).toEqual(before);
  await expectTimeout(room, turn(snapshot).seat, deadline + 1);
});

test("投了で終局すると保存のために Alarm を今に合わせる", async () => {
  const { room, snapshot, deadline } = await startGame("clock-resign");
  expect(await readAlarm(room)).toBe(deadline);
  const { playerId } = turn(snapshot);
  expect(unwrap(await room.resign({ playerId })).status).toBe("finished");
  expect(await readAlarm(room)).toBe(Date.now());
});

test("追い出したあとも Alarm が起き、復元した対局が時間切れで終局する", async () => {
  const { room, snapshot, deadline } = await startGame("clock-evict");
  expect(await readAlarm(room)).toBe(deadline);
  await evictDurableObject(room);
  vi.setSystemTime(deadline);
  await expectTimeout(room, turn(snapshot).seat, deadline);
});

test("保存した Alarm が失われてもルームの起動時に期限を合わせ直す", async () => {
  const { room, deadline } = await startGame("clock-restore-alarm");
  await runInDurableObject(room, (_, state) => state.storage.deleteAlarm());
  expect(await readAlarm(room)).toBeNull();

  await evictDurableObject(room);
  expect(unwrap(await room.snapshot({ playerId: null })).status).toBe("playing");
  expect(await readAlarm(room)).toBe(deadline);
});
