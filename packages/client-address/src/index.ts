export function clientAddress(request: Request): string | null {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return null;
  if (!ip.includes(":") || /[^0-9a-f:.]/i.test(ip)) return ip;

  // URL の IPv6 パーサーで、IPv4 埋め込みを含む表記を正規化する。
  const address = URL.parse(`http://[${ip}]/`);
  if (address === null) return ip;

  const [head = "", tail] = address.hostname.slice(1, -1).split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const rest = tail ? tail.split(":") : [];
    groups.push(...Array<string>(8 - groups.length - rest.length).fill("0"), ...rest);
  }
  const [, , , , , , high, low] = groups;
  if (
    groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff" &&
    high !== undefined &&
    low !== undefined
  ) {
    const first = Number.parseInt(high, 16);
    const second = Number.parseInt(low, 16);
    return `${first >>> 8}.${first & 0xff}.${second >>> 8}.${second & 0xff}`;
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}
