import { readBody } from "./body.ts";
import { escapeHtml } from "./html.ts";

const messages = {
  stage1:
    "切り替えの準備のため、新しいルームの作成、ルームへの参加、レート戦、ログイン、退会を止めています。進行中の対局は続けられます。",
  stage2:
    "いまは見るだけの時間です。新しい TetraBoard への切り替えが終わるまで、ログインや対局はできません。",
};

// 帯の書き換えに失敗しても送信前に元の応答へ戻せるよう、小さい HTML だけを書き換える。
const rewriteLimit = 1024 * 1024;

// 旧版（f282d2d8）のルーム、練習、棋譜の画面は、外枠の高さを画面ぴったり（h-dvh）にして
// はみ出しを隠す（RoomViewShell.tsx、PracticeRoomShell.tsx、SavedMatchReplayView.tsx）。
// 帯を足すと盤と操作の下が画面の外に出るので、これらには足さない。
const fullScreenPages = [
  /^\/rooms(?:\/|$)/,
  /^\/games\/[^/]+\/practice\/?$/,
  /^\/(?:account\/)?matches\/[^/]+\/?$/,
];

export function isFullScreenPage(path: string): boolean {
  return fullScreenPages.some((pattern) => pattern.test(path));
}

export async function addBanner(
  request: Request,
  response: Response,
  stage: keyof typeof messages,
  until: string | undefined,
): Promise<Response> {
  if (
    request.method !== "GET" ||
    isFullScreenPage(new URL(request.url).pathname) ||
    response.status !== 200 ||
    !response.body ||
    !/^text\/html(?:\s*;|$)/i.test(response.headers.get("Content-Type") ?? "") ||
    response.headers.has("Content-Security-Policy") ||
    response.headers.has("Content-Encoding") ||
    Number(response.headers.get("Content-Length")) > rewriteLimit
  ) {
    return response;
  }

  const estimate = until ? `<br>終わる見込み: ${escapeHtml(until)}` : "";
  const banner =
    '<aside aria-label="切り替えのお知らせ" style="box-sizing:border-box;width:100%;margin:0;padding:10px 16px;border-bottom:1px solid #dde3da;background:#e2f1df;color:#1c1f1b;text-align:center;font:600 15px/1.7 system-ui,sans-serif;overflow-wrap:anywhere">' +
    messages[stage] +
    estimate +
    "</aside>";

  let csp = false;
  let inserted = false;
  try {
    const rewritten = new HTMLRewriter()
      .on("head meta[http-equiv]", {
        element(meta) {
          const value = meta.getAttribute("http-equiv")?.trim().toLowerCase();
          // HTMLRewriter の属性値では文字参照が展開されないため、その場合も元の HTML を送る。
          if (value === "content-security-policy" || value?.includes("&")) csp = true;
        },
      })
      .on("body", {
        element(body) {
          if (!csp && !inserted) {
            body.prepend(banner, { html: true });
            inserted = true;
          }
        },
      })
      .transform(response.clone());
    const bytes = await readBody(rewritten.body, rewriteLimit);
    if (!bytes || !inserted || csp) return response;

    const next = new Response(bytes, response);
    // 長さと検証子は元の表現に対する値なので、帯を付けたときだけ外す。
    next.headers.delete("Content-Length");
    next.headers.delete("ETag");
    next.headers.delete("Last-Modified");
    // 帯は切り替えの間だけのものなので、ブラウザに残さない。
    next.headers.set("Cache-Control", "no-store");
    void response.body.cancel().catch(() => {});
    return next;
  } catch {
    return response;
  }
}
