import { suspensionReasons, type Suspension } from "#lib/suspension/options.ts";
import { parseRoomName } from "@tetraboard/realtime-api";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import type { ReportTargetKind } from "#lib/report/reasons.ts";

export const reportStatuses = ["open", "resolved", "dismissed"] as const;
export type ReportStatus = (typeof reportStatuses)[number];
export const statusLabels = { open: "未対応", resolved: "対応済み", dismissed: "却下" };
export const targetLabels: Record<ReportTargetKind, string> = {
  room_name: "ルーム名",
  account: "プレイヤー",
  board_post: "書き込み",
  chat_message: "発言",
};
export const actionLabels = {
  resolve: "対応済みにする",
  dismiss: "却下",
  reset_display_name: "名前を戻す",
  reset_profile_message: "ひとことを消す",
  reset_avatar_image: "アイコンを戻す",
  reset_cover_image: "カバー画像を外す",
  set_image_switch: "画像の全体設定を切り替える",
  reset_room_name: "ルーム名を戻す",
  suspend: "利用を止める",
  hide_chat_message: "発言を伏せる",
  unhide_chat_message: "伏せるのをやめる",
  delete_board_post: "書き込みを消す",
  board_ban: "掲示板の投稿を止める",
  board_unban: "掲示板の投稿の停止を解除する",
  set_board_switch: "掲示板の受付を切り替える",
  unsuspend: "利用停止を解除する",
  create_tournament: "特別な回を足す",
  cancel_tournament: "大会を中止",
};

const storedTextMax = 100;

/** 見えない文字を `<U+XXXX>` にして、管理画面に出せる長さに切る。 */
export function revealStoredText(name: string | null): string | null {
  if (name === null) return null;
  const characters = Array.from(name);
  const shown = characters
    .slice(0, storedTextMax)
    .map((character) =>
      /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(character)
        ? `<U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`
        : character,
    )
    .join("");
  return characters.length > storedTextMax ? shown + "…" : shown;
}

export function profileMessageActionDetail(detail: string | null): string | null {
  if (!detail) return null;
  const { message } = JSON.parse(detail) as { message: string | null };
  return revealStoredText(message ?? null) ?? "（なし）";
}

const time = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const fullTime = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export function adminTime(at: number, includeYear = false): string {
  return (includeYear ? fullTime : time).format(at);
}

export const userTabs = {
  matches: "対局",
  received: "受けた通報",
  actions: "対応の記録",
  sent: "送った通報",
};
export type UserTab = keyof typeof userTabs;

export function usersHref(id: string, from?: string): string {
  return (
    "/admin/users/" + encodeURIComponent(id) + (from ? "?" + new URLSearchParams({ from }) : "")
  );
}

export function userSearchHref(q?: string): string {
  return q ? "/admin/users?" + new URLSearchParams({ q }) : "/admin/users";
}

const date = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const clock = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function adminDate(at: number): string {
  return date.format(at);
}

export function adminClock(at: number): string {
  return clock.format(at);
}

export function reportsHref(status: ReportStatus, kind?: ReportTargetKind, id?: string): string {
  const params = new URLSearchParams({ status });
  if (kind && id) params.set("target", `${kind}:${id}`);
  return "/admin/reports?" + params;
}

export function gameName(gameId: string): string {
  return lobbyGame(gameId)?.name ?? gameId;
}

export function resetName(gameId: string): string {
  const game = lobbyGame(gameId);
  return (game && parseRoomName(`${game.name}の部屋`)) || "ルーム";
}

export function suspensionActionDetail(detail: string | null): string | null {
  if (!detail) return null;
  try {
    const { reason, endsAt, changed } = JSON.parse(detail) as Suspension & { changed?: boolean };
    if (!Object.hasOwn(suspensionReasons, reason)) return null;
    return (
      (changed ? "期間を変更・" : "") +
      suspensionReasons[reason] +
      "・" +
      (endsAt === null ? "期限なし" : adminTime(endsAt, true) + " まで")
    );
  } catch {
    return null;
  }
}

export function boardBanActionDetail(detail: string | null): string | null {
  if (!detail) return null;
  const { endsAt, changed } = JSON.parse(detail) as { endsAt: number | null; changed?: boolean };
  return (
    (changed ? "期間を変更・" : "") +
    (endsAt === null ? "期限なし" : adminTime(endsAt, true) + " まで")
  );
}
