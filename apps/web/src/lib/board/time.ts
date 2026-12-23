const zone = "Asia/Tokyo";
const day = 86_400_000;
const tokyoOffset = 9 * 3_600_000;
const clock = new Intl.DateTimeFormat("ja-JP", {
  timeZone: zone,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const date = new Intl.DateTimeFormat("ja-JP", {
  timeZone: zone,
  month: "long",
  day: "numeric",
});
const fullDate = new Intl.DateTimeFormat("ja-JP", {
  timeZone: zone,
  year: "numeric",
  month: "long",
  day: "numeric",
});
const weekday = new Intl.DateTimeFormat("ja-JP", { timeZone: zone, weekday: "short" });

export const boardClock = (time: number) => clock.format(time);
export const boardDate = (time: number) => date.format(time);
export const boardWeekday = (time: number) => weekday.format(time);
const calendarDay = (time: number) => Math.floor((time + tokyoOffset) / day);
const calendarYear = (time: number) => new Date(time + tokyoOffset).getUTCFullYear();

export function boardTime(time: number, now: number): string {
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) return "たった今";
  if (minutes < 60) return `${minutes}分前`;
  const days = calendarDay(now) - calendarDay(time);
  if (days === 0) return `${Math.floor(minutes / 60)}時間前`;
  if (days === 1) return `昨日 ${boardClock(time)}`;
  return (calendarYear(time) === calendarYear(now) ? date : fullDate).format(time);
}

export function boardAbsoluteTime(time: number, now: number): string {
  return `${(calendarYear(time) === calendarYear(now) ? date : fullDate).format(time)} ${boardClock(time)}`;
}
