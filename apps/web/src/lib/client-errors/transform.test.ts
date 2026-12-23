import { gzipSync } from "node:zlib";
import { expect, test } from "vitest";
import script from "virtual:client-errors-script";
import { injectClientErrors } from "./transform";

test("ルートをエスケープし、nonce を持つ印の位置にスクリプトを挿す", () => {
  const html = '<script nonce="nonce">/*tb-client-errors*/</script>';
  expect(injectClientErrors(html, '</script>$&"', "start()")).toBe(
    '<script nonce="nonce">window.__tbRoute="\\u003c/script>$&\\"";start()</script>',
  );
  expect(injectClientErrors(html, null, "start()")).toContain('window.__tbRoute="";');
  expect(injectClientErrors("<head></head>", "/", "start()")).toBe("<head></head>");
});

test("フォームを送った結果のページでは、起動に失敗しても開き直さない印を付ける", () => {
  const html = '<script nonce="nonce">/*tb-client-errors*/</script>';
  expect(injectClientErrors(html, "/", "start()", "HEAD")).not.toContain("__tbNoReload");
  expect(injectClientErrors(html, "/", "start()", "POST")).toBe(
    '<script nonce="nonce">window.__tbRoute="/";window.__tbNoReload=1;start()</script>',
  );
});

test("インラインのスクリプトは ES2017 で gzip 2 KiB 以内", () => {
  expect(script).toMatch(/^\(function\(/);
  expect(script).not.toMatch(/\?\.|\?\?|\bstatic\s*\{|<\/script/i);
  expect(gzipSync(script).byteLength).toBeLessThanOrEqual(2048);
});
