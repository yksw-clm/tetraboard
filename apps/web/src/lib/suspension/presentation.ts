const date = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  month: "long",
  day: "numeric",
});
const weekday = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", weekday: "short" });
const clock = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
});

export function suspensionUntil(endsAt: number | null) {
  return endsAt === null
    ? "期限なし"
    : `${date.format(endsAt)}（${weekday.format(endsAt)}）${clock.format(endsAt)} まで`;
}
