import { avatarMaxBytes } from "./avatars";

function chunk(type: string, data = new Uint8Array()): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(data.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(new TextEncoder().encode(type), 4);
  bytes.set(data, 8);
  let crc = 0xffffffff;
  for (const byte of bytes.subarray(4, -4)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  view.setUint32(bytes.length - 4, crc ^ 0xffffffff);
  return bytes;
}

function paeth(left: number, above: number, corner: number): number {
  const estimate = left + above - corner;
  const a = Math.abs(estimate - left);
  const b = Math.abs(estimate - above);
  const c = Math.abs(estimate - corner);
  if (a <= b && a <= c) return left;
  return b <= c ? above : corner;
}

function filterRows(pixels: Uint8Array, stride: number, channels: number) {
  const rows = new Uint8Array(pixels.length + pixels.length / stride);
  const candidates = Array.from({ length: 5 }, () => new Uint8Array(stride));
  const scores = new Uint32Array(candidates.length);
  for (let start = 0, row = 0; start < pixels.length; start += stride, row++) {
    scores.fill(0);
    for (let x = 0; x < stride; x++) {
      const offset = start + x;
      const value = pixels[offset]!;
      const left = x >= channels ? pixels[offset - channels]! : 0;
      const above = pixels[offset - stride] ?? 0;
      const corner = x >= channels ? (pixels[offset - stride - channels] ?? 0) : 0;
      candidates[0]![x] = value;
      candidates[1]![x] = value - left;
      candidates[2]![x] = value - above;
      candidates[3]![x] = value - ((left + above) >> 1);
      candidates[4]![x] = value - paeth(left, above, corner);
      for (let type = 0; type < candidates.length; type++) {
        const diff = candidates[type]![x]!;
        scores[type] = scores[type]! + Math.min(diff, 256 - diff);
      }
    }
    let best = 0;
    for (let type = 1; type < candidates.length; type++) {
      if (scores[type]! < scores[best]!) best = type;
    }
    const dest = start + row;
    rows[dest] = best;
    rows.set(candidates[best]!, dest + 1);
  }
  return rows;
}

async function png(
  width: number,
  height: number,
  colorType: 2 | 3 | 6,
  rows: Uint8Array<ArrayBuffer>,
  paletteChunks: Uint8Array<ArrayBuffer>[] = [],
) {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = colorType;

  const stream = new Blob([rows]).stream().pipeThrough(new CompressionStream("deflate"));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  return new Blob(
    [
      Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
      chunk("IHDR", header),
      ...paletteChunks,
      chunk("IDAT", compressed),
      chunk("IEND"),
    ],
    { type: "image/png" },
  );
}

export function encodePalettePng({ data, width, height }: ImageData): Promise<Blob> {
  const transparent = 252;
  const palette = new Uint8Array((transparent + 1) * 3);
  for (let index = 0; index < transparent; index++) {
    palette[index * 3] = ((index / 42) | 0) * 51;
    palette[index * 3 + 1] = Math.round(((((index / 6) | 0) % 7) * 255) / 6);
    palette[index * 3 + 2] = (index % 6) * 51;
  }
  const pixels = new Uint8Array(width * height);
  let hasTransparency = false;
  for (let index = 0; index < pixels.length; index++) {
    const src = index * 4;
    if (data[src + 3]! < 128) {
      pixels[index] = transparent;
      hasTransparency = true;
    } else {
      pixels[index] =
        Math.round((data[src]! * 5) / 255) * 42 +
        Math.round((data[src + 1]! * 6) / 255) * 6 +
        Math.round((data[src + 2]! * 5) / 255);
    }
  }

  const extras = [chunk("PLTE", hasTransparency ? palette : palette.subarray(0, -3))];
  if (hasTransparency) {
    const alpha = new Uint8Array(transparent + 1).fill(255);
    alpha[transparent] = 0;
    extras.push(chunk("tRNS", alpha));
  }
  return png(width, height, 3, filterRows(pixels, width, 1), extras);
}

export async function encodeAvatarPng(image: ImageData): Promise<Blob> {
  const { data, width, height } = image;
  const alpha = data.some((value, index) => index % 4 === 3 && value !== 255);
  const channels = alpha ? 4 : 3;
  const pixels = new Uint8Array(width * height * channels);
  for (let src = 0, dest = 0; src < data.length; src += 4, dest += channels) {
    for (let channel = 0; channel < channels; channel++) {
      pixels[dest + channel] = data[src + channel]!;
    }
  }

  for (const mask of [0xff, 0xf8]) {
    if (mask === 0xf8) {
      for (let index = 0; index < pixels.length; index++) pixels[index] = pixels[index]! & mask;
    }
    const result = await png(
      width,
      height,
      alpha ? 6 : 2,
      filterRows(pixels, width * channels, channels),
    );
    if (result.size <= avatarMaxBytes) return result;
  }
  return encodePalettePng(image);
}
