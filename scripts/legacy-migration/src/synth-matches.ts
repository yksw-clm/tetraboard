import { seededRandom } from "../../../packages/game-core/src/index.ts";
import {
  fourReversi,
  teamForColor,
  type FourReversiState,
} from "../../../packages/four-reversi/src/index.ts";
import { legalMoves, reversi } from "../../../packages/reversi/src/index.ts";
import type { ReversiState } from "../../../packages/reversi/src/index.ts";
import type { Row } from "./jsonl.ts";
import type { LegacyData } from "./legacy.ts";
import { synthShogi } from "./synth-shogi.ts";
import { synthGomoku } from "./synth-gomoku.ts";

const human = (key: string, accountId: string | null, name = "合成の名前") => ({
  id: "synthetic-" + key,
  kind: "human",
  accountId,
  name,
});

export function synthMatches(data: LegacyData, bots: string[], at: number, next: () => number) {
  const matches: Row[] = [];
  const match_event_chunks: Row[] = [];
  const match_participant_accounts: Row[] = [];
  const elo_rating_changes: Row[] = [];
  const skill_rating_changes: Row[] = [];
  const merge = data.guest_account_merges[0];
  const first = typeof data.user[0]?.id === "string" ? data.user[0].id : null;
  const second = typeof data.user[1]?.id === "string" ? data.user[1].id : null;
  const eloOpponent = bots[0] ?? second;
  const merged = typeof merge?.guest_id === "string" ? merge.guest_id : first;
  const target = typeof merge?.account_id === "string" ? merge.account_id : first;
  const cpu = { id: "synthetic-cpu", kind: "cpu", name: "CPU", level: 2 };
  const guest = human("record-guest", null, "");
  const cases = [
    [human("first", first), human("second", second)],
    [human("first", first), cpu],
    [human("first", first), cpu],
    [human("first", first), human("bot", eloOpponent)],
    [human("merged", merged), human("first", first)],
    [human("first", first), guest],
    [human("first", first), human("linked", null)],
    [human("first", first), { ...human("retired", null), retired: true }],
    [human("first", first), { ...guest, name: "長".repeat(31) }],
    [human("first", first), human("second", second)],
    [human("first", first), human("second", second)],
    [human("merged", merged), human("target", target)],
  ];
  const append = (
    record: {
      id: string;
      settings: { game: string; mode?: string };
      startedAtMs: number;
      endedAtMs: number;
    },
    events: Row[],
    skipChunk = false,
  ) => {
    const { id, settings, startedAtMs, endedAtMs } = record;
    matches.push({
      id,
      game: settings.game,
      mode: settings.mode ?? null,
      started_at_ms: startedAtMs,
      ended_at_ms: endedAtMs,
      record_json: JSON.stringify(record),
    });
    for (let start_index = 0; start_index < events.length; start_index += 7) {
      if (skipChunk && start_index === 7) continue;
      const part = events.slice(start_index, start_index + 7);
      match_event_chunks.push({
        match_id: id,
        chunk_index: start_index / 7,
        start_index,
        event_count: part.length,
        events_json: JSON.stringify(part),
      });
    }
  };
  for (const [index, seats] of cases.entries()) {
    const id = "synthetic-match-" + String(index).padStart(2, "0");
    const startedAtMs = at - 60_000 + index;
    const endedAtMs = startedAtMs + 30_000;
    const ctx = { now: startedAtMs, random: () => next() / 2 ** 32 };
    const settings = [1, 3].includes(index)
      ? { timeControl: { mainMs: 300_000, byoyomiMs: 0 } }
      : reversi.defaultSettings;
    let state = reversi.initialState(settings, 2);
    const [start] = reversi.setup(state, ctx);
    if (start?.type !== "started") throw new Error("作り物の対局を開始できない");
    state = reversi.apply(state, start);
    const color = (seat: number | null) =>
      seat === null ? null : seat === start.black ? "black" : "white";
    const snapshot = (value: ReversiState) => ({
      board: Array.from({ length: 8 }, (_, y) => value.board.slice(y * 8, (y + 1) * 8).map(color)),
      turn: color(value.turn),
      moveNumber: value.moveCount,
      lastMove: value.lastMove,
    });
    const initial = {
      ...snapshot(state),
      status: "playing",
      result: null,
      eliminatedColors: [],
      consecutivePasses: [],
    };
    const events: Row[] = [];
    while (state.turn !== null) {
      const seat = state.turn;
      if (index === 8 && state.moveCount === 4) {
        state = reversi.forfeit(state, seat, "resigned", ctx).reduce(reversi.apply, state);
        events.push({
          type: "eliminate",
          color: color(seat),
          reason: "resigned",
          passedColors: [],
        });
        continue;
      }
      const moves = legalMoves(state.board, seat);
      const position = moves[Math.floor(ctx.random() * moves.length)]!;
      const decision = reversi.decide(state, seat, { type: "place", ...position }, ctx);
      if (!decision.ok) throw new Error("作り物の着手が規則に合わない");
      events.push({
        type: "place",
        color: color(seat),
        position,
        passedColors: decision.events.flatMap((event) =>
          event.type === "passed" ? [color(event.seat)] : [],
        ),
      });
      state = decision.events.reduce(reversi.apply, state);
    }
    const { placements, detail } = reversi.outcome(state)!;
    const winner = placements.find(({ rank }) => rank === 2);
    const game = {
      ...snapshot(state),
      status: "finished",
      result: {
        reason: detail.reason,
        winner: winner ? color(1 - winner.seat) : null,
        stoneCounts: { black: detail.stones[start.black], white: detail.stones[1 - start.black] },
      },
      eliminatedColors: state.end?.reason === "last_player" ? [color(state.end.loser)] : [],
      consecutivePasses: events.at(-1)?.passedColors ?? [],
    };
    if (index === 10) game.result.winner = game.result.winner === "black" ? "white" : "black";
    const participants = seats.map((p, seat) => ({ ...p, seat, color: color(seat) }));
    const record = {
      id,
      roomId: "synthetic-room",
      instanceId: "synthetic-instance",
      startedAtMs,
      endedAtMs,
      settings: {
        game: "reversi",
        timeControl: {
          mainTimeMs: settings.timeControl.mainMs,
          byoyomiMs: settings.timeControl.byoyomiMs,
        },
      },
      participants,
      game,
      eliminations: events
        .filter(({ type }) => type === "eliminate")
        .map((event) => ({ color: event.color, reason: event.reason })),
      replay: { id, format: "events", version: 1, initial, eventCount: events.length },
      ...(index === 1 && {
        aiFallback: true,
        rating: {
          kind: "cpu",
          profileId: "synthetic-profile",
          referenceRating: 1200,
          usedFallback: true,
        },
      }),
      ...(index === 3 && first !== null && eloOpponent !== null && { rating: { kind: "human" } }),
    };
    append(record, events, index === 9);
    if (index === 3 && first !== null && eloOpponent !== null) {
      for (const account_id of [first, eloOpponent])
        elo_rating_changes.push({
          game: "reversi",
          match_id: id,
          account_id,
          rating_before: 1500,
          rating_after: 1500,
          rated_games: 1,
        });
    }
    if (index === 6 && second !== null)
      match_participant_accounts.push({
        match_id: id,
        player_id: "synthetic-linked",
        account_id: second,
        state: "applied",
      });
  }
  const fourCases = [
    { key: "singles", mode: "singles", leaveAt: null },
    { key: "rated", mode: "singles", leaveAt: null },
    { key: "team-eliminated", mode: "doubles", leaveAt: 4 },
    { key: "old-passes", mode: "singles", leaveAt: 55 },
  ] as const;
  for (const [index, { key, mode, leaveAt }] of fourCases.entries()) {
    const id = "synthetic-four-reversi-" + key;
    const atStart = at - 59_000 + index;
    // 同じ着手列から、自動パスを含む通常の局と、脱落で旧版と分かれる局を作る。
    const random = mode === "singles" ? seededRandom(72) : () => next() / 2 ** 32;
    const ctx = { now: atStart, random };
    const rated = key === "rated" || (key === "singles" && first !== null && second !== null);
    const settings = {
      ...fourReversi.defaultSettings,
      mode,
      ...(rated && { timeControl: { mainMs: 180_000, byoyomiMs: 0 } }),
    };
    let state = fourReversi.initialState(settings, 4);
    const [start] = fourReversi.setup(state, ctx);
    if (start?.type !== "started") throw new Error("作り物の四人リバーシを開始できない");
    state = fourReversi.apply(state, start);
    const color = (seat: number) => start.colors[seat]!;
    const snapshot = (value: FourReversiState) => ({
      mode,
      board: Array.from({ length: 8 }, (_, y) =>
        value.board.slice(8 * y, 8 * (y + 1)).map((seat) => (seat === null ? null : color(seat))),
      ),
      turn: value.turn === null ? null : color(value.turn),
      moveNumber: value.moveCount,
      lastMove: value.lastMove,
      eliminatedColors: value.eliminated.map(({ seat }) => color(seat)),
      consecutivePasses: value.passed.map(color),
    });
    const initial = { ...snapshot(state), status: "playing", result: null };
    const events: Row[] = [];
    let oldFinalPasses: string[] | undefined;
    while (state.turn !== null) {
      const seat = state.turn;
      if (state.moveCount === leaveAt) {
        const generated = fourReversi.forfeit(state, seat, "left", ctx);
        let passedColors = generated.flatMap((event) =>
          event.type === "passed" ? [color(event.seat)] : [],
        );
        if (key === "old-passes") {
          // ADR 0021: 旧版は直前の自動パスを残すので、残り 3 色を一巡する前に終局する。
          const previous = state.passed.map(color);
          if (previous.length === 0 || passedColors.length !== 3)
            throw new Error("作り物の四人リバーシで脱落後の自動パスが変わらない");
          passedColors = passedColors.slice(0, 3 - previous.length);
          oldFinalPasses = [...previous, ...passedColors];
        }
        events.push({ type: "eliminate", color: color(seat), reason: "left", passedColors });
        state = generated.reduce(fourReversi.apply, state);
        continue;
      }
      const moves = fourReversi.view(state, { kind: "spectator" }).legalMoves;
      const position = moves[Math.floor(random() * moves.length)]!;
      const decision = fourReversi.decide(state, seat, { type: "place", ...position }, ctx);
      if (!decision.ok) throw new Error("作り物の四人リバーシの着手が規則に合わない");
      const passedColors = decision.events.flatMap((event) =>
        event.type === "passed" ? [color(event.seat)] : [],
      );
      events.push({ type: "place", color: color(seat), position, passedColors });
      state = decision.events.reduce(fourReversi.apply, state);
    }
    const { placements, detail } = fourReversi.outcome(state)!;
    const { reason, stones } = detail;
    const teamNames = ["black-red", "white-blue"] as const;
    const teamTotal = (team: number) =>
      stones.reduce<number>(
        (sum, count, seat) => sum + (teamForColor[color(seat)] === team ? (count ?? 0) : 0),
        0,
      );
    const winningTeam = placements.some(({ rank }) => rank === 2)
      ? placements.find(({ rank }) => rank === 1)?.team
      : undefined;
    const winner = winningTeam === undefined ? null : teamNames[winningTeam];
    const result =
      mode === "singles"
        ? {
            mode,
            reason,
            standings: placements
              .toSorted((a, b) => a.rank - b.rank)
              .map(({ seat, rank }) => ({
                color: color(seat),
                rank,
                ...(stones[seat] !== null && { stoneCount: stones[seat] }),
              })),
          }
        : {
            mode,
            reason,
            winner,
            stoneCounts: stones.flatMap((count, seat) =>
              count === null ? [] : [{ color: color(seat), count }],
            ),
            teamTotals:
              reason === "team_eliminated"
                ? null
                : { "black-red": teamTotal(0), "white-blue": teamTotal(1) },
          };
    const cpuProfile = { id: "synthetic-profile", hash: "synthetic-hash" };
    const ratedCpu = rated ? { ...cpu, cpuProfile } : cpu;
    const reference = {
      mu: 25,
      sigma: 25 / 3,
      profileId: cpuProfile.id,
      profileHash: cpuProfile.hash,
    };
    const record = {
      id,
      roomId: "synthetic-room",
      instanceId: "synthetic-instance",
      startedAtMs: atStart,
      endedAtMs: atStart + 30_000,
      settings: {
        game: "four-reversi",
        mode,
        timeControl: {
          mainTimeMs: settings.timeControl.mainMs,
          byoyomiMs: settings.timeControl.byoyomiMs,
        },
      },
      participants: [
        human("first", first),
        human("second", second),
        ratedCpu,
        { ...ratedCpu, id: "synthetic-cpu-2" },
      ].map((p, seat) => ({ ...p, seat, color: color(seat) })),
      game: {
        ...snapshot(state),
        ...(oldFinalPasses && { consecutivePasses: oldFinalPasses }),
        status: "finished",
        result,
      },
      eliminations: detail.eliminations.map(({ seat, reason: why }) => ({
        color: color(seat),
        reason: why,
      })),
      replay: { id, format: "events", version: 1, initial, eventCount: events.length },
      ...(rated && {
        fourReversiRating: {
          method: "openskill-5.0.1-plackett-luce",
          calibrationVersion: "synthetic",
          cpu: { [color(2)]: reference, [color(3)]: reference },
          ...(key === "rated" && { usedFallback: true }),
        },
      }),
    };
    append(record, events);
    if (key === "singles" && first !== null && second !== null) {
      for (const account_id of [first, second])
        skill_rating_changes.push({
          game: "four-reversi",
          match_id: id,
          account_id,
          mu_before: 25,
          sigma_before: 25 / 3,
          mu_after: 25,
          sigma_after: 25 / 3,
          rated_games: 1,
        });
    }
  }
  const startedAtMs = at - 58_000;
  for (const { key, assigned, initial, actions, settings, game, omittedLastMoves } of synthGomoku(
    startedAtMs,
  )) {
    const id = "synthetic-" + settings.game + "-" + key;
    const participants = [
      human("first", first),
      human("second", second),
      cpu,
      { ...cpu, id: "synthetic-cpu-2" },
    ]
      .slice(0, assigned.length)
      .map((p, seat) => ({ ...p, seat, color: assigned[seat] }));
    const record = {
      id,
      roomId: "synthetic-room",
      instanceId: "synthetic-instance",
      startedAtMs,
      endedAtMs: startedAtMs + 30_000,
      settings,
      participants,
      game,
      eliminations: actions
        .filter(({ type }) => type === "eliminate")
        .map(({ color, reason }) => ({ color, reason })),
      replay: {
        id,
        format: "events",
        version: 1,
        initial,
        eventCount: actions.length,
        omittedLastMoves,
      },
    };
    append(record, actions);
  }
  for (const { key, assigned, actions, rules, settings, game } of synthShogi(
    startedAtMs + 100,
    () => next() / 2 ** 32,
  )) {
    const id = "synthetic-" + settings.game + "-" + key;
    const participants = [
      human("shogi-first", second),
      key === "mate" ? cpu : human("shogi-second", first),
      cpu,
      { ...cpu, id: "synthetic-cpu-2" },
    ]
      .slice(0, assigned.length)
      .map((p, seat) => ({ ...p, seat, side: assigned[seat]! }));
    const ratingAccounts = first !== null && second !== null ? [first, second] : [];
    const rated = ratingAccounts.length > 0;
    const sidePlayers = Object.fromEntries(
      participants.map(({ side, id: playerId }) => [side, playerId]),
    );
    const record = {
      id,
      roomId: "synthetic-room",
      startedAtMs: startedAtMs + 100,
      endedAtMs: startedAtMs + 30_100,
      settings,
      participants,
      game: { ...game, players: sidePlayers },
      replay: {
        rulesVersion: 1,
        initial: { ...rules, players: sidePlayers },
        eventCount: actions.length,
      },
      ...(key === "mate" && {
        rating: {
          kind: "cpu",
          profileId: "synthetic-profile",
          referenceRating: 1200,
          usedFallback: true,
        },
      }),
      ...(key === "resigned" && rated && { rating: { kind: "human" } }),
      ...(key === "no-humans" &&
        rated && {
          fourShogiRating: {
            method: "openskill-5.0.1-plackett-luce",
            calibrationVersion: "synthetic",
            cpu: Object.fromEntries(
              assigned.slice(2).map((side) => [
                side,
                {
                  mu: 25,
                  sigma: 25 / 3,
                  profileId: "synthetic-four-shogi-profile",
                },
              ]),
            ),
          },
        }),
    };
    append(record, actions);
    for (const account_id of ratingAccounts) {
      if (key === "resigned")
        elo_rating_changes.push({
          game: settings.game,
          match_id: id,
          account_id,
          rating_before: 1500,
          rating_after: 1500,
          rated_games: 1,
        });
      if (key === "no-humans")
        skill_rating_changes.push({
          game: settings.game,
          match_id: id,
          account_id,
          mu_before: 25,
          sigma_before: 25 / 3,
          mu_after: 25,
          sigma_after: 25 / 3,
          rated_games: 1,
        });
    }
  }
  return {
    matches,
    match_event_chunks,
    match_participant_accounts,
    elo_rating_changes,
    skill_rating_changes,
  };
}
