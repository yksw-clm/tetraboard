import { avatarKind, type ImageFormat } from "./kinds.ts";

export type { ImageFormat } from "./kinds.ts";
type Size = { width: number; height: number };

function tag(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function checkWebp(view: DataView, size: Size | null): boolean {
  if (view.getUint32(4, true) !== view.byteLength - 8 || tag(view, 8) !== "WEBP") return false;

  let image = false;
  let extended = false;
  let alpha = false;
  let offset = 12;
  while (offset + 8 <= view.byteLength) {
    const kind = tag(view, offset);
    const length = view.getUint32(offset + 4, true);
    const data = offset + 8;
    offset = data + length + (length % 2);
    if (offset > view.byteLength) return false;

    switch (kind) {
      case "VP8X":
        if (extended || data !== 20 || length !== 10 || view.getUint8(data) & 0x2e) return false;
        if (
          size &&
          ((view.getUint32(data + 3, true) >>> 8) + 1 !== size.width ||
            (view.getUint32(data + 6, true) >>> 8) + 1 !== size.height)
        )
          return false;
        extended = true;
        break;
      case "ALPH":
        if (!extended || alpha || image || length < 1) return false;
        alpha = true;
        break;
      case "VP8 ":
        if (image || length < 10 || view.getUint8(data) & 1) return false;
        if (view.getUint8(data + 3) !== 0x9d || view.getUint16(data + 4) !== 0x012a) return false;
        if (
          size &&
          ((view.getUint16(data + 6, true) & 0x3fff) !== size.width ||
            (view.getUint16(data + 8, true) & 0x3fff) !== size.height)
        )
          return false;
        image = true;
        break;
      case "VP8L": {
        if (image || alpha || length < 5 || view.getUint8(data) !== 0x2f) return false;
        const bits = view.getUint32(data + 1, true);
        if (
          bits >>> 29 ||
          (size &&
            ((bits & 0x3fff) + 1 !== size.width || ((bits >>> 14) & 0x3fff) + 1 !== size.height))
        )
          return false;
        image = true;
        break;
      }
      default:
        return false;
    }
  }
  return image && offset === view.byteLength;
}

function checkPng(view: DataView, size: Size | null): boolean {
  let data = false;
  let offset = 8;
  while (offset + 12 <= view.byteLength) {
    const length = view.getUint32(offset);
    const kind = tag(view, offset + 4);
    const start = offset + 8;
    if (offset === 8 && kind !== "IHDR") return false;
    offset = start + length + 4;
    if (offset > view.byteLength) return false;
    switch (kind) {
      case "IHDR":
        if (
          start !== 16 ||
          length !== 13 ||
          (size &&
            (view.getUint32(start) !== size.width || view.getUint32(start + 4) !== size.height)) ||
          view.getUint8(start + 12) !== 0
        )
          return false;
        break;
      case "PLTE":
      case "tRNS":
        break;
      case "IDAT":
        data = true;
        break;
      case "IEND":
        return data && length === 0 && offset === view.byteLength;
      default:
        return false;
    }
  }
  return false;
}

function checkJpeg(view: DataView, size: Size | null): boolean {
  if (view.getUint16(view.byteLength - 2) !== 0xffd9) return false;

  let frame = false;
  let scan = false;
  let entropy = false;
  let offset = 2;
  while (offset < view.byteLength) {
    if (view.getUint8(offset++) !== 0xff) {
      if (entropy) continue;
      return false;
    }
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++;
    if (offset === view.byteLength) return false;
    const marker = view.getUint8(offset++);
    if (entropy && marker === 0x00) continue;
    if (marker >= 0xd0 && marker <= 0xd7) continue;
    entropy = false;

    if (marker === 0xd9) return frame && scan && offset === view.byteLength;
    if (offset + 2 > view.byteLength) return false;
    const length = view.getUint16(offset);
    const end = offset + length;
    const data = offset + 2;
    if (length < 2 || end > view.byteLength - 2) return false;

    switch (marker) {
      case 0xc0: // SOF0
      case 0xc2: {
        // SOF2
        // 精度はブラウザーが書き出す 8 bit だけにする。
        if (frame || length < 8 || view.getUint8(data) !== 8) return false;
        const components = view.getUint8(data + 5);
        if ((components !== 1 && components !== 3) || length !== 8 + 3 * components) return false;
        if (
          size &&
          (view.getUint16(data + 1) !== size.height || view.getUint16(data + 3) !== size.width)
        ) {
          return false;
        }
        frame = true;
        break;
      }
      case 0xc4: // DHT
      case 0xdb: // DQT
        break;
      case 0xdd: // DRI
        if (length !== 4) return false;
        break;
      case 0xda: {
        // SOS
        if (!frame || length < 8) return false;
        const components = view.getUint8(data);
        if (components < 1 || components > 3 || length !== 6 + 2 * components) return false;
        scan = entropy = true;
        break;
      }
      case 0xe0: // APP0 (JFIF)
        if (
          // サムネイルは付加情報と同じく通さない。
          length !== 16 ||
          tag(view, data) !== "JFIF" ||
          view.getUint8(data + 4) !== 0 ||
          view.getUint8(data + 12) !== 0 ||
          view.getUint8(data + 13) !== 0
        )
          return false;
        break;
      default:
        return false;
    }
    offset = end;
  }
  return false;
}

type CheckTarget<F extends ImageFormat> = { size: Size; formats: readonly F[] };

/** 種類（`kinds.ts`）ごとの寸法と形式で確かめる。形式を省けないよう、種類ごと渡す。 */
export function checkImage<F extends ImageFormat>(
  bytes: Uint8Array,
  { size, formats }: CheckTarget<F>,
): { format: F } | null {
  return checkBytes(bytes, size, formats) as { format: F } | null;
}

/** 寸法を見ずに、アイコンの形式とチャンクの並びだけを確かめる。 */
export function checkImageFormat(bytes: Uint8Array): { format: ImageFormat } | null {
  return checkBytes(bytes, null, avatarKind.formats);
}

function checkBytes(
  bytes: Uint8Array,
  size: Size | null,
  formats: readonly ImageFormat[],
): { format: ImageFormat } | null {
  if (bytes.byteLength < 12) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (formats.includes("webp") && tag(view, 0) === "RIFF" && checkWebp(view, size))
    return { format: "webp" };
  if (
    formats.includes("png") &&
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a &&
    checkPng(view, size)
  )
    return { format: "png" };
  if (formats.includes("jpeg") && view.getUint16(0) === 0xffd8 && checkJpeg(view, size))
    return { format: "jpeg" };
  return null;
}
