import { releasePlayingSeatsStatement } from "@tetraboard/playing-seats";
import { tallyStatements } from "@tetraboard/match-tallies";
import type { Outcome } from "@tetraboard/game-core";
import type { SeatOccupant } from "@tetraboard/realtime-api";

import { newShortId } from "@tetraboard/short-id";

import type { TournamentPoint } from "../tournament/points.ts";

export interface RatedArchive {
  exclusion: string | null;
  statements: readonly D1PreparedStatement[];
}

interface MatchArchive {
  rated?: RatedArchive;
  id: string;
  roomId: string | null;
  /** 大会の対局なら大会の内部 ID（ADR 0179 決定 6）。 */
  tournamentId?: string | null;
  tournamentPoints?: readonly TournamentPoint[];
  gameId: string;
  rulesVersion: number;
  seatCount: number;
  startedAt: number;
  endedAt: number;
  settingsJson: string;
  eventsJson: string;
  moves: number | null;
  players: readonly SeatOccupant[];
  turnOrder: readonly number[] | null;
  knockouts: readonly number[] | null;
  tactics: readonly number[] | null;
  outcome: Outcome<unknown>;
}

export async function archiveMatch(
  db: D1Database,
  match: MatchArchive,
  publicId = newShortId,
): Promise<string | null> {
  const placements = new Map(
    match.outcome.placements.map((placement) => [placement.seat, placement]),
  );
  const results = await db.batch<{ public_id: string }>([
    db
      .prepare(
        `INSERT INTO matches
        (id, public_id, room_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail, rated, rating_exclusion, tournament_id, moves)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
      )
      .bind(
        match.id,
        publicId(),
        match.roomId,
        match.gameId,
        match.rulesVersion,
        match.settingsJson,
        match.seatCount,
        match.startedAt,
        match.endedAt,
        JSON.stringify(match.outcome.detail),
        Number(match.rated !== undefined),
        match.rated?.exclusion ?? null,
        match.tournamentId ?? null,
        match.moves,
      ),
    ...match.players.map((occupant, seat) => {
      const placement = placements.get(seat);
      if (placement === undefined) throw new Error(`結果に席がない: ${seat}`);
      return db
        .prepare(
          `INSERT INTO match_players (match_id, seat, kind, account_id, rank, team, cpu_level, ended_at, turn_order, knockouts, tactics)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        )
        .bind(
          match.id,
          seat,
          occupant.kind,
          occupant.kind === "human" ? occupant.playerId : null,
          placement.rank,
          placement.team ?? null,
          occupant.kind === "cpu" ? JSON.stringify(occupant.level) : null,
          // 本人の最新の対局を索引で 1 行だけ引くために、終局の時刻を席の行にも持つ（ADR 0030）。
          match.endedAt,
          match.turnOrder?.[seat] ?? null,
          match.knockouts?.[seat] ?? null,
          match.tactics?.[seat] ?? null,
        );
    }),
    db
      .prepare("INSERT INTO match_events (match_id, events) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .bind(match.id, match.eventsJson),
    ...(match.tournamentPoints ?? []).map(({ seat, accountId, rank, units }) =>
      db
        .prepare(`INSERT INTO tournament_points (match_id, account_id, tournament_id, rank, units, knockouts)
          SELECT ?1, ?2, ?3, ?4, ?5, ?6
          WHERE EXISTS (SELECT 1 FROM tournaments WHERE id = ?3 AND finalized_at IS NULL)
          ON CONFLICT DO NOTHING`)
        .bind(
          match.id,
          accountId,
          match.tournamentId ?? null,
          rank,
          units,
          match.knockouts?.[seat] ?? null,
        ),
    ),
    ...(match.rated?.statements ?? []),
    ...(match.roomId === null
      ? []
      : [releasePlayingSeatsStatement(db, { roomId: match.roomId, matchId: match.id })]),
    ...tallyStatements("match").map((sql) => db.prepare(sql).bind(match.id)),
    db.prepare("SELECT public_id FROM matches WHERE id = ?").bind(match.id),
  ]);
  return results.at(-1)?.results[0]?.public_id ?? null;
}
