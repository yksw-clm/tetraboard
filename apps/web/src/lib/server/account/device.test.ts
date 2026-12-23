import { expect, test } from "vitest";
import { deviceFromUserAgent } from "./device";

test.each([
  [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1",
    "iphone/safari",
  ],
  [
    "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) FxiOS/137.0 Mobile Safari/605.1.15",
    "ipad/firefox",
  ],
  [
    "Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile Safari/537.36 SamsungBrowser/25.0",
    "android/samsung",
  ],
  ["Mozilla/5.0 (X11; CrOS x86_64) Chrome/131.0 Safari/537.36", "chromeos/chrome"],
  ["Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36 Edg/131.0", "windows/edge"],
  ["Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36 EdgA/131.0", "android/edge"],
  [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) CriOS/131.0 Mobile Safari/604.1 EdgiOS/131.0",
    "iphone/edge",
  ],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15", "mac/safari"],
  ["Mozilla/5.0 (X11; Linux x86_64) Firefox/135.0", "linux/firefox"],
  ["CriOS/131.0", "unknown/chrome"],
  ["iPhone", "iphone/unknown"],
  ["ExampleClient/1", null],
  ["", null],
  [null, null],
])("%s の端末の種類は %s", (ua, expected) => {
  expect(deviceFromUserAgent(ua)).toBe(expected);
});
