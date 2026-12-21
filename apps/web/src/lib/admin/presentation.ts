import { parseRoomName } from "@tetraboard/realtime-api";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import type { ReportTargetKind } from "#lib/report/reasons.ts";

export const reportStatuses = ["open", "resolved", "dismissed"] as const;
export type ReportStatus = (typeof reportStatuses)[number];
export const statusLabels = { open: "未対応", resolved: "対応済み", dismissed: "却下" };
export const targetLabels: Record<ReportTargetKind, string> = {
  room_name: "ルーム名",
  account: "プレイヤー",
  chat_message: "発言",
};
export const actionLabels = {
  resolve: "対応済みにする",
  dismiss: "却下",
  reset_display_name: "名前を戻す",
  reset_room_name: "ルーム名を戻す",
};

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

export function usersHref(id: string): string {
  return "/admin/users?" + new URLSearchParams({ q: id });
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
