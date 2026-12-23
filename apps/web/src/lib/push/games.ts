export const pushGameIds = ["four-shogi", "four-reversi"] as const;
export type PushGameId = (typeof pushGameIds)[number];
export type PushGames = Record<PushGameId, boolean>;

export const noPushGames: PushGames = { "four-shogi": false, "four-reversi": false };

export const pushGameLabels = {
  "four-shogi": { name: "四人将棋", day: "土曜" },
  "four-reversi": { name: "四人リバーシ", day: "日曜" },
};
