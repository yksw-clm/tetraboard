import type { PreviousMatch } from "#lib/lobby/previous-match.ts";

interface MatchRow {
  id: string;
  game_id: string;
  settings: string;
  rated: number;
  ended_at: number;
  seat: number;
}

interface LatestRow {
  match_id: string;
  seat: number;
  ended_at: number;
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
  // 大会の対局は、ふつうのルームとして作り直せないので除く（ADR 0179 決定 6）。
  // 本人と統合元（0029 の統合は 1 段）ごとに、(account_id, ended_at) の索引で最新の 1 行だけを引く。
  // IN でまとめると、全部の対局を並べ替えてから 1 件を取ることになる（ADR 0030 の決定 5）。
  const { results: sources } = await db
    .prepare("SELECT source_account_id AS id FROM account_merges WHERE target_account_id = ?")
    .bind(accountId)
    .all<{ id: string }>();
  const latest = db.prepare(
    `SELECT match_id, seat, ended_at FROM match_players
     WHERE account_id = ? AND ended_at IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM matches WHERE id = match_id AND origin = 'room' AND tournament_id IS NULL
     )
     ORDER BY ended_at DESC LIMIT 1`,
  );
  const rows = (
    await db.batch<LatestRow>(
      [accountId, ...sources.map(({ id }) => id)].map((id) => latest.bind(id)),
    )
  ).flatMap(({ results }) => results);
  const newest = rows.reduce<LatestRow | null>(
    (best, row) =>
      best === null ||
      row.ended_at > best.ended_at ||
      (row.ended_at === best.ended_at && row.match_id > best.match_id)
        ? row
        : best,
    null,
  );
  if (newest === null) return null;
  const found = await db
    .prepare("SELECT id, game_id, settings, rated, ended_at FROM matches WHERE id = ?")
    .bind(newest.match_id)
    .first<Omit<MatchRow, "seat">>();
  const match = found === null ? null : { ...found, seat: newest.seat };
  if (match === null) return null;

  if (match.rated === 1) {
    return { kind: "rated", gameId: match.game_id, endedAt: match.ended_at };
  }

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
