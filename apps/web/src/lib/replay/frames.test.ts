import { reversi, type ReversiEvent } from "@tetraboard/reversi";
import { assert, expect, test } from "vitest";
import { isAutomaticEvent } from "../games/reversi/presentation";
import { replayPositions } from "./frames";
import type { ReplayRecord } from "./record";

function recordWithPass(): ReplayRecord {
  const settings = reversi.defaultSettings;
  const initial = reversi.initialState(settings, 2);
  const ctx = { now: 0, random: () => 0 };
  const events: ReversiEvent[] = [...reversi.setup(initial, ctx)];
  let state = events.reduce(reversi.apply, initial);
  // 白の (6, 0) の直後に、置ける場所がない黒のパスが入る。
  const moves = [
    [3, 2],
    [2, 2],
    [1, 2],
    [1, 1],
    [1, 0],
    [0, 0],
    [2, 3],
    [2, 0],
    [2, 1],
    [3, 1],
    [3, 0],
    [4, 0],
    [0, 1],
    [0, 2],
    [5, 4],
    [4, 1],
    [5, 0],
    [6, 0],
  ] as const;
  for (const [index, [x, y]] of moves.entries()) {
    const [seat] = reversi.pendingSeats(state);
    assert(seat !== undefined);
    const decision = reversi.decide(
      state,
      seat,
      { type: "place", x, y },
      { ...ctx, now: index + 1 },
    );
    assert(decision.ok);
    events.push(...decision.events);
    state = decision.events.reduce(reversi.apply, state);
  }
  expect(events.at(-1)?.type).toBe("passed");
  events.push(...reversi.forfeit(state, 1, "resigned", { ...ctx, now: 20 }));
  return {
    publicId: "0123456789",
    gameId: reversi.id,
    rulesVersion: reversi.rulesVersion,
    settings,
    seatCount: 2,
    startedAt: 0,
    endedAt: 20,
    viewerSeat: 1,
    events,
    players: [
      { kind: "cpu", level: 1 },
      { kind: "human", playerId: "member" },
    ],
  };
}

test("着手と自動パスを同じ手にまとめ、その手の最後の時刻を使う", () => {
  const record = recordWithPass();
  const events = record.events.map((event, index) =>
    index === 19 ? { ...(event as ReversiEvent), at: 19 } : event,
  );
  const positions = replayPositions(reversi, isAutomaticEvent, { ...record, events });
  assert(positions);
  expect(positions).toHaveLength(20);
  expect(positions[0]).toMatchObject({
    serverTime: 0,
    snapshot: { version: "0", pendingSeats: [0] },
  });
  expect(positions[18]).toMatchObject({
    serverTime: 19,
    snapshot: { version: "18", pendingSeats: [1], yourSeat: 1, status: "playing" },
  });
  expect(positions[19]).toMatchObject({
    serverTime: 20,
    snapshot: { version: "19", status: "finished" },
  });
});

test("規則の版が違う棋譜や規則が受理しない棋譜は再生できない", () => {
  const record = recordWithPass();
  expect(replayPositions(reversi, isAutomaticEvent, { ...record, rulesVersion: 0 })).toBeNull();
  const events = [...record.events, { type: "placed", at: 21, seat: 1, x: 0, y: 0 }];
  expect(replayPositions(reversi, isAutomaticEvent, { ...record, events })).toBeNull();
});
