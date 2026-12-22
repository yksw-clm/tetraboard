import { expect, test } from "vitest";
import { withoutTransform } from "./no-transform";

function apply(
  headers: Record<string, string>,
  accept?: string,
  cfAccept?: string,
  compress = true,
) {
  const request = new Request("https://next.tetraboard.net/", {
    headers: accept === undefined ? {} : { "Accept-Encoding": accept },
  });
  if (cfAccept !== undefined) {
    Object.defineProperty(request, "cf", { value: { clientAcceptEncoding: cfAccept } });
  }
  const result = new Headers(headers);
  withoutTransform(request, result, compress);
  return result;
}

test("HTML の応答に no-transform を足し、元の指定は残す", () => {
  const html = { "Content-Type": "text/html; charset=utf-8" };
  expect(apply(html).get("Cache-Control")).toBe("no-transform");
  expect(apply({ ...html, "Cache-Control": "no-store" }).get("Cache-Control")).toBe(
    "no-store, no-transform",
  );
  expect(apply({ ...html, "Cache-Control": "private, no-transform" }).get("Cache-Control")).toBe(
    "private, no-transform",
  );
});

test("HTML でない応答は変えない", () => {
  for (const type of ["application/json", "text/plain", "image/webp"]) {
    const headers = apply({ "Content-Type": type, "Cache-Control": "no-store" }, "gzip, br");
    expect(headers.get("Cache-Control")).toBe("no-store");
    expect(headers.get("Content-Encoding")).toBeNull();
    expect(headers.get("Vary")).toBeNull();
  }
});

test("圧縮は、利用者が受け取れる方式を Worker が選ぶ", () => {
  const html = { "Content-Type": "text/html" };
  expect(apply(html, "gzip, deflate, br").get("Content-Encoding")).toBe("br");
  expect(apply(html, "gzip").get("Content-Encoding")).toBe("gzip");
  expect(apply(html, "br;q=0, gzip").get("Content-Encoding")).toBe("gzip");
  expect(apply(html, "identity").get("Content-Encoding")).toBeNull();
  expect(apply(html).get("Content-Encoding")).toBeNull();
  expect(apply(html, "identity").get("Vary")).toBe("Accept-Encoding");
  // Cloudflare が書き換えた Accept-Encoding より、利用者が送った値を優先する。
  expect(apply(html, "gzip, br", "gzip").get("Content-Encoding")).toBe("gzip");
  // 手元の開発サーバーでは圧縮を頼まない。
  const local = apply(html, "gzip, br", undefined, false);
  expect(local.get("Content-Encoding")).toBeNull();
  expect(local.get("Cache-Control")).toBe("no-transform");
  // 圧縮済みの応答はそのまま通す。
  expect(apply({ ...html, "Content-Encoding": "gzip" }, "br").get("Content-Encoding")).toBe("gzip");
});
