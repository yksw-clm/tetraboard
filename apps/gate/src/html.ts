import mark from "../../web/src/lib/assets/brand/tetraboard-mark.svg?raw";
import board from "../../web/src/lib/assets/brand/tetraboard-wordmark-board.svg?raw";
import tetra from "../../web/src/lib/assets/brand/tetraboard-wordmark-tetra.svg?raw";
import tokens from "../../../packages/ui/src/tokens.css?raw";
import type { GateStage } from "./paths.ts";

function token(name: "tetra" | "board"): string {
  const color = new RegExp("--c-logo-" + name + ": (#[a-f0-9]{6});", "i").exec(tokens)?.[1];
  if (!color) throw new Error("Missing logo color in tokens.css: " + name);
  return color;
}

const brand =
  '<div class="brand" role="img" aria-label="TetraBoard">' +
  mark.replace("<svg ", '<svg class="mark" aria-hidden="true" ') +
  '<span class="wordmark" aria-hidden="true">' +
  tetra.replace('fill="#000"', 'fill="' + token("tetra") + '"') +
  board.replace('fill="#000"', 'fill="' + token("board") + '"') +
  "</span></div>";

const style = `
:root{color-scheme:light;font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Hiragino Kaku Gothic ProN","Segoe UI","Noto Sans JP",sans-serif;color:#1c1f1b;background:#f1f4f0}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px 16px}
main{width:100%;max-width:440px;min-width:0;background:#fff;border:1px solid #dde3da;border-radius:12px;box-shadow:0 1px 3px rgb(30 40 30/7%),0 3px 10px rgb(30 40 30/5%);padding:28px 24px;overflow-wrap:anywhere}
.brand{display:flex;align-items:center;gap:10px;margin-bottom:20px}
.mark{width:28px;height:28px}
.wordmark{display:grid;aspect-ratio:485/80;height:16px}
.wordmark svg{grid-area:1/1;display:block;width:100%;height:100%}
h1{font-size:22px;line-height:1.4;margin:0 0 12px}
p{margin:0 0 10px;line-height:1.7;font-size:15px}
.muted{color:#6a7068}
.until{margin:16px 0 20px;padding:10px 12px;border-radius:8px;background:#e2f1df;color:#1f7a3a;font-weight:600;font-size:15px}
.btn{display:block;width:100%;text-align:center;padding:12px;border:0;border-radius:10px;background:#1f7a3a;color:#fff;text-decoration:none;font:inherit;font-size:15px;font-weight:600;cursor:pointer}
.btn:focus-visible,input:focus-visible{outline:2px solid #1f7a3a;outline-offset:2px}
label{display:block;font-size:15px;margin-bottom:6px}
input{display:block;width:100%;margin-bottom:16px;padding:10px;border:1px solid #6a7068;border-radius:8px;font:inherit}
`;

export const htmlHeaders = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

export function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function card(title: string, body: string): string {
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} - TetraBoard</title><style>${style}</style></head><body><main>${brand}<h1>${title}</h1>${body}</main></body></html>`;
}

export function rejectionMessage(stage: GateStage): string {
  return stage === "maintenance"
    ? "ただいまメンテナンス中です。"
    : "新しい TetraBoard への切り替えのため、この操作を止めています。";
}

export function unavailablePage(stage: GateStage, until: string | undefined): string {
  const estimate = until ? `<p class="until">終わる見込み: ${escapeHtml(until)}</p>` : "";
  return stage === "maintenance"
    ? card(
        "ただいまメンテナンス中です",
        "<p>TetraBoard は、いまメンテナンスのため止めています。</p>" +
          '<p class="muted">終わりしだい、いつもどおり遊べるようになります。</p>' +
          '<p class="muted">ご不便をおかけして、すみません。</p>' +
          estimate +
          '<a class="btn" href="">もう一度読み込む</a>',
      )
    : card(
        "いまは見るだけの時間です",
        "<p>新しい TetraBoard への切り替えのため、ログインや対局などの操作を止めています。</p>" +
          '<p class="muted">戦績、棋譜、ランキング、掲示板は、いつもどおり見られます。</p>' +
          '<p class="muted">切り替えが終わると、同じアドレスで新しい TetraBoard が開きます。</p>' +
          estimate +
          '<a class="btn" href="/">トップへ戻る</a>',
      );
}

export function ownerPage(failed: boolean): string {
  return card(
    "切り替え前の確認",
    (failed ? '<p role="alert">合言葉を確認できませんでした。</p>' : "") +
      '<form method="post" action="/_gate/owner" autocomplete="off"><label for="key">合言葉</label>' +
      '<input id="key" name="key" type="password" autocomplete="off" required>' +
      '<button class="btn" type="submit">新版を開く</button></form>',
  );
}

export function leavePage(): string {
  return card(
    "切り替え前の確認を終える",
    '<form method="post" action="/_gate/owner/leave"><button class="btn" type="submit">確認を終える</button></form>',
  );
}
