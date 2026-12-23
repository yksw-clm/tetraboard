import { avatarKind, coverKind, imageContentType } from "#lib/images/kinds.ts";
import { checkImage } from "#lib/images/check.ts";
import { avatarMaxBytes, avatarSize } from "./avatars";
import { encodeAvatarPng } from "./avatar-png";

const imageQualities = [0.9, 0.8, 0.7];
const pngChunks = ["IHDR", "PLTE", "tRNS", "IDAT", "IEND"];
const webpChunks = ["VP8X", "ALPH", "VP8 ", "VP8L"];

function stripJpegMetadata(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const output = new Uint8Array(bytes.length);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  output.set(bytes.subarray(0, 2));
  let end = 2;
  for (let offset = 2; offset < bytes.length;) {
    if (bytes[offset++] !== 0xff) return null;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === undefined) return null;
    if (marker === 0xd9) {
      if (offset !== bytes.length) return null;
      output.set([0xff, marker], end);
      return output.subarray(0, end + 2);
    }
    if (offset + 2 > bytes.length) return null;
    const length = view.getUint16(offset);
    const next = offset + length;
    if (length < 2 || next > bytes.length - 2) return null;
    const data = offset + 2;
    const jfif =
      marker === 0xe0 &&
      length === 16 &&
      view.getUint32(data) === 0x4a464946 &&
      bytes[data + 4] === 0 &&
      bytes[data + 12] === 0 &&
      bytes[data + 13] === 0;
    if (jfif || [0xc0, 0xc2, 0xc4, 0xdb, 0xdd, 0xda].includes(marker)) {
      output.set(bytes.subarray(offset - 2, next), end);
      end += length + 2;
    }
    offset = next;
    if (marker === 0xda) {
      // 走査の本体はそのまま残す。プログレッシブ JPEG では次の走査までにまた表が入る。
      while (offset + 1 < bytes.length) {
        if (bytes[offset] !== 0xff) {
          offset++;
          continue;
        }
        let code = offset + 1;
        while (bytes[code] === 0xff) code++;
        const value = bytes[code];
        if (value !== 0 && (value === undefined || value < 0xd0 || value > 0xd7)) break;
        offset = code + 1;
      }
      output.set(bytes.subarray(next, offset), end);
      end += offset - next;
    }
  }
  return null;
}

export function normalizeImageBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (bytes.length < 12) return null;
  const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (input.getUint16(0) === 0xffd8) return stripJpegMetadata(bytes);
  const png = input.getUint32(0) === 0x89504e47 && input.getUint32(4) === 0x0d0a1a0a;
  if (
    !png &&
    (input.getUint32(0) !== 0x52494646 ||
      input.getUint32(4, true) !== bytes.length - 8 ||
      input.getUint32(8) !== 0x57454250)
  )
    return null;

  const header = png ? 8 : 12;
  const output = new Uint8Array(bytes.length);
  output.set(bytes.subarray(0, header));
  let end = header;
  for (let offset = header; offset < bytes.length;) {
    if (offset + (png ? 12 : 8) > bytes.length) return null;
    const size = input.getUint32(offset + (png ? 0 : 4), !png);
    const next = offset + size + (png ? 12 : 8 + (size % 2));
    if (next > bytes.length) return null;
    const tag = offset + (png ? 4 : 0);
    const kind = String.fromCharCode(...bytes.subarray(tag, tag + 4));
    if ((png ? pngChunks : webpChunks).includes(kind)) {
      output.set(bytes.subarray(offset, next), end);
      if (kind === "VP8X" && !png && size === 10) {
        output[end + 8] = output[end + 8]! & ~0x2e;
      }
      end += next - offset;
    }
    offset = next;
  }
  if (!png) new DataView(output.buffer).setUint32(4, end - 8, true);
  return output.subarray(0, end);
}

export type CropResult = { blob: Blob; preview: string } | "invalid_image" | "too_large";

function encode(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function encodeAvatar(canvas: HTMLCanvasElement): Promise<CropResult> {
  if (canvas.width !== avatarSize.width || canvas.height !== avatarSize.height)
    return "invalid_image";
  for (const quality of imageQualities) {
    const webp = await encode(canvas, "image/webp", quality);
    const context = webp?.type === "image/webp" ? null : canvas.getContext("2d");
    const blob = context
      ? await encodeAvatarPng(context.getImageData(0, 0, canvas.width, canvas.height))
      : webp;
    if (!blob || (!context && blob.type !== "image/webp")) return "invalid_image";
    const bytes = normalizeImageBytes(new Uint8Array(await blob.arrayBuffer()));
    const checked = bytes && checkImage(bytes, avatarKind);
    if (!bytes || !checked) return "invalid_image";
    if (bytes.length > avatarMaxBytes) {
      if (context) return "invalid_image";
      continue;
    }
    return {
      blob: new Blob([bytes], { type: `image/${checked.format}` }),
      preview: canvas.toDataURL("image/png"),
    };
  }
  return "too_large";
}

export async function encodeCover(canvas: HTMLCanvasElement): Promise<CropResult> {
  const { size, maxBytes } = coverKind;
  if (canvas.width !== size.width || canvas.height !== size.height) return "invalid_image";
  const context = canvas.getContext("2d");
  if (!context) return "invalid_image";
  context.save();
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = "#fff";
  context.fillRect(0, 0, size.width, size.height);
  context.restore();

  let type = imageContentType("webp");
  for (const quality of imageQualities) {
    let blob = await encode(canvas, type, quality);
    if (type === "image/webp" && blob?.type !== type) {
      type = imageContentType("jpeg");
      blob = await encode(canvas, type, quality);
    }
    if (!blob || blob.type !== type) return "invalid_image";
    const bytes = normalizeImageBytes(new Uint8Array(await blob.arrayBuffer()));
    const checked = bytes && checkImage(bytes, coverKind);
    if (!bytes || !checked || imageContentType(checked.format) !== type) return "invalid_image";
    if (bytes.length > maxBytes) continue;
    const image = new Blob([bytes], { type });
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 8192) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    }
    return { blob: image, preview: `data:${type};base64,${btoa(binary)}` };
  }
  return "too_large";
}
