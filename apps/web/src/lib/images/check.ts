export type ImageFormat = "webp" | "png";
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

export function checkImage(bytes: Uint8Array, size: Size): { format: ImageFormat } | null {
  return checkBytes(bytes, size);
}

/** 寸法を見ずに、形式とチャンクの並びだけを確かめる。受け付けるかの判断には `checkImage` を使う。 */
export function checkImageFormat(bytes: Uint8Array): { format: ImageFormat } | null {
  return checkBytes(bytes, null);
}

function checkBytes(bytes: Uint8Array, size: Size | null): { format: ImageFormat } | null {
  if (bytes.byteLength < 12) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (tag(view, 0) === "RIFF" && checkWebp(view, size)) return { format: "webp" };
  if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a && checkPng(view, size))
    return { format: "png" };
  return null;
}
