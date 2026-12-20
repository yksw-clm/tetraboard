const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";

export function newShortId(
  random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = crypto.getRandomValues,
): string {
  const bytes = random.call(crypto, new Uint8Array(10));
  return Array.from(bytes, (byte) => ALPHABET.charAt(byte & 31)).join("");
}

export function isShortId(value: string): boolean {
  return /^[0-9a-hjkmnp-tv-z]{10}$/.test(value);
}
