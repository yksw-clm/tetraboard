import { gameVersion } from "@tetraboard/realtime-api";
import { expect, test } from "vitest";
import { lobbyGame, lobbyGames } from "#lib/lobby/catalog.ts";
import { loadPracticeRules } from "./cpu-rules";
import {
  actAtSeat,
  nextDeadline,
  passDeadline,
  playCpuAction,
  resignMatch,
  seatView,
  snapshotOf,
  startMatch,
} from "./match";
import type { PracticeOptions } from "./options";
import { decodeMatch, encodeMatch } from "./storage";

const lobby = lobbyGame("reversi")!;
const game = (await loadPracticeRules(lobby.id))!;
const context = { now: 1000, random: () => 0.9 };
const options = { level: 1, side: "first", mode: "singles" } satisfies PracticeOptions;
const start = (side: PracticeOptions["side"] = "first") =>
  startMatch(game, lobby, { ...options, side }, context);

const action = { type: "place", x: 3, y: 2 };

test.each(lobbyGames)("$name の規則からすべてのモードで練習を始められる", async (entry) => {
  const rules = (await loadPracticeRules(entry.id))!;
  // シートはカタログの段を出すので、ゲームの CPU の段と同じでなければならない（ADR 0061 の決定 6）。
  expect(rules.cpu?.levels).toEqual(entry.practice.levels);
  for (const mode of entry.modes) {
    const match = startMatch(rules, entry, { ...options, side: "random", mode }, context);
    const snapshot = snapshotOf(match);
    expect(snapshot.status).toBe("playing");
    expect(snapshot.seats.filter((seat) => seat?.kind === "cpu")).toHaveLength(entry.seats - 1);
  }
});

test("開始の抽選で決まった先手に座り、残りを CPU にする", () => {
  const match = start();
  const snapshot = snapshotOf(match);
  expect(snapshot).toMatchObject({
    name: "CPU と練習",
    status: "playing",
    settings: { timeControl: { mainMs: 600_000, byoyomiMs: 30_000 } },
    pendingSeats: [1],
    yourSeat: 1,
    seats: [{ kind: "cpu", level: 1 }, { kind: "human" }],
    leftSeats: [],
    readySeats: [],
    startsAt: null,
    lastMatch: null,
    disconnectedSeats: [],
  });
  expect(snapshot.version).toBe(gameVersion(seatView(match, 1)));
  expect(start("second").yourSeat).toBe(0);
  expect(start("random").yourSeat).toBe(1);
});

test("本人の手を当てはめ、版の違う手を断る", () => {
  const match = start();
  const { version } = snapshotOf(match);
  expect(actAtSeat(match, match.yourSeat, action, "古い版", context)).toEqual({
    ok: false,
    error: { code: "stale" },
  });
  const result = actAtSeat(match, match.yourSeat, action, version, context);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(snapshotOf(result.value).pendingSeats).toEqual([0]);
  expect(snapshotOf(result.value).version).not.toBe(version);
});

test("本人の投了で終局し、結果を出す", () => {
  const result = resignMatch(start(), context);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(snapshotOf(result.value)).toMatchObject({
    status: "finished",
    pendingSeats: [],
    outcome: {
      placements: [
        { seat: 0, rank: 1 },
        { seat: 1, rank: 2 },
      ],
    },
    game: { end: { forfeit: "resigned" } },
  });
});

test("CPU の着手より期限を先に処理する", () => {
  const match = start("second");
  const deadline = nextDeadline(match)!;
  const ctx = { ...context, now: deadline };
  expect(passDeadline(match, { ...ctx, now: deadline - 1 })).toBe(match);
  const expired = passDeadline(match, ctx);
  expect(snapshotOf(expired)).toMatchObject({
    status: "finished",
    game: { end: { forfeit: "timeout" } },
  });
  const version = gameVersion(seatView(match, 1));
  const played = playCpuAction(match, 1, action, version, { ...ctx, now: deadline - 1 });
  expect(played.ok && snapshotOf(played.value).pendingSeats).toEqual([0]);
  expect(playCpuAction(match, 1, action, version, ctx)).toEqual({ ok: true, value: expired });
});

test("保存を最初から当てはめ直し、壊れた保存や異なる版を捨てる", () => {
  const match = start();
  const result = actAtSeat(match, match.yourSeat, action, snapshotOf(match).version, context);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  const cpuTurns = [
    { seat: 0, version: gameVersion(seatView(result.value, 0)), since: context.now, failed: true },
  ];
  const json = encodeMatch(result.value, cpuTurns);
  const restored = decodeMatch(json, game, lobby);
  expect(restored && snapshotOf(restored.match)).toEqual(snapshotOf(result.value));
  expect(restored?.cpuTurns).toEqual(cpuTurns);
  const record = JSON.parse(json);
  for (const changed of [
    { version: 0 },
    { rulesVersion: -1 },
    { gameId: "shogi" },
    { events: [{ type: "unknown" }] },
  ]) {
    expect(decodeMatch(JSON.stringify({ ...record, ...changed }), game, lobby)).toBeNull();
  }
});
