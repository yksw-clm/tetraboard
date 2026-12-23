import {
  matchCpuOptions,
  matchResult,
  parseCpuLevel,
  type MatchCursor,
} from "#lib/server/account/mypage.ts";
import { playerProfile } from "#lib/profile/players.ts";
import { profileRows, readPlayers } from "#lib/server/profile/players.ts";
import { matchName, ratedCpuNames } from "#lib/room/presentation.ts";
import { gameMatchKinds, type GameMatchKind } from "#lib/records/match-kind.ts";
import type { GameMatch, GameMatchPage, GameMatchPlayer } from "#lib/records/game-matches.ts";
import type { MatchResult } from "#lib/mypage/records.ts";

type SeatRow = {
  id: string;
  publicId: string;
  endedAt: number;
  matchKind: GameMatchKind;
  moves: number | null;
  hasMore: number;
  seat: number;
  rank: number;
  team: number | null;
  viewer: number | null;
} & (
  | { kind: "human"; sourceId: string; accountId: string; cpuLevel: null }
  | { kind: "cpu"; sourceId: null; accountId: null; cpuLevel: string }
);

export function gameMatchesStatements(
  db: D1Database,
  gameId: string,
  viewer: string | null,
  { limit = 20, before, kind }: { limit?: number; before?: MatchCursor; kind?: GameMatchKind } = {},
) {
  const kinds = kind ? [kind] : gameMatchKinds;
  const values = kinds.map((_, index) => `(?${6 + index})`).join(", ");
  const ctes = `
    WITH kinds(kind) AS (VALUES ${values}),
    picked AS (
      SELECT m.id, m.public_id, m.ended_at, m.kind, m.moves
      FROM kinds
      JOIN matches m ON m.rowid IN (
        SELECT rowid FROM matches
        WHERE game_id = ?1 AND kind = kinds.kind AND kind <> 'cpu'
          ${before ? "AND ended_at <= ?2 AND (ended_at < ?2 OR id < ?3)" : ""}
        ORDER BY ended_at DESC, id DESC LIMIT ?4 + 1
      )
      ORDER BY m.ended_at DESC, m.id DESC LIMIT ?4 + 1
    ),
    page AS (
      SELECT * FROM picked ORDER BY ended_at DESC, id DESC LIMIT ?4
    )`;
  const bind = [gameId, before?.endedAt ?? null, before?.id ?? null, limit, viewer, ...kinds];
  return [
    db
      .prepare(`
      ${ctes}
      SELECT page.id, page.public_id AS publicId, page.ended_at AS endedAt, page.kind AS matchKind,
        page.moves, EXISTS (SELECT 1 FROM picked LIMIT 1 OFFSET ?4) AS hasMore,
        p.seat, p.kind, p.rank, p.team, p.cpu_level AS cpuLevel, p.account_id AS sourceId,
        COALESCE(m.target_account_id, p.account_id) AS accountId,
        COALESCE(m.target_account_id, p.account_id) =
          COALESCE((SELECT target_account_id FROM account_merges WHERE source_account_id = ?5), ?5) AS viewer
      FROM page
      JOIN match_players p ON p.match_id = page.id
      LEFT JOIN account_merges m ON m.source_account_id = p.account_id
      ORDER BY page.ended_at DESC, page.id DESC, p.seat
    `)
      .bind(...bind),
    profileRows(
      db,
      `
      ${ctes}
      SELECT DISTINCT seat.account_id AS source_id
      FROM page JOIN match_players seat ON seat.match_id = page.id
      WHERE seat.kind = 'human'
    `,
    ).bind(...bind),
  ] as const;
}

function resultOrder(result: MatchResult) {
  if (typeof result === "number") return result;
  return ["win", "draw", "loss"].indexOf(result);
}

export function readGameMatchRows(
  gameId: string,
  rows: readonly unknown[],
  profileResults: readonly unknown[],
  now = Date.now(),
): GameMatchPage {
  const seats = rows as SeatRow[];
  const profiles = readPlayers(profileResults, now);
  const matches: GameMatch[] = [];
  for (const group of Map.groupBy(seats, ({ id }) => id).values()) {
    const first = group[0]!;
    const occupants = group.map((row) => ({
      ...row,
      level: row.kind === "cpu" ? parseCpuLevel(row.cpuLevel) : undefined,
    }));
    const names = ratedCpuNames(gameId, occupants);
    const { mode } = matchResult(group, first.seat);
    const players = occupants.map((row, index): GameMatchPlayer => {
      const { seat, kind, accountId } = row;
      const { result } = matchResult(group, seat);
      if (kind === "cpu") {
        const name = matchName(
          { kind, level: row.level, name: names[index] },
          matchCpuOptions.get(gameId) ?? [],
        );
        return { seat, kind, name, result };
      }
      const { name, avatar, deleted, recordOnly, premium } = playerProfile(row.sourceId, profiles);
      return {
        seat,
        kind,
        name,
        avatar,
        result,
        ...(premium && { premium }),
        ...(!deleted && !recordOnly && { accountId }),
        ...(row.viewer && { viewer: true as const }),
      };
    });
    players.sort((a, b) => resultOrder(a.result) - resultOrder(b.result) || a.seat - b.seat);
    matches.push({
      publicId: first.publicId,
      endedAt: first.endedAt,
      kind: first.matchKind,
      moves: first.moves,
      mode,
      players,
    });
  }
  const last = seats.at(-1);
  return { matches, before: last?.hasMore ? `${last.endedAt}.${last.id}` : null };
}

export async function readGameMatches(
  db: D1Database,
  gameId: string,
  viewer: string | null,
  options?: Parameters<typeof gameMatchesStatements>[3],
): Promise<GameMatchPage> {
  const [seats, profiles] = await db.batch([...gameMatchesStatements(db, gameId, viewer, options)]);
  return readGameMatchRows(gameId, seats!.results, profiles!.results);
}
