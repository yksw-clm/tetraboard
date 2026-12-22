import { env, waitUntil } from "cloudflare:workers";
import { logError } from "@tetraboard/error-log";
import { type AvatarRef, isAvatarPresetId } from "#lib/profile/avatars.ts";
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
import { avatarIdPattern } from "#lib/server/images/avatars.ts";
import { imagesVisible } from "#lib/server/images/switch.ts";
import { sweepAvatarImages } from "#lib/server/images/sweep.ts";
import { readHandleClaims } from "#lib/server/profile/handle-quota.ts";
import { readBody } from "#lib/server/read-body.ts";
import type { RequestHandler } from "./$types";

const headers = { "Cache-Control": "no-store" };

// 省けば今の画像を残し、null なら外し、ID ならその画像を選ぶ。
function parseImage(value: unknown): string | null | undefined | false {
  if (value === undefined || value === null) return value;
  return typeof value === "string" && avatarIdPattern.test(value) ? value.toLowerCase() : false;
}

function failure(code: string, status = 400) {
  return Response.json({ error: { code } }, { status, headers });
}

export const PUT: RequestHandler = async ({ locals, request, url }) => {
  if (!allowsOrigin(request, url)) return failure("forbidden", 403);
  if (locals.session?.suspension) return failure("account_suspended", 403);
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
  const image = parseImage(input.image);
  if (image === false) return failure("invalid_avatar");
  if (account.state === "guest" && Object.hasOwn(input, "handle")) {
    return failure("handle_requires_login", 403);
  }
  if (typeof image === "string") {
    const selection = await env.DB.prepare(`
      SELECT ${imagesVisible} AS visible, EXISTS (
        SELECT 1 FROM avatar_images WHERE id = ? AND account_id = ? AND state IN ('pending', 'active')
      ) AS owned
    `)
      .bind(image, account.id)
      .first<{ visible: number; owned: number }>();
    if (!selection?.visible) return failure("uploads_paused", 503);
    if (account.state === "guest") return failure("image_requires_login", 403);
    if (!selection.owned) return failure("invalid_avatar");
  }
  const parsed = parseHandle(account.state === "member" ? input.handle : null);
  if ("error" in parsed) {
    return failure(parsed.error === "reserved" ? "reserved_handle" : "invalid_handle");
  }
  const { handle } = parsed;
  const now = Date.now();
  const keepImage = image === undefined;
  // 画像は保存と同じ文で持ち主と状態を確かめ、確かめたあとで退役した画像を選ばない。
  const save = env.DB.prepare(`
    INSERT INTO profiles (account_id, display_name, avatar_preset, handle, updated_at, avatar_image)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6
    WHERE (?4 IS NULL OR EXISTS (
      SELECT 1 FROM handle_history WHERE handle = ?4 AND account_id = ?1
    )) AND (?6 IS NULL OR (${imagesVisible} AND EXISTS (
      SELECT 1 FROM avatar_images WHERE id = ?6 AND account_id = ?1 AND state IN ('pending', 'active')
    )))
    ON CONFLICT(account_id) DO UPDATE SET display_name = excluded.display_name,
      avatar_preset = excluded.avatar_preset, handle = excluded.handle, updated_at = excluded.updated_at,
      avatar_image = CASE WHEN ?7 THEN profiles.avatar_image ELSE excluded.avatar_image END
  `).bind(account.id, name, avatar, handle, now, image ?? null, keepImage ? 1 : 0);
  // 保存の結果から決める。保存が通らなかったときは今の選択のままなので、何も変わらない。
  const images = keepImage
    ? []
    : [
        env.DB.prepare(`
          UPDATE avatar_images SET state = 'active'
          WHERE id = (SELECT avatar_image FROM profiles WHERE account_id = ?1)
            AND account_id = ?1 AND state = 'pending'
        `).bind(account.id),
        env.DB.prepare(`
          UPDATE avatar_images SET state = 'retired', retired_at = ?2
          WHERE account_id = ?1 AND state = 'active'
            AND id <> COALESCE((SELECT avatar_image FROM profiles WHERE account_id = ?1), '')
        `).bind(account.id, now),
      ];
  async function imageHidden() {
    return (
      typeof image === "string" &&
      !(await env.DB.prepare(`SELECT ${imagesVisible} AS visible`).first<number>("visible"))
    );
  }

  if (handle === null) {
    const [saved] = await env.DB.batch([save, ...images]);
    if (!saved?.meta.changes) {
      return (await imageHidden())
        ? failure("uploads_paused", 503)
        : failure("profile_conflict", 409);
    }
  } else {
    const [, saved] = await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO handle_history (handle, account_id, claimed_at)
        SELECT ?1, ?2, ?3
        WHERE NOT EXISTS (SELECT 1 FROM handle_history WHERE handle = ?1)
          AND (?7 IS NULL OR (${imagesVisible} AND EXISTS (
            SELECT 1 FROM avatar_images WHERE id = ?7 AND account_id = ?2 AND state IN ('pending', 'active')
          )))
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
        image ?? null,
      ),
      save,
      ...images,
    ]);
    if (!saved?.meta.changes) {
      if (await imageHidden()) return failure("uploads_paused", 503);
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
  if (!keepImage) {
    waitUntil(
      sweepAvatarImages(env.DB, env.IMAGE_BUCKET, now).catch(() => {
        logError("background_failed", { entry: "avatar_sweep" });
      }),
    );
  }
  const current = account.profile.avatar.kind === "image" ? account.profile.avatar.id : null;
  const chosen = keepImage ? current : image;
  const ref: AvatarRef = chosen
    ? { kind: "image", id: chosen, fallback: avatar }
    : { kind: "preset", id: avatar };
  return Response.json({ profile: { name, avatar: ref, handle, nameSet: true } }, { headers });
};
