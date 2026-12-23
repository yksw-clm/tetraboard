import { parseRoomName } from "@tetraboard/realtime-api";

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

export function defaultRoomName(playerName: string, gameName: string): string {
  const name = `${playerName}の部屋`;
  const parsed = parseRoomName(name);
  if (parsed !== null) return parsed;
  if (Array.from(segmenter.segment(name.trim())).length > 20) {
    const segments = segmenter.segment(playerName);
    const shortName = Array.from(segments, ({ segment }) => segment)
      .slice(0, 17)
      .join("");
    const short = parseRoomName(`${shortName}の部屋`);
    if (short !== null) return short;
  }
  return parseRoomName(`${gameName}の部屋`) ?? "ルーム";
}

export function isBlankRoomName(name: unknown): boolean {
  return name === undefined || (typeof name === "string" && name.trim() === "");
}

export function validRoomName(name: string, { allowBlank = true } = {}): boolean {
  return (allowBlank && isBlankRoomName(name)) || parseRoomName(name) !== null;
}
