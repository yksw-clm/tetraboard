import { assert, expect, test } from "vitest";
import { fourShogi, type FourShogiEvent } from "../../../packages/four-shogi/src/index.ts";
import { positionForSide } from "../../../packages/four-shogi/src/engine/board.ts";
import { sides } from "../../../packages/four-shogi/src/engine/types.ts";
import { backfillTactics } from "../src/backfill-tactics.ts";
import { connectSqlite } from "../src/d1.ts";
import { database } from "./work.ts";

test("空の席だけを棋譜で埋め、壊れた棋譜とダブルスを飛ばす", () => {
  const db = database();
  const settings = fourShogi.defaultSettings;
  const events: FourShogiEvent[] = [{ type: "started", at: 0, sides }];
  let state = fourShogi.apply(fourShogi.initialState(settings, 4), events[0]!);
  for (const x of [3, 5]) {
    for (const [seat, side] of sides.entries()) {
      const move = fourShogi.decide(
        state,
        seat,
        {
          type: "move",
          from: positionForSide({ x, y: 7 }, side),
          to: positionForSide({ x, y: 6 }, side),
          promote: false,
        },
        { now: events.length, random: () => 0 },
      );
      assert(move.ok);
      for (const event of move.events) {
        state = fourShogi.apply(state, event);
        events.push(event);
      }
    }
  }
  const insertMatch = db.prepare(`INSERT INTO matches
    (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
    VALUES (?, ?, 'four-shogi', 1, ?, 4, 1, 2, '{}')`);
  const insertRecord = db.prepare("INSERT INTO match_events (match_id, events) VALUES (?, ?)");
  const insertSeat = db.prepare(`INSERT INTO match_players
    (match_id, seat, kind, cpu_level, rank, team, tactics)
    VALUES (?, ?, 'cpu', '1', ?, NULLIF(?, -1), NULLIF(?, -1))`);
  for (const id of ["singles", "doubles", "invalid"]) {
    insertMatch.run(id, id, JSON.stringify(settings));
    insertRecord.run(id, id === "invalid" ? "broken" : JSON.stringify(events));
    for (let seat = 0; seat < 4; seat++) {
      insertSeat.run(
        id,
        seat,
        seat + 1,
        id === "doubles" ? seat % 2 : -1,
        id === "singles" && seat === 0 ? 0 : -1,
      );
    }
  }
  const d1 = connectSqlite(db);
  const read = () =>
    d1
      .query<{ tactics: number | null }>(
        "SELECT tactics FROM match_players WHERE match_id = ? ORDER BY seat",
        ["singles"],
      )
      .map(({ tactics }) => tactics);
  expect(backfillTactics(d1, false)).toEqual({ matches: 2, seats: 3, skipped: 1 });
  expect(read()).toEqual([0, null, null, null]);
  expect(backfillTactics(d1, true)).toEqual({ matches: 2, seats: 3, skipped: 1 });
  expect(read()).toEqual([0, 4, 4, 4]);
  expect(backfillTactics(d1, true)).toEqual({ matches: 1, seats: 0, skipped: 1 });
});
