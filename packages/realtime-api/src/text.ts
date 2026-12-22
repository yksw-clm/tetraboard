export const GRAPHEME_MAX_UNITS = 24;
export const GRAPHEME_MAX_MARKS = 6;

const graphemes = new Intl.Segmenter("ja", { granularity: "grapheme" });
const variationSelector = /[\uFE00-\uFE0F\u{E0100}-\u{E01EF}\u180B-\u180D\u180F]/u;
const invisible = /[\p{Default_Ignorable_Code_Point}\p{Cf}]/u;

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

function allowsGrapheme(segment: string, atEnd: boolean): boolean {
  if (segment.length > GRAPHEME_MAX_UNITS) return false;
  let marks = 0;
  let offset = 0;
  for (const character of segment) {
    const selector = variationSelector.test(character);
    if (!selector && /\p{M}/u.test(character) && ++marks > GRAPHEME_MAX_MARKS) return false;
    if (invisible.test(character)) {
      const allowed =
        (selector && offset > 0) ||
        (character === "\u200D" && /\p{Extended_Pictographic}/u.test(segment)) ||
        (/[\u{E0020}-\u{E007F}]/u.test(character) && segment.startsWith("\u{1F3F4}")) ||
        (character === "\u200C" && offset > 0 && !(atEnd && offset + 1 === segment.length));
      if (!allowed) return false;
    }
    offset += character.length;
  }
  return true;
}

function containsUrl(text: string): boolean {
  return /http|www\.|[a-z0-9]\.[a-z]{2,}/i.test(text);
}

export function parsePlainText(input: unknown, maxGraphemes: number): string | null {
  // トリムで消える制御文字と U+FEFF も先に確かめる。
  if (typeof input !== "string" || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\uFEFF]/u.test(input)) return null;
  const text = input.trim();
  if (text === "") return null;

  let length = 0;
  for (const { segment, index } of graphemes.segment(text)) {
    if (
      ++length > maxGraphemes ||
      !allowsGrapheme(segment, index + segment.length === text.length)
    ) {
      return null;
    }
  }
  return containsUrl(textSkeleton(text)) ? null : text;
}
