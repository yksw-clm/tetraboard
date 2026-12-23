import { textUrlParts } from "#lib/text/url-parts.ts";

export function announcementBodyParts(body: string) {
  return textUrlParts(body);
}
