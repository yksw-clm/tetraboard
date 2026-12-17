import type { Outcome } from "@tetraboard/game-core";
import type { SeatOccupant } from "@tetraboard/realtime-api";

interface MatchArchive {
  id: string;
  roomId: string | null;
  gameId: string;
  rulesVersion: number;
  seatCount: number;
  startedAt: number;
  endedAt: number;
  settingsJson: string;
  eventsJson: string;
  players: readonly SeatOccupant[];
  outcome: Outcome<unknown>;
}

export function archiveMatch(db: D1Database, match: MatchArchive): Promise<D1Result[]> {
  const placements = new Map(
    match.outcome.placements.map((placement) => [placement.seat, placement]),
  );
  return db.batch([
    db
      .prepare(
        `INSERT INTO matches
        (id, room_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      )
      .bind(
        match.id,
        match.roomId,
        match.gameId,
        match.rulesVersion,
        match.settingsJson,
        match.seatCount,
        match.startedAt,
        match.endedAt,
        JSON.stringify(match.outcome.detail),
      ),
    ...match.players.map((occupant, seat) => {
      const placement = placements.get(seat);
      if (placement === undefined) throw new Error(`結果に席がない: ${seat}`);
      return db
        .prepare(
          `INSERT INTO match_players (match_id, seat, kind, account_id, rank, team, cpu_level)
          VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        )
        .bind(
          match.id,
          seat,
          occupant.kind,
          occupant.kind === "human" ? occupant.playerId : null,
          placement.rank,
          placement.team ?? null,
          occupant.kind === "cpu" ? JSON.stringify(occupant.level) : null,
        );
    }),
    db
      .prepare("INSERT INTO match_events (match_id, events) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .bind(match.id, match.eventsJson),
  ]);
}
