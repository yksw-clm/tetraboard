import {
  colors,
  fourGomoku,
  type FourGomokuEvent,
  type FourGomokuState,
} from "../../../packages/four-gomoku/src/index.ts";
import {
  gomoku,
  SIZE,
  type GomokuEvent,
  type GomokuState,
} from "../../../packages/gomoku/src/index.ts";
import type { Row } from "./jsonl.ts";

export function gomokuSnapshot(value: GomokuState | FourGomokuState, assigned: readonly string[]) {
  return {
    board: Array.from({ length: SIZE }, (_, y) =>
      value.board
        .slice(y * SIZE, (y + 1) * SIZE)
        .map((seat) => (seat === null ? null : assigned[seat])),
    ),
    rulesVersion: 1,
    turn: value.turn === null ? null : assigned[value.turn],
    moveNumber: value.moveCount,
    lastMove: value.lastMove,
  };
}

export function gomokuActions(
  events: readonly (GomokuEvent | FourGomokuEvent)[],
  assigned: readonly string[],
): Row[] {
  return events.flatMap<Row>((event) => {
    if (event.type === "placed")
      return [{ type: "place", color: assigned[event.seat], position: { x: event.x, y: event.y } }];
    if (event.type === "forfeited")
      return [{ type: "eliminate", color: assigned[event.seat], reason: event.reason }];
    return [];
  });
}

// 左上を 0 とする盤の添字。最後に残る中央の空点は、黒が打つと長連になる。
const blockedMoves = [
  "64 126 85 177 25 213 115 204 219 24 102 123 42 195 52 14",
  "77 139 179 118 43 58 8 191 21 107 86 46 155 57 72 152",
  "98 180 82 33 132 20 108 156 13 101 218 50 39 160 198 106",
  "193 7 30 28 12 122 32 161 151 186 116 17 0 157 91 84",
  "168 37 26 80 95 148 18 23 111 105 150 192 142 140 149 54",
  "202 174 162 100 69 16 89 45 78 88 184 133 159 216 73 87",
  "176 199 51 2 38 173 120 49 94 166 125 194 119 169 201 127",
  "113 97 124 197 158 147 22 76 47 59 205 70 31 214 71 220",
  "154 130 223 6 181 117 99 62 114 212 137 83 35 19 4 36",
  "103 3 185 143 189 81 129 178 1 183 167 104 11 200 170 165",
  "66 203 128 144 145 79 121 96 68 131 60 190 65 211 188 55",
  "224 75 110 207 138 209 222 135 163 92 141 187 215 41 9 153",
  "48 136 90 93 206 10 5 53 15 74 56 182 44 221 109 217",
  "29 196 210 40 171 27 146 208 63 61 34 164 172 67 175 134",
]
  .join(" ")
  .split(" ")
  .map(Number);

export function* synthGomoku(at: number) {
  const ctx = { now: at, random: () => 0 };
  const assigned = ["black", "white"];
  const gomokuSettings = gomoku.defaultSettings;
  for (const key of ["resigned", "five", "blocked"]) {
    const start = { type: "started", black: 0, at } as const;
    const base = gomoku.apply(gomoku.initialState(gomokuSettings, 2), start);
    const initial = {
      ...gomokuSnapshot(base, assigned),
      status: "playing",
      result: null,
      forbiddenRules: gomokuSettings.forbiddenRules,
      eliminatedColors: [],
    };
    let state = base;
    const events: GomokuEvent[] = [];
    while (state.turn !== null) {
      let generated: readonly GomokuEvent[];
      if (key === "resigned" && state.moveCount === 2) {
        generated = gomoku.forfeit(state, state.turn, "resigned", ctx);
      } else {
        const cell = blockedMoves[state.moveCount]!;
        const x =
          key === "blocked"
            ? cell % SIZE
            : Math.floor(state.moveCount / 2) * (state.turn === 0 ? 1 : 2);
        const y = key === "blocked" ? Math.floor(cell / SIZE) : state.turn;
        const decision = gomoku.decide(state, state.turn, { type: "place", x, y }, ctx);
        if (!decision.ok) throw new Error("作り物の五目並べの着手が規則に合わない");
        generated = decision.events;
      }
      events.push(...generated);
      state = generated.reduce(gomoku.apply, state);
    }
    const { placements, detail } = gomoku.outcome(state)!;
    const actions = gomokuActions(events, assigned);
    yield {
      key,
      assigned,
      initial,
      actions,
      omittedLastMoves: undefined,
      settings: {
        game: gomoku.id,
        forbiddenRules: gomokuSettings.forbiddenRules,
        timeControl: {
          mainTimeMs: gomokuSettings.timeControl.mainMs,
          byoyomiMs: gomokuSettings.timeControl.byoyomiMs,
        },
      },
      game: {
        ...gomokuSnapshot(state, assigned),
        status: "finished",
        forbiddenRules: gomokuSettings.forbiddenRules,
        eliminatedColors: actions
          .filter(({ type }) => type === "eliminate")
          .map(({ color }) => color),
        result: {
          reason: detail.reason,
          winner: assigned[placements.find(({ rank }) => rank === 1)!.seat],
          stoneCounts: { black: detail.stones[0], white: detail.stones[1] },
          winningLines: detail.lines,
        },
      },
    };
  }
  for (const mode of ["singles", "doubles"] as const) {
    const settings = { ...fourGomoku.defaultSettings, mode };
    const start = { type: "started", colors, at } as const;
    let state = fourGomoku.apply(fourGomoku.initialState(settings, 4), start);
    const snapshot = (value: FourGomokuState) => ({
      ...gomokuSnapshot(value, colors),
      mode,
      lastMoves: Object.fromEntries(
        value.lastMoves.flatMap((square, seat) =>
          square === null ? [] : [[colors[seat], square]],
        ),
      ),
      eliminatedColors: value.eliminated.map(({ seat }) => colors[seat]),
      completedColors: value.standings
        .filter(({ reason }) => reason === "five")
        .map(({ seat }) => colors[seat]),
      standings: value.standings.map(({ seat, ...standing }) => ({
        color: colors[seat],
        ...standing,
      })),
      winningLines: value.lines,
    });
    const initial = { ...snapshot(state), status: "playing", result: null };
    const events: FourGomokuEvent[] = [];
    while (state.turn !== null) {
      const seat = state.turn;
      let generated: readonly FourGomokuEvent[];
      if (mode === "singles" && state.moveCount === 4 && state.eliminated.length === 0) {
        generated = fourGomoku.forfeit(state, seat, "left", ctx);
      } else {
        const x = state.board
          .slice(seat * SIZE, (seat + 1) * SIZE)
          .filter((cell) => cell !== null).length;
        const decision = fourGomoku.decide(state, seat, { type: "place", x, y: seat }, ctx);
        if (!decision.ok) throw new Error("作り物の四人五目並べの着手が規則に合わない");
        generated = decision.events;
      }
      events.push(...generated);
      state = generated.reduce(fourGomoku.apply, state);
    }
    const { detail, placements } = fourGomoku.outcome(state)!;
    const final = snapshot(state);
    yield {
      key: mode,
      assigned: colors,
      initial,
      actions: gomokuActions(events, colors),
      omittedLastMoves: mode === "singles" ? [0, 4] : undefined,
      settings: {
        game: fourGomoku.id,
        mode,
        timeControl: {
          mainTimeMs: settings.timeControl.mainMs,
          byoyomiMs: settings.timeControl.byoyomiMs,
        },
      },
      game: {
        ...final,
        status: "finished",
        result:
          mode === "singles"
            ? { mode, reason: detail.reason, standings: final.standings }
            : {
                mode,
                reason: detail.reason,
                winner:
                  placements.find(({ rank }) => rank === 1)?.team === 0
                    ? "black-red"
                    : "white-blue",
              },
      },
    };
  }
}
