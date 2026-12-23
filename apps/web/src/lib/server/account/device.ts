const operatingSystems = [
  [/iPhone/i, "iphone"],
  [/iPad/i, "ipad"],
  [/Android/i, "android"],
  [/CrOS/i, "chromeos"],
  [/Windows/i, "windows"],
  [/Macintosh/i, "mac"],
  [/Linux/i, "linux"],
] as const;

const browsers = [
  [/Edg(?:A|iOS)?\//i, "edge"],
  [/SamsungBrowser/i, "samsung"],
  [/Firefox|FxiOS/i, "firefox"],
  [/Chrome|CriOS/i, "chrome"],
  [/Safari/i, "safari"],
] as const;

export function deviceFromUserAgent(ua: string | null): string | null {
  if (!ua) return null;
  const os = operatingSystems.find(([pattern]) => pattern.test(ua))?.[1];
  const browser = browsers.find(([pattern]) => pattern.test(ua))?.[1];
  return os || browser ? `${os ?? "unknown"}/${browser ?? "unknown"}` : null;
}
