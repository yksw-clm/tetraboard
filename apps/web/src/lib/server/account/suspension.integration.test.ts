import { env, withEnv } from "cloudflare:workers";
import { expect, test } from "vitest";
import { DELETE } from "../../../routes/api/account/+server";
import { PUT as profile } from "../../../routes/api/account/profile/+server";
import { POST as cover } from "../../../routes/api/account/images/covers/+server";
import { POST as avatar } from "../../../routes/api/account/images/avatars/+server";
import { POST as create } from "../../../routes/api/rooms/+server";
import { POST as join } from "../../../routes/api/rooms/[roomId]/join/+server";
import { POST as report } from "../../../routes/api/reports/+server";
import { createGuest, resolveSession } from "./session";

test("利用停止中はルーム作成・着席・プロフィール変更・画像の受け付け・通報・退会を断る", async () => {
  const origin = "https://example.com";
  const now = Date.now();
  const guest = await createGuest(env.DB, new Request(origin), now);
  await env.DB.prepare("INSERT INTO account_suspensions VALUES (?, 'spam', ?, NULL, 'admin')")
    .bind(guest.accountId, now)
    .run();
  const cookie = guest.setCookie.split(";")[0]!;
  const { session } = await resolveSession(
    env.DB,
    new Request(origin, { headers: { Cookie: cookie } }),
    now,
  );
  const roomId = "0000000123";
  for (const [path, method, handler, status] of [
    ["/api/rooms", "POST", create, 403],
    [`/api/rooms/${roomId}/join`, "POST", join, 403],
    ["/api/account/profile", "PUT", profile, 403],
    ["/api/account/images/avatars", "POST", avatar, 403],
    ["/api/account/images/covers", "POST", cover, 403],
    ["/api/reports", "POST", report, 403],
    ["/api/account", "DELETE", DELETE, 409],
  ] as const) {
    const url = new URL(path, origin);
    const request = new Request(url, {
      method,
      headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: "退会する" }),
    });
    const response = await (withEnv({ ...env, AVATAR_UPLOADS: "open", COVER_UPLOADS: "open" }, () =>
      handler({ request, url, params: { roomId }, locals: { session } } as never),
    ) as Response | Promise<Response>);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code: "account_suspended" } });
  }
});
