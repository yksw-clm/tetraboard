import { coverKind } from "#lib/images/kinds.ts";

// ヘッダーとチャンクだけを組み、画素は入れない。
function bytes(text: string) {
  return new TextEncoder().encode(text);
}

function join(parts: Uint8Array[]) {
  const output = new Uint8Array(parts.reduce((size, part) => size + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function uint32(value: number, littleEndian = false) {
  const result = new Uint8Array(4);
  new DataView(result.buffer).setUint32(0, value, littleEndian);
  return result;
}

export function webpChunk(kind: string, data = new Uint8Array(0)) {
  return join([bytes(kind), uint32(data.length, true), data, new Uint8Array(data.length % 2)]);
}

export function webp(...chunks: Uint8Array[]) {
  const payload = join([bytes("WEBP"), ...chunks]);
  return join([bytes("RIFF"), uint32(payload.length, true), payload]);
}

export function vp8(width = 256, height = 256) {
  const data = Uint8Array.of(0, 0, 0, 0x9d, 0x01, 0x2a, 0, 0, 0, 0);
  const view = new DataView(data.buffer);
  view.setUint16(6, width, true);
  view.setUint16(8, height, true);
  return webpChunk("VP8 ", data);
}

export function vp8l(width = 256, height = 256) {
  return webpChunk(
    "VP8L",
    join([Uint8Array.of(0x2f), uint32((width - 1) | ((height - 1) << 14), true)]),
  );
}

export function vp8x(flags = 0x10, width = 256, height = 256) {
  const data = new Uint8Array(10);
  data.set(uint32(flags, true));
  data.set(uint32(width - 1, true).subarray(0, 3), 4);
  data.set(uint32(height - 1, true).subarray(0, 3), 7);
  return webpChunk("VP8X", data);
}

function pngChunk(kind: string, data = new Uint8Array(0)) {
  return join([uint32(data.length), bytes(kind), data, uint32(0)]);
}

export function png({ width = 256, height = 256, interlace = 0, extra = [] as string[] } = {}) {
  const ihdr = join([uint32(width), uint32(height), Uint8Array.of(8, 6, 0, 0, interlace)]);
  return join([
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    pngChunk("IHDR", ihdr),
    ...extra.map((kind) => pngChunk(kind)),
    pngChunk("IDAT"),
    pngChunk("IEND"),
  ]);
}

export function coverWebp() {
  return webp(vp8(coverKind.size.width, coverKind.size.height));
}

function jpegSegment(marker: number, data: Uint8Array) {
  const length = data.length + 2;
  return join([Uint8Array.of(0xff, marker, length >> 8, length & 0xff), data]);
}

export function coverJpeg(options: Parameters<typeof jpeg>[0] = {}) {
  return jpeg({ ...coverKind.size, ...options });
}

export function jpeg({
  width = 256,
  height = 256,
  precision = 8,
  exif = false,
  comment = false,
  duplicateFrame = false,
  progressive = false,
} = {}) {
  const frame = jpegSegment(
    progressive ? 0xc2 : 0xc0,
    Uint8Array.of(precision, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0),
  );
  const scan = jpegSegment(0xda, Uint8Array.of(1, 1, 0, 0, 63, 0));
  const entropy = Uint8Array.of(1, 0xff, 0x00, 0xff, 0xd0, 2);
  return join([
    Uint8Array.of(0xff, 0xd8),
    jpegSegment(0xe0, join([bytes("JFIF"), Uint8Array.of(0, 1, 1, 0, 0, 1, 0, 1, 0, 0)])),
    ...(exif ? [jpegSegment(0xe1, bytes("Exif\0\0"))] : []),
    ...(comment ? [jpegSegment(0xfe, bytes("comment"))] : []),
    frame,
    ...(duplicateFrame ? [frame] : []),
    scan,
    entropy,
    ...(progressive ? [scan, entropy] : []),
    Uint8Array.of(0xff, 0xd9),
  ]);
}
