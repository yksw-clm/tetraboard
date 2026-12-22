import { env } from "cloudflare:workers";
import { isAvatarPresetId } from "#lib/profile/avatars.ts";
import {
  HANDLE_TOTAL_LIMIT,
  HANDLE_WINDOW_LIMIT,
  HANDLE_WINDOW_MS,
  handleLimit,
  summarizeHandleChange,
} from "#lib/profile/handle-quota.ts";
import { isReservedDisplayName, parseDisplayName, parseHandle } from "#lib/profile/rules.ts";
import { getAccount } from "#lib/server/account/account.ts";
import { allowsOrigin } from "#lib/server/origin.ts";
import { readHandleClaims } from "#lib/server/profile/handle-quota.ts";
import { readBody } from "#lib/server/read-body.ts";
import type { RequestHandler } from "./$types";

const headers = { "Cache-Control": "no-store" };

function failure(code: string, status = 400) {
  return Response.json({ error: { code } }, { status, headers });
}

export const PUT: RequestHandler = async ({ locals, request, url }) => {
  if (!allowsOrigin(request, url)) return failure("forbidden", 403);
  const account = await getAccount(env.DB, locals.session);
  if (account.state === "none") return failure("unauthorized", 401);
  const { success } = await env.PROFILE_RATE_LIMITER.limit({ key: `profile:${account.id}` });
  if (!success) {
    return Response.json(
      { error: { code: "profile_limit" } },
      { status: 429, headers: { ...headers, "Retry-After": "60" } },
    );
  }
  const input = await readBody(request, false);
  if (input === null) return failure("invalid_name");
  if (typeof input.name === "string" && isReservedDisplayName(input.name)) {
    return failure("reserved_name");
  }
  const name = parseDisplayName(input.name);
  if (name === null) return failure("invalid_name");
  const avatar = input.avatar;
  if (!isAvatarPresetId(avatar)) return failure("invalid_avatar");
  if (account.state === "guest" && Object.hasOwn(input, "handle")) {
    return failure("handle_requires_login", 403);
  }
  const parsed = parseHandle(account.state === "member" ? input.handle : null);
  if ("error" in parsed) {
    return failure(parsed.error === "reserved" ? "reserved_handle" : "invalid_handle");
  }
  const { handle } = parsed;
  const now = Date.now();
  const save = env.DB.prepare(`
    INSERT INTO profiles (account_id, display_name, avatar_preset, handle, updated_at)
    SELECT ?1, ?2, ?3, ?4, ?5
    WHERE ?4 IS NULL OR EXISTS (
      SELECT 1 FROM handle_history WHERE handle = ?4 AND account_id = ?1
    )
    ON CONFLICT(account_id) DO UPDATE SET display_name = excluded.display_name,
      avatar_preset = excluded.avatar_preset, handle = excluded.handle, updated_at = excluded.updated_at
  `).bind(account.id, name, avatar, handle, now);
  if (handle === null) {
    await save.run();
  } else {
    const [, saved] = await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO handle_history (handle, account_id, claimed_at)
        SELECT ?1, ?2, ?3
        WHERE NOT EXISTS (SELECT 1 FROM handle_history WHERE handle = ?1)
          AND (
            SELECT COUNT(*) < ?4 AND COUNT(*) FILTER (WHERE claimed_at > ?5) < ?6
            FROM handle_history WHERE account_id = ?2
          )
      `).bind(
        handle,
        account.id,
        now,
        HANDLE_TOTAL_LIMIT,
        now - HANDLE_WINDOW_MS,
        HANDLE_WINDOW_LIMIT,
      ),
      save,
    ]);
    if (!saved?.meta.changes) {
      const claims = await readHandleClaims(env.DB, account.id, handle);
      if (claims.some(({ account_id }) => account_id !== account.id)) {
        return failure("handle_taken", 409);
      }
      const limit = handleLimit(summarizeHandleChange(claims, account.profile.handle, now));
      // 読み直しで理由が決められないときは、上限と決めつけず、もう一度試せる失敗にする。
      if (limit === null) return failure("profile_conflict", 409);
      return Response.json(
        { error: { code: "handle_change_limited", ...limit } },
        { status: 409, headers },
      );
    }
  }
  return Response.json({ profile: { name, avatar, handle, nameSet: true } }, { headers });
};
