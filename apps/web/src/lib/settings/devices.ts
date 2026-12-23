export interface SessionDevice {
  id: string;
  device: string | null;
  lastUsedAt: number;
  createdAt: number;
  current: boolean;
}

export const expiredLoginMessage =
  "時間が切れたか、ログインの状態が変わりました。もう一度お試しください。";

const osLabels = new Map([
  ["iphone", "iPhone"],
  ["ipad", "iPad"],
  ["android", "Android"],
  ["chromeos", "ChromeOS"],
  ["windows", "Windows"],
  ["mac", "Mac"],
  ["linux", "Linux"],
]);

const browserLabels = new Map([
  ["edge", "Edge"],
  ["samsung", "Samsung Internet"],
  ["firefox", "Firefox"],
  ["chrome", "Chrome"],
  ["safari", "Safari"],
]);

export function deviceLabel(device: string | null): string {
  const [os = "", browser = ""] = device?.split("/") ?? [];
  return (
    [osLabels.get(os), browserLabels.get(browser)].filter(Boolean).join("・") ||
    "端末の種類が分かりません"
  );
}

const japanTime = { timeZone: "Asia/Tokyo" } as const;
const year = new Intl.DateTimeFormat("ja-JP", { ...japanTime, year: "numeric" });
const monthDay = new Intl.DateTimeFormat("ja-JP", {
  ...japanTime,
  month: "long",
  day: "numeric",
});
const tokyoDay = (timestamp: number) => Math.floor((timestamp + 9 * 3_600_000) / 86_400_000);

export function deviceDetail(device: SessionDevice, now: number): string {
  const created = device.createdAt;
  const prefix = year.format(created) === year.format(now) ? "" : year.format(created);
  const since = `${prefix}${monthDay.format(created)}から`;
  if (device.current) return `このブラウザ・${since}`;
  const days = tokyoDay(now) - tokyoDay(device.lastUsedAt);
  const used = days <= 0 ? "今日" : days === 1 ? "昨日" : `${days} 日前`;
  return `${used}に使用・${since}`;
}
