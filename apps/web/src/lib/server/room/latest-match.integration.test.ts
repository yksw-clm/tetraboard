import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { load } from "../../../routes/rooms/[roomId]/+page.server";
import { latestRoomMatchPublicId } from "./latest-match";

test("ルームの最新の公開棋譜を返す", async () => {
  const roomId = "0123456789";
  const insert = env.DB.prepare(
    `INSERT INTO matches
     (id, room_id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
     VALUES (?, ?, ?, 'reversi', 1, '{}', 2, 0, ?, '{}')`,
  );
  await env.DB.batch([
    insert.bind("first", roomId, "0000000001", 1),
    insert.bind("latest-public", roomId, "0000000002", 2),
    insert.bind("without-public-id", roomId, null, 3),
    insert.bind("other-room", "9876543210", "0000000003", 4),
  ]);

  expect(await latestRoomMatchPublicId(env.DB, roomId)).toBe("0000000002");
  expect(await latestRoomMatchPublicId(env.DB, "0000000000")).toBeNull();
  await expect(
    load({
      params: { roomId },
      request: new Request(`https://tetraboard.test/rooms/${roomId}`),
      locals: { session: null },
      setHeaders: () => {},
    } as unknown as Parameters<typeof load>[0]),
  ).rejects.toMatchObject({
    status: 404,
    body: { roomNotFound: true, matchPublicId: "0000000002" },
  });
});
