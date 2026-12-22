import { legalMoves, reversi } from "../../../packages/reversi/src/index.ts";
import type { ReversiState } from "../../../packages/reversi/src/index.ts";
import type { Row } from "./jsonl.ts";
import type { LegacyData } from "./legacy.ts";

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
  const merge = data.guest_account_merges[0];
  const first = typeof data.user[0]?.id === "string" ? data.user[0].id : null;
  const second = typeof data.user[1]?.id === "string" ? data.user[1].id : null;
  const merged = typeof merge?.guest_id === "string" ? merge.guest_id : first;
  const target = typeof merge?.account_id === "string" ? merge.account_id : first;
  const cpu = { id: "synthetic-cpu", kind: "cpu", name: "CPU", level: 2 };
  const guest = human("record-guest", null, "");
  const cases = [
    [human("first", first), human("second", second)],
    [human("first", first), cpu],
    [human("first", first), cpu],
    [human("first", first), human("bot", bots[0] ?? null)],
    [human("merged", merged), human("first", first)],
    [human("first", first), guest],
    [human("first", first), human("linked", null)],
    [human("first", first), { ...human("retired", null), retired: true }],
    [human("first", first), { ...guest, name: "長".repeat(31) }],
    [human("first", first), human("second", second)],
    [human("first", first), human("second", second)],
    [human("merged", merged), human("target", target)],
  ];
  for (const [index, seats] of cases.entries()) {
    const id = "synthetic-match-" + String(index).padStart(2, "0");
    const startedAtMs = at - 60_000 + index;
    const endedAtMs = startedAtMs + 30_000;
    const ctx = { now: startedAtMs, random: () => next() / 2 ** 32 };
    const settings = reversi.defaultSettings;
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
      ...([1, 3].includes(index) && {
        rating: { kind: "cpu", profileId: "synthetic-profile", referenceRating: 1200 },
      }),
      ...(index === 1 && { aiFallback: true }),
    };
    matches.push({
      id,
      game: "reversi",
      mode: null,
      started_at_ms: startedAtMs,
      ended_at_ms: endedAtMs,
      record_json: JSON.stringify(record),
    });
    for (let start_index = 0; start_index < events.length; start_index += 7) {
      if (index === 9 && start_index === 7) continue;
      const part = events.slice(start_index, start_index + 7);
      match_event_chunks.push({
        match_id: id,
        chunk_index: start_index / 7,
        start_index,
        event_count: part.length,
        events_json: JSON.stringify(part),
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
  return { matches, match_event_chunks, match_participant_accounts };
}
