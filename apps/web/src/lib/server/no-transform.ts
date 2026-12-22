// HTML の応答に Cache-Control の no-transform を付け、Cloudflare が途中で中身を書き換えないようにする（ADR 0110）。
// - 止めたいのは Web Analytics の自動の埋め込み。CSP の nonce を読んで付けてくるので、CSP では止まらない。
// - no-transform を付けると、Cloudflare は圧縮もしない。代わりに Worker が Content-Encoding を付け、
//   ランタイムに圧縮させる（encodeBody の既定の automatic）。
// - 手元の開発サーバーは、圧縮した本文を Node の側で戻し、Content-Encoding だけを残してしまう。
//   そのため、圧縮はデプロイした Worker（compress が true）でだけ頼む。
// - 本文のない応答（HEAD、204、304）には Content-Encoding を付けない。
export function withoutTransform(request: Request, headers: Headers, compress: boolean): void {
  const type = headers.get("Content-Type") ?? "";
  if (!type.toLowerCase().startsWith("text/html")) return;

  const cacheControl = headers.get("Cache-Control");
  if (!cacheControl) headers.set("Cache-Control", "no-transform");
  else if (!/(^|,)\s*no-transform\s*(,|$)/i.test(cacheControl)) {
    headers.set("Cache-Control", `${cacheControl}, no-transform`);
  }

  if (!compress || headers.has("Content-Encoding")) return;
  const encoding = preferredEncoding(clientAcceptEncoding(request));
  headers.append("Vary", "Accept-Encoding");
  if (encoding) headers.set("Content-Encoding", encoding);
}

// Cloudflare は Worker に渡す前に Accept-Encoding を書き換えるので、利用者が送った値は cf から読む。
function clientAcceptEncoding(request: Request): string {
  const cf = (request as { cf?: { clientAcceptEncoding?: unknown } }).cf;
  const value = cf?.clientAcceptEncoding;
  return typeof value === "string" ? value : (request.headers.get("Accept-Encoding") ?? "");
}

function preferredEncoding(accept: string): "br" | "gzip" | null {
  const accepted = new Set<string>();
  for (const part of accept.split(",")) {
    const [name = "", ...params] = part.trim().toLowerCase().split(";");
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    if (q !== undefined && Number(q.slice(2)) === 0) continue;
    if (name) accepted.add(name);
  }
  if (accepted.has("br")) return "br";
  if (accepted.has("gzip")) return "gzip";
  return null;
}
