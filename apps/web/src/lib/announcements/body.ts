type AnnouncementBodyPart =
  | { type: "text"; text: string }
  | { type: "link"; href: string; text: string };

export function announcementBodyParts(body: string): AnnouncementBodyPart[] {
  const parts: AnnouncementBodyPart[] = [];
  let cursor = 0;
  for (const match of body.matchAll(/https:\/\/[^\s]+/g)) {
    const text = match[0].replace(/[\p{Pe}\p{Pf}.,。、!！?？:：;；]+$/u, "");
    if (text === "https://") continue;
    try {
      if (new URL(text).protocol !== "https:") continue;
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
