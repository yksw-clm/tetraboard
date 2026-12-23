export async function latestRoomMatchPublicId(
  db: D1Database,
  roomId: string,
): Promise<string | null> {
  const match = await db
    .prepare(
      `SELECT public_id FROM matches WHERE room_id = ? AND public_id IS NOT NULL
       ORDER BY ended_at DESC LIMIT 1`,
    )
    .bind(roomId)
    .first<{ public_id: string }>();
  return match?.public_id ?? null;
}
