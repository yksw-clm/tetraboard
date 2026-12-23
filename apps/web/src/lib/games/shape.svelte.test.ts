import { fourGomoku } from "@tetraboard/four-gomoku";
import { fourReversi } from "@tetraboard/four-reversi";
// 読み込み中の形（GameEntry.shape）と、局面が届いたあとの GameView が食い違うと、
// 読み込みの前後で盤と札が動く（ADR 0015 の決定 5、ADR 0026 の決定 6）。
// 表のすべてのゲームについて、待合せ・対局中・終局の局面で形がそろうことを確かめる。
import { fourShogi } from "@tetraboard/four-shogi";
import { gomoku } from "@tetraboard/gomoku";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { reversi } from "@tetraboard/reversi";
import { shogi } from "@tetraboard/shogi";
import { createRawSnippet } from "svelte";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import type { GameView } from "#lib/room/game-view.ts";
import { gameEntry, gameIds } from "./index";
import { snapshotOf, start, waiting } from "./shogi/test-fixtures";

function fourShogiSamples(): RoomSnapshot[] {
  const ctx = { now: 1_000_000, random: () => 0.5 };
  let state = fourShogi.initialState(fourShogi.defaultSettings, 4);
  for (const event of fourShogi.setup(state, ctx)) state = fourShogi.apply(state, event);
  const base = {
    name: "ルーム",
    gameId: "four-shogi",
    settings: fourShogi.defaultSettings,
    hostId: "host",
    rated: null,
    tournament: null,
    seatCount: 4,
    seats: [0, 1, 2, 3].map(() => ({ kind: "cpu" as const, level: 1 })),
    leftSeats: [],
    readySeats: [],
    startsAt: null,
    lastMatch: null,
    disconnectedSeats: [],
    yourSeat: null,
    version: "v",
    outcome: null,
  };
  let finished = state;
  for (const seat of [1, 2, 3])
    for (const event of fourShogi.forfeit(finished, seat, "timeout", ctx))
      finished = fourShogi.apply(finished, event);
  return [
    { ...base, status: "waiting", pendingSeats: [], game: null },
    {
      ...base,
      status: "playing",
      pendingSeats: [...fourShogi.pendingSeats(state)],
      game: fourShogi.view(state, { kind: "spectator" }),
    },
    {
      ...base,
      status: "finished",
      pendingSeats: [],
      game: fourShogi.view(finished, { kind: "spectator" }),
      outcome: fourShogi.outcome(finished),
    },
  ];
}

function fourReversiSamples(): RoomSnapshot[] {
  const ctx = { now: 1_000_000, random: () => 0.5 };
  return (["singles", "doubles"] as const).flatMap((mode) => {
    const settings = { ...fourReversi.defaultSettings, mode };
    const base = { ...fourShogiSamples()[0]!, gameId: fourReversi.id, settings };
    let state = fourReversi.initialState(settings, 4);
    for (const event of fourReversi.setup(state, ctx)) state = fourReversi.apply(state, event);
    let finished = state;
    for (const seat of mode === "singles" ? [1, 2, 3] : [1]) {
      for (const event of fourReversi.forfeit(finished, seat, "timeout", ctx)) {
        finished = fourReversi.apply(finished, event);
      }
    }
    return [
      base,
      {
        ...base,
        status: "playing",
        pendingSeats: [...fourReversi.pendingSeats(state)],
        game: fourReversi.view(state, { kind: "spectator" }),
      },
      {
        ...base,
        status: "finished",
        pendingSeats: [],
        game: fourReversi.view(finished, { kind: "spectator" }),
        outcome: fourReversi.outcome(finished),
      },
    ];
  });
}

function fourGomokuSamples(): RoomSnapshot[] {
  const ctx = { now: 1_000_000, random: () => 0.5 };
  return (["singles", "doubles"] as const).flatMap((mode) => {
    const settings = { ...fourGomoku.defaultSettings, mode };
    const base = {
      ...fourShogiSamples()[0]!,
      gameId: fourGomoku.id,
      settings,
      seats: [0, 1, 2, 3].map((seat) => ({ kind: "human" as const, playerId: `player${seat}` })),
    };
    let state = fourGomoku.initialState(settings, 4);
    for (const event of fourGomoku.setup(state, ctx)) state = fourGomoku.apply(state, event);
    let finished = state;
    for (const seat of mode === "singles" ? [1, 2, 3] : [1]) {
      for (const event of fourGomoku.forfeit(finished, seat, "timeout", ctx)) {
        finished = fourGomoku.apply(finished, event);
      }
    }
    return [
      base,
      {
        ...base,
        status: "playing",
        pendingSeats: [...fourGomoku.pendingSeats(state)],
        game: fourGomoku.view(state, { kind: "spectator" }),
      },
      {
        ...base,
        status: "finished",
        pendingSeats: [],
        game: fourGomoku.view(finished, { kind: "spectator" }),
        outcome: fourGomoku.outcome(finished),
      },
    ];
  });
}

function reversiSamples(): RoomSnapshot[] {
  const ctx = { now: 1_000_000, random: () => 0.5 };
  const settings = reversi.defaultSettings;
  const base = {
    ...fourShogiSamples()[0]!,
    gameId: reversi.id,
    seatCount: 2,
    seats: [0, 1].map((seat) => ({ kind: "human" as const, playerId: `player${seat}` })),
    settings,
  };
  let state = reversi.initialState(settings, 2);
  for (const event of reversi.setup(state, ctx)) state = reversi.apply(state, event);
  let finished = state;
  for (const event of reversi.forfeit(state, 1, "timeout", ctx)) {
    finished = reversi.apply(finished, event);
  }
  return [
    base,
    {
      ...base,
      status: "playing",
      pendingSeats: [...reversi.pendingSeats(state)],
      game: reversi.view(state, { kind: "spectator" }),
    },
    {
      ...base,
      status: "finished",
      pendingSeats: [],
      game: reversi.view(finished, { kind: "spectator" }),
      outcome: reversi.outcome(finished),
    },
  ];
}

function gomokuSamples(): RoomSnapshot[] {
  const ctx = { now: 1_000_000, random: () => 0.5 };
  const settings = gomoku.defaultSettings;
  const base = {
    ...fourShogiSamples()[0]!,
    gameId: gomoku.id,
    seatCount: 2,
    seats: [0, 1].map((seat) => ({ kind: "human" as const, playerId: `player${seat}` })),
    settings,
  };
  let state = gomoku.initialState(settings, 2);
  for (const event of gomoku.setup(state, ctx)) state = gomoku.apply(state, event);
  let finished = state;
  for (const event of gomoku.forfeit(state, 1, "timeout", ctx)) {
    finished = gomoku.apply(finished, event);
  }
  return [
    base,
    {
      ...base,
      status: "playing",
      pendingSeats: [...gomoku.pendingSeats(state)],
      game: gomoku.view(state, { kind: "spectator" }),
    },
    {
      ...base,
      status: "finished",
      pendingSeats: [],
      game: gomoku.view(finished, { kind: "spectator" }),
      outcome: gomoku.outcome(finished),
    },
  ];
}

// 表にゲームを足したら、ここにも局面を足す。
const samples: Record<string, () => RoomSnapshot[]> = {
  "four-shogi": fourShogiSamples,
  "four-reversi": fourReversiSamples,
  "four-gomoku": fourGomokuSamples,
  reversi: reversiSamples,
  gomoku: gomokuSamples,
  shogi: () => {
    const state = start();
    const finished = shogi.apply(state, {
      type: "forfeited",
      at: Date.now(),
      seat: 1,
      reason: "timeout",
    });
    return [waiting, snapshotOf(state), snapshotOf(finished)];
  },
};

test("表のすべてのゲームに確かめる局面がある", () => {
  expect(gameIds().filter((id) => !samples[id])).toEqual([]);
});

test.each(gameIds())("%s の局面が届いたあとの形は、読み込み中の形と同じ", async (gameId) => {
  const entry = gameEntry(gameId)!;
  const Game = entry.component;
  for (const snapshot of samples[gameId]!()) {
    expect(snapshot.seatCount).toBe(entry.shape.seatCount);
    let view: GameView | undefined;
    const children = createRawSnippet((get: () => GameView) => ({
      render: () => {
        view = get();
        return "<span></span>";
      },
    }));
    const screen = await render(Game, {
      snapshot,
      ready: true,
      serverTime: 1_000_000,
      selectionEpoch: 0,
      act: () => {},
      children,
    });
    expect({
      status: snapshot.status,
      seatCount: view?.seatCount,
      panel: view?.board.panel !== undefined,
      layoutClass: view?.board.layoutClass,
      title: view?.header.title,
    }).toEqual({
      status: snapshot.status,
      seatCount: entry.shape.seatCount,
      panel: entry.shape.panel,
      layoutClass: entry.shape.layoutClass,
      title: entry.shape.title,
    });
    await screen.unmount();
  }
});
