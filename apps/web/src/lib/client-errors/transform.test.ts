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

test("インラインのスクリプトは ES2017 で gzip 2 KiB 以内", () => {
  expect(script).toMatch(/^\(function\(/);
  expect(script).not.toMatch(/\?\.|\?\?|\bstatic\s*\{|<\/script/i);
  expect(gzipSync(script).byteLength).toBeLessThanOrEqual(2048);
});
