import { parseMultilineText, parsePlainText, textLooksLikeUrl } from "@tetraboard/realtime-api";
import { isShortId } from "@tetraboard/short-id";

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

export function hasDisallowedUrl(body: string, origin: string): boolean {
  // 空白や文章のかっこで区切られた URL だけを取り除く。
  const remainder = body.replace(/https?:\/\/[^\s<>"'()。、！？「」『』（）]+/g, (candidate) =>
    allowedUrl(candidate, origin) ? " " : candidate,
  );
  return textLooksLikeUrl(remainder);
}
