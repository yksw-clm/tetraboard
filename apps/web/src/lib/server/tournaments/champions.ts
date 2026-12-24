import { WEEKLY_TOURNAMENTS } from "@tetraboard/tournament";
import { profileRows, readPlayers, type LoadedRow } from "#lib/server/profile/players.ts";
import type { PlayerProfile } from "#lib/profile/players.ts";

/**
 * そのゲームの「前回優勝」の人（ADR 0215）。いちばん新しく確定した大会で順位が 1 の人で、同率は全員。
 * 中止した回は確定しないので数えず、指した人がいないまま確定した回（不成立）は 1 位がいないので誰も出ない。
 * 旧版の大会は、新版の大会が 1 回も確定していないときだけ見る。どちらも索引から大会を 1 つだけ引く。
 * ?1 はゲーム、?2 は停止を判定する時刻。
 */
export function championsStatement(db: D1Database, gameId: string, now: number) {
  const latest = `(
    SELECT id FROM tournaments WHERE game_id = ?1 AND finalized_at IS NOT NULL
    ORDER BY finalized_at DESC LIMIT 1
  )`;
  return profileRows(
    db,
    `SELECT winner.account_id AS source_id, EXISTS (
        -- 停止中の判定は realtime-api の activeSuspensionSql と同じ。統合で停止は統合先に写る。
        SELECT 1 FROM account_suspensions s
        WHERE s.account_id = COALESCE(
          (SELECT target_account_id FROM account_merges WHERE source_account_id = winner.account_id),
          winner.account_id
        ) AND (s.ends_at IS NULL OR s.ends_at > ?2)
      ) AS suspended
    FROM (
      SELECT account_id FROM tournament_results
      WHERE tournament_id = ${latest} AND rank = 1
      UNION
      SELECT account_id FROM legacy_tournament_results
      WHERE tournament_id = (
        SELECT id FROM legacy_tournaments WHERE game_id = ?1
        ORDER BY finalized_at DESC LIMIT 1
      ) AND rank = 1 AND ${latest} IS NULL
    ) winner`,
    "ORDER BY id",
  ).bind(gameId, now);
}

export type Champion = { id: string; player: PlayerProfile };

/** 統合先の内部 ID ごとに 1 人にする。退会した人と停止中の人は出さない（ADR 0172 の決定 10）。 */
export function readChampions(rows: readonly unknown[], now = Date.now()): Champion[] {
  const players = readPlayers(rows, now);
  const champions = new Map<string, Champion>();
  for (const row of rows as (LoadedRow & { suspended: number })[]) {
    const player = players.get(row.source_id);
    if (!player || player.deleted || row.suspended || champions.has(row.id)) continue;
    champions.set(row.id, { id: row.id, player });
  }
  return [...champions.values()];
}

/** 毎週の大会のあるゲームのルームで、「前回優勝」の内部 ID を読む。大会を閉じている間は読まない。 */
export async function roomChampions(
  db: D1Database,
  gameId: string,
  open: boolean,
  now = Date.now(),
): Promise<string[]> {
  if (!open || !WEEKLY_TOURNAMENTS.some((entry) => entry.gameId === gameId)) return [];
  const { results } = await championsStatement(db, gameId, now).all();
  return readChampions(results, now).map(({ id }) => id);
}
