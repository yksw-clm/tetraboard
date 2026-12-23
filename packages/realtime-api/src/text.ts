export const GRAPHEME_MAX_UNITS = 24;
export const GRAPHEME_MAX_MARKS = 6;

const graphemes = new Intl.Segmenter("ja", { granularity: "grapheme" });
const variationSelector = /[\uFE00-\uFE0F\u{E0100}-\u{E01EF}\u180B-\u180D\u180F]/u;
const invisible = /[\p{Default_Ignorable_Code_Point}\p{Cf}]/u;
// 字を結ぶ記号（Unicode の Canonical_Combining_Class が 9 の字）。Unicode 17.0 の一覧。
const virama =
  /[\u{94D}\u{9CD}\u{A4D}\u{ACD}\u{B4D}\u{BCD}\u{C4D}\u{CCD}\u{D3B}-\u{D3C}\u{D4D}\u{DCA}\u{E3A}\u{EBA}\u{F84}\u{1039}-\u{103A}\u{1714}-\u{1715}\u{1734}\u{17D2}\u{1A60}\u{1B44}\u{1BAA}-\u{1BAB}\u{1BF2}-\u{1BF3}\u{2D7F}\u{A806}\u{A82C}\u{A8C4}\u{A953}\u{A9C0}\u{AAF6}\u{ABED}\u{10A3F}\u{11046}\u{11070}\u{1107F}\u{110B9}\u{11133}-\u{11134}\u{111C0}\u{11235}\u{112EA}\u{1134D}\u{113CE}-\u{113D0}\u{11442}\u{114C2}\u{115BF}\u{1163F}\u{116B6}\u{1172B}\u{11839}\u{1193D}-\u{1193E}\u{119E0}\u{11A34}\u{11A47}\u{11A99}\u{11C3F}\u{11D44}-\u{11D45}\u{11D97}\u{11F41}-\u{11F42}\u{1612F}]/u;

export function textSkeleton(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .trim();
}

export function graphemeLength(text: string): number {
  let length = 0;
  for (const _ of graphemes.segment(text.trim())) length++;
  return length;
}

function allowsGrapheme(segment: string): boolean {
  if (segment.length > GRAPHEME_MAX_UNITS) return false;
  const characters = Array.from(segment);
  let marks = 0;
  for (const [index, character] of characters.entries()) {
    const selector = variationSelector.test(character);
    if (!selector && /\p{M}/u.test(character) && ++marks > GRAPHEME_MAX_MARKS) return false;
    if (!invisible.test(character)) continue;
    const attached = index > 0;
    const besideVirama =
      virama.test(characters[index - 1] ?? "") || virama.test(characters[index + 1] ?? "");
    const allowed =
      (selector && attached) ||
      (character === "\u200D" &&
        (/\p{Extended_Pictographic}/u.test(segment) || (attached && besideVirama))) ||
      (/[\u{E0020}-\u{E007F}]/u.test(character) && segment.startsWith("\u{1F3F4}")) ||
      (character === "\u200C" && attached);
    if (!allowed) return false;
  }
  return true;
}

export function textLooksLikeUrl(text: string): boolean {
  return /http|www\.|[a-z0-9]\.[a-z]{2,}/i.test(textSkeleton(text));
}

function parseText(input: string, maxGraphemes: number, multiline: boolean): string | null {
  // トリムで消える制御文字と U+FEFF も先に確かめる。
  const checked = multiline ? input.replaceAll("\n", "") : input;
  if (/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\uFEFF]/u.test(checked)) return null;
  const trimmed = input.trim();
  const text = multiline ? trimmed.replace(/\n{3,}/g, "\n\n") : trimmed;
  if (text === "") return null;

  let length = 0;
  for (const { segment } of graphemes.segment(text)) {
    if (++length > maxGraphemes || !allowsGrapheme(segment)) return null;
  }
  return text;
}

export function parsePlainText(input: unknown, maxGraphemes: number): string | null {
  const text = typeof input === "string" ? parseText(input, maxGraphemes, false) : null;
  return text === null || textLooksLikeUrl(text) ? null : text;
}

export function parseMultilineText(input: unknown, maxGraphemes: number): string | null {
  return typeof input === "string"
    ? parseText(input.replace(/\r\n?/g, "\n"), maxGraphemes, true)
    : null;
}
