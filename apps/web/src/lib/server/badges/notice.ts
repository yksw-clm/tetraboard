import type { BadgeGameId, BadgeKind } from "#lib/badges/catalog.ts";
import {
  badgeCountCaps,
  badgeRaises,
  type BadgeDelta,
  type EarnedBadge,
} from "#lib/badges/notice.ts";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { countedMatch } from "#lib/server/account/own-matches.ts";

const ownAccounts = `SELECT ?1 UNION ALL SELECT source_account_id FROM account_merges WHERE target_account_id = ?1`;
const otherRank = `EXISTS (SELECT 1 FROM match_players rival WHERE rival.match_id = m.id AND rival.rank <> p.rank)`;

type OwnMatch = {
  id: string;
  game_id: string;
  seat_count: number;
  ended_at: number;
  tournament_id: string | null;
  has_tournament_points: number;
  has_earlier_tournament_points: number;
  rated: number;
  seat: number;
  rank: number;
  team: number | null;
  knockouts: number | null;
  counted: number;
  draw: number;
  merged: number;
};

export async function readBadgeNotice(
  db: D1Database,
  accountId: string,
  roomId: string,
): Promise<{ gameId: BadgeGameId; badges: EarnedBadge[] } | null> {
  const {
    results: [match],
  } = await db
    .prepare(`
    WITH me AS (${ownAccounts})
    SELECT m.id, m.game_id, m.seat_count, m.ended_at, m.rated, p.seat, p.rank, p.team, p.knockouts,
      ${countedMatch("m")} AS counted, NOT ${otherRank} AS draw,
      (SELECT COUNT(*) > 1 FROM me) AS merged,
      m.tournament_id,
      (m.tournament_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM tournament_points points
        WHERE points.match_id = m.id AND points.tournament_id = m.tournament_id
          AND points.account_id IN (SELECT * FROM me)
      )) AS has_tournament_points,
      (m.tournament_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM tournament_points points JOIN matches previous ON previous.id = points.match_id
        WHERE points.tournament_id = m.tournament_id AND points.account_id IN (SELECT * FROM me)
          AND (previous.ended_at, previous.id) < (m.ended_at, m.id)
      )) AS has_earlier_tournament_points
    FROM matches m INDEXED BY matches_room
    JOIN match_players p ON p.match_id = m.id AND p.seat = (
      SELECT MIN(own.seat) FROM match_players own
      WHERE own.match_id = m.id AND own.account_id IN (SELECT * FROM me)
    )
    WHERE m.room_id = ?2
    ORDER BY m.ended_at DESC, m.id DESC
    LIMIT 1
  `)
    .bind(accountId, roomId)
    .all<OwnMatch>();
  if (!match || !match.counted || match.team !== null) return null;
  const game = lobbyGame(match.game_id);
  if (!game) return null;

  const gameId = game.id;
  const four = game.seats === 4;
  const knockouts = match.knockouts ?? 0;
  const delta: BadgeDelta = {
    games: 1,
    wins: Number(match.rank === 1 && (four ? match.seat_count === 4 : !match.draw)),
    knockouts,
    perfect: Number(match.rank === 1 && knockouts === 3),
    tournaments: Number(!!match.has_tournament_points && !match.has_earlier_tournament_points),
  };
  const filters: Record<Exclude<BadgeKind, "tournaments">, string> = {
    games: "",
    wins: `AND p.rank = 1 AND ${four ? "m.seat_count = 4" : otherRank}`,
    knockouts: "AND p.knockouts > 0",
    perfect: "AND p.rank = 1 AND p.knockouts = 3",
  };
  const firstOwnSeat = match.merged
    ? `
    AND NOT EXISTS (
      SELECT 1 FROM match_players earlier
      WHERE earlier.match_id = p.match_id AND earlier.seat < p.seat
        AND earlier.account_id IN (${ownAccounts})
    )
  `
    : "";
  // 種類ごとに上限で止める。共通の履歴を実体化すると全局を読む。
  const counts = Object.entries(badgeCountCaps(gameId, delta)).map(([kind, cap]) =>
    kind === "tournaments"
      ? `
    (SELECT COUNT(*) FROM (
      SELECT DISTINCT points.tournament_id
      FROM tournament_points points
      JOIN tournaments t ON t.id = points.tournament_id
      JOIN matches m ON m.id = points.match_id
      WHERE points.account_id IN (${ownAccounts}) AND m.ended_at <= ?2 AND t.game_id = ?3
      LIMIT ${cap}
    )) AS tournaments
  `
      : `
    (SELECT ${kind === "knockouts" ? "COALESCE(SUM(knockouts), 0)" : "COUNT(*)"} FROM (
      SELECT p.knockouts FROM match_players p JOIN matches m ON m.id = p.match_id
      WHERE p.account_id IN (${ownAccounts}) AND p.ended_at <= ?2
        AND m.game_id = ?3 AND p.team IS NULL
        AND ${countedMatch("m")} ${filters[kind as keyof typeof filters]} ${firstOwnSeat}
      LIMIT ${cap}
    )) AS ${kind}
  `,
  );
  const {
    results: [after],
  } = await db
    .prepare(`SELECT ${counts.join(",")}`)
    .bind(accountId, match.ended_at, gameId)
    .all<Partial<BadgeDelta>>();
  return {
    gameId,
    badges: badgeRaises(
      gameId,
      { games: 0, wins: 0, knockouts: 0, perfect: 0, tournaments: 0, ...after },
      delta,
    ).map(({ def, tier, count }) => ({ kind: def.kind, tier, count })),
  };
}
