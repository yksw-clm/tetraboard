import { avatarKind } from "#lib/images/kinds.ts";
import { checkImage } from "#lib/images/check.ts";
import { avatarMaxBytes, avatarSize } from "./avatars";
import { encodeAvatarPng } from "./avatar-png";

const pngChunks = ["IHDR", "PLTE", "tRNS", "IDAT", "IEND"];
const webpChunks = ["VP8X", "ALPH", "VP8 ", "VP8L"];

export function normalizeImageBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (bytes.length < 12) return null;
  const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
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
  for (const quality of [0.9, 0.8, 0.7]) {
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
