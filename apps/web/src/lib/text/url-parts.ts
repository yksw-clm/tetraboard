export type TextUrlPart =
  | { type: "text"; text: string }
  | { type: "link"; href: string; text: string };

// URL に使える ASCII の文字（RFC 3986）。日本語などほかの文字が来たら、そこで URL を切る。
// 「https://example.net/をご覧ください」のように空白なしで文が続いても、文をリンクに含めない。
const httpsPattern = /https:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/g;
const httpPattern = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/g;
const trailing = new Set([".", ",", "!", "?", ":", ";", "'"]);
const closers: Record<string, string> = { ")": "(", "]": "[" };

function count(text: string, char: string): number {
  return text.split(char).length - 1;
}

/** 終わりの句読点と、対になる開きかっこが URL の中にない閉じかっこを除く。 */
function trimUrl(url: string): string {
  let text = url;
  for (;;) {
    const last = text.at(-1)!;
    const opener = closers[last];
    if (trailing.has(last) || (opener && count(text, opener) < count(text, last))) {
      text = text.slice(0, -1);
    } else {
      return text;
    }
  }
}

export function textUrlParts(body: string, { http = false } = {}): TextUrlPart[] {
  const parts: TextUrlPart[] = [];
  let cursor = 0;
  for (const match of body.matchAll(http ? httpPattern : httpsPattern)) {
    const text = trimUrl(match[0]);
    try {
      const { protocol } = new URL(text);
      if (protocol !== "https:" && !(http && protocol === "http:")) continue;
    } catch {
      continue;
    }
    if (match.index > cursor) parts.push({ type: "text", text: body.slice(cursor, match.index) });
    parts.push({ type: "link", href: text, text });
    cursor = match.index + text.length;
  }
  if (cursor < body.length) parts.push({ type: "text", text: body.slice(cursor) });
  return parts;
}
