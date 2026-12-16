import { expect, test } from "vitest";
import { clientAddress } from "../src/index.ts";

test.each([
  ["203.0.113.5", "203.0.113.5"],
  ["2001:db8::1", "2001:db8:0:0::/64"],
  ["2001:0db8:0000:0000:ffff::2", "2001:db8:0:0::/64"],
  ["2001:DB8::1", "2001:db8:0:0::/64"],
  ["2001:db8:0:1::1", "2001:db8:0:1::/64"],
  ["1.2.3.4", "1.2.3.4"],
  ["::ffff:1.2.3.4", "1.2.3.4"],
  ["::ffff:102:304", "1.2.3.4"],
  ["::ffff:1.2.3.5", "1.2.3.5"],
  ["2001:::db8", "2001:::db8"],
  ["", null],
  [undefined, null],
])("接続元 %s を %s に正規化する", (ip, expected) => {
  const headers = new Headers();
  if (ip !== undefined) headers.set("CF-Connecting-IP", ip);
  expect(clientAddress(new Request("https://example.com", { headers }))).toBe(expected);
});
