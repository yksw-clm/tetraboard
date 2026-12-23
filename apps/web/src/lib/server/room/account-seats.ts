import { accountIds } from "@tetraboard/account-deletion";

export async function readAccountSeats(db: D1Database, id: string) {
  const { results } = await db
    .prepare(`WITH seats AS (
      SELECT s.room_id, r.game_id, s.account_id
      FROM open_room_seats s JOIN open_rooms r ON r.room_id = s.room_id
      WHERE s.account_id IN (${accountIds})
      UNION
      SELECT room_id, game_id, account_id FROM rated_entries WHERE account_id IN (${accountIds})
    )
    SELECT room_id, MIN(game_id) AS game_id, json_group_array(DISTINCT account_id) AS accounts
    FROM seats GROUP BY room_id ORDER BY room_id`)
    .bind(id)
    .all<{ room_id: string; game_id: string; accounts: string }>();
  return results.map(({ accounts, ...room }) => ({
    ...room,
    playerIds: JSON.parse(accounts) as string[],
  }));
}
