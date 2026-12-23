import { parseMultilineText, parsePlainText, textLooksLikeUrl } from "@tetraboard/realtime-api";
import { isShortId } from "@tetraboard/short-id";
import { textUrlParts, type TextUrlPart } from "#lib/text/url-parts.ts";

export const BOARD_TITLE_MAX = 40;
export const BOARD_BODY_MAX = 1000;
export const BOARD_PREVIEW_MAX = 200;

export const parseBoardTitle = (input: unknown) => parsePlainText(input, BOARD_TITLE_MAX);
export const parseBoardBody = (input: unknown) => parseMultilineText(input, BOARD_BODY_MAX);

function allowedUrl(candidate: string, origin: string): boolean {
  const parts = /^(https?:\/\/[^/]+)(\/[^?#]*)(\?[^#]*)?$/.exec(candidate);
  if (!parts || (parts[1] !== "https://tetraboard.net" && parts[1] !== origin)) return false;
  const [, , path, query] = parts;
  const route = /^\/(matches|tournaments|rooms|board)\/([^/]+)$/.exec(path ?? "");
  if (!route) return false;
  const id = route[2]!;
  if (route[1] === "matches") {
    return isShortId(id) && (query === undefined || /^\?step=[0-9]+$/.test(query));
  }
  if (route[1] === "rooms") {
    return (
      isShortId(id) &&
      (query === undefined || /^\?(?:watch=1|invite=[A-Za-z0-9_%~-]+(?:&watch=1)?)$/.test(query))
    );
  }
  return /^[1-9][0-9]*$/.test(id) && query === undefined;
}

export function boardBodyParts(body: string, origin: string): TextUrlPart[] {
  const parts: TextUrlPart[] = [];
  for (const part of textUrlParts(body, { http: true })) {
    if (part.type === "link" && allowedUrl(part.href, origin)) {
      parts.push(part);
      continue;
    }
    const previous = parts.at(-1);
    if (previous?.type === "text") previous.text += part.text;
    else parts.push({ type: "text", text: part.text });
  }
  return parts;
}

export function hasDisallowedUrl(body: string, origin: string): boolean {
  return boardBodyParts(body, origin).some(
    (part) => part.type === "text" && textLooksLikeUrl(part.text),
  );
}
