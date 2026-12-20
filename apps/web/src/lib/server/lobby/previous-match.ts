import type { PreviousMatch } from "#lib/lobby/previous-match.ts";

interface MatchRow {
  id: string;
  game_id: string;
  settings: string;
  ended_at: number;
  seat: number;
}

type PlayerRow = { seat: number } & (
  | { kind: "human"; account_id: string; cpu_level: null }
  | { kind: "cpu"; account_id: null; cpu_level: string }
);

export async function readPreviousMatch(
  db: D1Database,
  accountId: string,
  parseSettings: (gameId: string, settings: unknown) => unknown,
): Promise<PreviousMatch | null> {
  const match = await db
    .prepare(
      `SELECT m.id, m.game_id, m.settings, m.ended_at, p.seat
       FROM match_players p JOIN matches m ON m.id = p.match_id
       WHERE p.account_id IN (
         SELECT ?1
         UNION ALL
         SELECT source_account_id FROM account_merges WHERE target_account_id = ?1
       )
       ORDER BY m.ended_at DESC, m.id DESC, p.account_id = ?1 DESC, p.seat
       LIMIT 1`,
    )
    .bind(accountId)
    .first<MatchRow>();
  if (match === null) return null;

  let settings: unknown;
  try {
    settings = parseSettings(match.game_id, JSON.parse(match.settings));
  } catch {
    return null;
  }
  if (settings == null) return null;

  const { results: players } = await db
    .prepare(
      "SELECT seat, kind, account_id, cpu_level FROM match_players WHERE match_id = ? ORDER BY seat",
    )
    .bind(match.id)
    .all<PlayerRow>();

  const cpus = [];
  for (const player of players) {
    if (player.kind !== "cpu") continue;
    try {
      cpus.push({ seat: player.seat, level: JSON.parse(player.cpu_level) as unknown });
    } catch {
      return null;
    }
  }

  return {
    gameId: match.game_id,
    settings,
    seat: match.seat,
    cpus,
    endedAt: match.ended_at,
    kind: players.every((player) => player.seat === match.seat || player.kind === "cpu")
      ? "cpu"
      : "friends",
  };
}
