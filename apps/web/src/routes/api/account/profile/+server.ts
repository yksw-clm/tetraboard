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
import { avatarKind, coverKind, imageIdPattern, type ImageKind } from "#lib/images/kinds.ts";
import { isPremium, premiumUntilSql } from "#lib/server/premium/entitlement.ts";
import { imagesVisible } from "#lib/server/images/switch.ts";
import { sweepImages } from "#lib/server/images/sweep.ts";
import { readHandleClaims } from "#lib/server/profile/handle-quota.ts";
import { readBody } from "#lib/server/read-body.ts";
import type { RequestHandler } from "./$types";

const headers = { "Cache-Control": "no-store" };

// 省けば今の画像を残し、null なら外し、ID ならその画像を選ぶ。
function parseImage(value: unknown): string | null | undefined | false {
  if (value === undefined || value === null) return value;
  return typeof value === "string" && imageIdPattern.test(value) ? value.toLowerCase() : false;
}

function failure(code: string, status = 400) {
  return Response.json({ error: { code } }, { status, headers });
}

function ownedImage(kind: ImageKind, image: string, account: string) {
  return `EXISTS (SELECT 1 FROM ${kind.table}
    WHERE id = ${image} AND account_id = ${account} AND state IN ('pending', 'active'))`;
}

function canSelect(kind: ImageKind, image: string, account: string, now: string) {
  const premium = kind.requiresPremium ? `AND ${premiumUntilSql(account)} > ${now}` : "";
  return `(${image} IS NULL OR (${imagesVisible} AND ${ownedImage(kind, image, account)} ${premium}))`;
}

// 保存後のプロフィールをもとに画像の状態を揃える。
function updateImageStates(kind: ImageKind, account: string, now: number) {
  const selected = `(SELECT ${kind.column} FROM profiles WHERE account_id = ?1)`;
  return [
    env.DB.prepare(`
      UPDATE ${kind.table} SET state = 'active'
      WHERE id = ${selected} AND account_id = ?1 AND state = 'pending'
    `).bind(account),
    env.DB.prepare(`
      UPDATE ${kind.table} SET state = 'retired', retired_at = ?2
      WHERE account_id = ?1 AND state = 'active' AND id <> COALESCE(${selected}, '')
    `).bind(account, now),
  ];
}

export const PUT: RequestHandler = async ({ locals, request, url }) => {
  if (!allowsOrigin(request, url)) return failure("forbidden", 403);
  if (locals.session?.suspension) return failure("account_suspended", 403);
  const account = await getAccount(env.DB, locals.session);
  if (account.state === "none") return failure("unauthorized", 401);
  const accountId = account.id;
  const { success } = await env.PROFILE_RATE_LIMITER.limit({ key: `profile:${accountId}` });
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
  const cover = parseImage(input.cover);
  if (cover === false) return failure("invalid_cover");
  const selections = [
    { kind: avatarKind, id: image, invalid: "invalid_avatar" },
    { kind: coverKind, id: cover, invalid: "invalid_cover" },
  ];
  if (account.state === "guest" && Object.hasOwn(input, "handle")) {
    return failure("handle_requires_login", 403);
  }
  for (const { kind, id, invalid } of selections) {
    if (typeof id !== "string") continue;
    const selection = await env.DB.prepare(`
      SELECT ${imagesVisible} AS visible, ${ownedImage(kind, "?1", "?2")} AS owned,
        ${kind.requiresPremium ? premiumUntilSql("?2") : "NULL"} AS premium_until
    `)
      .bind(id, accountId)
      .first<{ visible: number; owned: number; premium_until: number | null }>();
    if (!selection?.visible) return failure("uploads_paused", 503);
    if (account.state === "guest") return failure("image_requires_login", 403);
    if (kind.requiresPremium && !isPremium(selection.premium_until, Date.now())) {
      return failure("premium_required", 403);
    }
    if (!selection.owned) return failure(invalid);
  }
  const parsed = parseHandle(account.state === "member" ? input.handle : null);
  if ("error" in parsed) {
    return failure(parsed.error === "reserved" ? "reserved_handle" : "invalid_handle");
  }
  const { handle } = parsed;
  const now = Date.now();
  const keepImage = image === undefined;
  const keepCover = cover === undefined;
  // プロフィールの保存と同じ文で、選ぶ画像の持ち主・状態と Premium を確かめる。
  const save = env.DB.prepare(`
    INSERT INTO profiles (account_id, display_name, avatar_preset, handle, updated_at, avatar_image, cover_image)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?8
    WHERE (?4 IS NULL OR EXISTS (
      SELECT 1 FROM handle_history WHERE handle = ?4 AND account_id = ?1
    )) AND ${canSelect(avatarKind, "?6", "?1", "?5")}
       AND ${canSelect(coverKind, "?8", "?1", "?5")}
    ON CONFLICT(account_id) DO UPDATE SET display_name = excluded.display_name,
      avatar_preset = excluded.avatar_preset, handle = excluded.handle, updated_at = excluded.updated_at,
      avatar_image = CASE WHEN ?7 THEN profiles.avatar_image ELSE excluded.avatar_image END,
      cover_image = CASE WHEN ?9 THEN profiles.cover_image ELSE excluded.cover_image END
  `).bind(
    accountId,
    name,
    avatar,
    handle,
    now,
    image ?? null,
    Number(keepImage),
    cover ?? null,
    Number(keepCover),
  );
  const changedKinds = selections.filter(({ id }) => id !== undefined).map(({ kind }) => kind);
  const images = changedKinds.flatMap((kind) => updateImageStates(kind, accountId, now));

  async function selectionFailure() {
    if (typeof image !== "string" && typeof cover !== "string") return;
    const status = await env.DB.prepare(`
      SELECT ${imagesVisible} AS visible,
        ${typeof cover === "string" ? premiumUntilSql("?1") : "NULL"} AS premium_until
    `)
      .bind(...(typeof cover === "string" ? [accountId] : []))
      .first<{ visible: number; premium_until: number | null }>();
    if (!status?.visible) return failure("uploads_paused", 503);
    if (typeof cover === "string" && !isPremium(status.premium_until, Date.now())) {
      return failure("premium_required", 403);
    }
  }

  if (handle === null) {
    const [saved] = await env.DB.batch([save, ...images]);
    if (!saved?.meta.changes) {
      return (await selectionFailure()) ?? failure("profile_conflict", 409);
    }
  } else {
    const [, saved] = await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO handle_history (handle, account_id, claimed_at)
        SELECT ?1, ?2, ?3
        WHERE NOT EXISTS (SELECT 1 FROM handle_history WHERE handle = ?1)
          AND ${canSelect(avatarKind, "?7", "?2", "?3")}
          AND ${canSelect(coverKind, "?8", "?2", "?3")}
          AND (
            SELECT COUNT(*) < ?4 AND COUNT(*) FILTER (WHERE claimed_at > ?5) < ?6
            FROM handle_history WHERE account_id = ?2
          )
      `).bind(
        handle,
        accountId,
        now,
        HANDLE_TOTAL_LIMIT,
        now - HANDLE_WINDOW_MS,
        HANDLE_WINDOW_LIMIT,
        image ?? null,
        cover ?? null,
      ),
      save,
      ...images,
    ]);
    if (!saved?.meta.changes) {
      const blocked = await selectionFailure();
      if (blocked) return blocked;
      const claims = await readHandleClaims(env.DB, accountId, handle);
      if (claims.some(({ account_id }) => account_id !== accountId)) {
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
  for (const kind of changedKinds) {
    waitUntil(
      sweepImages(kind, env.DB, env.IMAGE_BUCKET, now).catch(() => {
        logError("background_failed", { entry: `${kind.name}_sweep` });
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
