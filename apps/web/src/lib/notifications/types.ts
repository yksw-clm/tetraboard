export type NotificationItem = {
  id: string;
  createdAt: number;
  unread: boolean;
} & (
  | { kind: "announcement"; announcementId: string; title: string }
  | {
      kind: "tournament";
      number: number;
      gameId: string;
      rank: number;
      tied: boolean;
      units: number;
      games: number;
      entrants: number;
    }
  | {
      kind: "reply";
      topicId: number;
      firstSeq: number;
      title: string;
      author: string;
      authors: number;
      count: number;
    }
);

export type NotificationList = { items: NotificationItem[]; through: number | null };

export const notificationSettings = ["announcements", "tournaments", "replies"] as const;
export type NotificationSetting = (typeof notificationSettings)[number];
export type NotificationSettings = Record<NotificationSetting, boolean>;
