import { entryClosesAt, parseTournamentSettings } from "@tetraboard/tournament";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { clockLabel } from "#lib/tournaments/display.ts";
import { RESULT_WAIT_MS, type EntryTournament } from "#lib/tournaments/entry.ts";

// 特別な回はいちばん長くて 6 時間（ADR 0182）。開始の時刻の索引で読む範囲を、結果待ちを含めてここまでに絞る。
const LONGEST_MS = 6 * 3_600_000;

/**
 * 入口に出す大会の候補（ADR 0209）。中止していない、確定していない、結果待ちの期限が過ぎていない回を、
 * 開始の早い順に 3 つまで読む。どれを出すかは画面が今の時刻で選ぶ（`pickEntry`）。
 */
export function entryTournamentsStatement(db: D1Database, now: number, gameId: string | null) {
  return db
    .prepare(
      `SELECT number, game_id, starts_at, ends_at, settings FROM tournaments
      WHERE starts_at > ?1 AND ends_at > ?2 AND cancelled_at IS NULL AND finalized_at IS NULL
        AND (?3 IS NULL OR game_id = ?3)
      ORDER BY starts_at, number LIMIT 3`,
    )
    .bind(now - LONGEST_MS - RESULT_WAIT_MS, now - RESULT_WAIT_MS, gameId);
}

type EntryRow = {
  number: number;
  game_id: string;
  starts_at: number;
  ends_at: number;
  settings: string;
};

export function readEntryTournaments(rows: readonly unknown[]): EntryTournament[] {
  return (rows as EntryRow[]).map((row) => {
    const settings = parseTournamentSettings(row.settings);
    return {
      number: row.number,
      gameId: row.game_id,
      title: `第${row.number}回 ${lobbyGame(row.game_id)?.name ?? row.game_id}大会`,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      lastStartAt: entryClosesAt(row.starts_at, row.ends_at),
      clock: settings ? clockLabel(settings.timeControl) : null,
    };
  });
}
