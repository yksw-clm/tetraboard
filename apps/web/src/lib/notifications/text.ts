import { lobbyGame } from "#lib/lobby/catalog.ts";
import { pointsLabel } from "#lib/tournaments/display.ts";
import type { NotificationItem } from "./types.ts";

const date = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  month: "numeric",
  day: "numeric",
});
const hour = 60 * 60 * 1000;
const day = 24 * hour;

export function notificationTime(createdAt: number, now: number) {
  const minutes = Math.max(0, Math.floor((now - createdAt) / 60_000));
  if (minutes < 60) return `${minutes}分前`;
  const today = Math.floor((now + 9 * hour) / day);
  const itemDay = Math.floor((createdAt + 9 * hour) / day);
  if (itemDay === today) return `${Math.floor(minutes / 60)}時間前`;
  if (itemDay === today - 1) return "昨日";
  return date.format(createdAt);
}

export function notificationText(item: NotificationItem): {
  text: string;
  sub?: string;
  href: string;
} {
  switch (item.kind) {
    case "announcement":
      return { text: item.title, href: `/updates/${encodeURIComponent(item.announcementId)}` };
    case "tournament": {
      const game = lobbyGame(item.gameId)?.name ?? item.gameId;
      const rank = item.rank === 1 ? "優勝" : `${item.rank} 位`;
      return {
        text: `第 ${item.number} 回 ${game}大会 ${rank}${item.tied ? "（同率）" : ""}（${pointsLabel(item.units)} 点）`,
        sub: `参加 ${item.entrants} 人・${item.games} 局`,
        href: `/tournaments/${item.number}`,
      };
    }
    case "reply": {
      const author = `${item.author}さん${item.authors > 1 ? `ほか ${item.authors - 1} 人` : ""}`;
      const count = item.count > 1 && item.authors === 1 ? ` ${item.count} 件` : "";
      return {
        text: `${author}が『${item.title}』に${count}返信しました`,
        ...(item.count > 1 ? { sub: `新しい返信 ${item.count} 件` } : {}),
        href: `/board/${item.topicId}#post-${item.firstSeq}`,
      };
    }
  }
}
