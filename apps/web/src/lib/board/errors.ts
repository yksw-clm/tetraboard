export const boardLinkNote = "リンクは TetraBoard の中の棋譜・大会・ルーム・掲示板だけ貼れます。";
const sendError = "送れませんでした。もう一度お試しください。";

const messages = new Map([
  [
    "invalid_body",
    "本文を 1〜1000 字で書いてください。使えない文字が入っていないか確かめてください。",
  ],
  ["invalid_title", "題を 1〜40 字で書いてください。改行と使えない文字は入れられません。"],
  ["url_not_allowed", boardLinkNote],
  ["account_suspended", "いまは掲示板に書けません。読むことはできます。"],
  ["board_banned", "いまは掲示板に書けません。読むことと、自分の書き込みを消すことはできます。"],
  ["board_closed", "いまは掲示板の書き込みを受け付けていません。読むことはできます。"],
  ["board_topic_limit", "話題を作れるのは 24 時間に 5 つまでです。"],
  ["topic_deleted", "この話題は削除されたため、返信できません。"],
  ["tournament_cancelled", "この大会は中止されたため、書き込めません。"],
  ["topic_closed", "大会が始まると書けるようになります。"],
  ["topic_not_found", "この話題は見つかりませんでした。"],
]);

export function boardError(code?: string, retryAfter?: string | null, field?: "title"): string {
  if (code === "board_limit") {
    const seconds = retryAfter && /^\d+$/.test(retryAfter) ? retryAfter : "30";
    return `続けて書けるのは 30 秒に 1 回までです。${seconds} 秒ほど待ってから送ってください。`;
  }
  if (field === "title" && code === "url_not_allowed") return "題にはリンクを入れられません。";
  return (code && messages.get(code)) || sendError;
}

export function needsBoardLogin(code: string): code is "unauthenticated" | "login_required" {
  return code === "unauthenticated" || code === "login_required";
}
