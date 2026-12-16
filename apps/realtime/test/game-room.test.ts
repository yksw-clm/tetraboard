import { exports } from "cloudflare:workers";
import { expect, test } from "vitest";

test("GameRoom に ping すると pong が返る", async () => {
  const room = exports.GameRoom.getByName("ping");
  expect(await room.ping()).toBe("pong");
});

test("Worker に HTTP リクエストを送ると 404 が返る", async () => {
  const response = await exports.default.fetch("https://example.com/");
  expect(response.status).toBe(404);
});
