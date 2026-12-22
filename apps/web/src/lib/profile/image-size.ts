type Size = { width: number; height: number };

const jpegReadLimit = 4096;

async function jpegSize(file: Blob): Promise<Size | null> {
  let offset = 2;
  let remaining = jpegReadLimit;
  while (remaining >= 9 && offset + 4 <= file.size) {
    const marker = new DataView(await file.slice(offset, offset + 4).arrayBuffer());
    remaining -= 4;
    if (marker.getUint8(0) !== 0xff) return null;
    const code = marker.getUint8(1);
    if (code === 0xff) {
      offset++;
      continue;
    }
    if (code === 0x01) {
      offset += 2;
      continue;
    }
    if (code < 0xc0 || (code >= 0xd0 && code <= 0xda)) return null;
    const length = marker.getUint16(2);
    const next = offset + 2 + length;
    if (length < 2 || next > file.size) return null;

    // C4, C8 and CC are not start-of-frame markers.
    if (code <= 0xcf && code !== 0xc4 && code !== 0xc8 && code !== 0xcc) {
      if (length < 8) return null;
      const frame = new DataView(await file.slice(offset + 4, offset + 9).arrayBuffer());
      return { width: frame.getUint16(3), height: frame.getUint16(1) };
    }
    offset = next;
  }
  return null;
}

export async function readImageSize(file: Blob): Promise<Size | null> {
  const head = new DataView(await file.slice(0, 30).arrayBuffer());
  const length = head.byteLength;
  if (length >= 2 && head.getUint16(0) === 0xffd8) return jpegSize(file);

  if (
    length >= 24 &&
    head.getUint32(0) === 0x89504e47 &&
    head.getUint32(4) === 0x0d0a1a0a &&
    head.getUint32(8) === 13 &&
    head.getUint32(12) === 0x49484452
  ) {
    return { width: head.getUint32(16), height: head.getUint32(20) };
  }

  if (
    length >= 10 &&
    head.getUint32(0) === 0x47494638 &&
    (head.getUint16(4) === 0x3761 || head.getUint16(4) === 0x3961)
  ) {
    return { width: head.getUint16(6, true), height: head.getUint16(8, true) };
  }

  if (length < 25 || head.getUint32(0) !== 0x52494646 || head.getUint32(8) !== 0x57454250) {
    return null;
  }
  const chunkSize = head.getUint32(16, true);
  switch (head.getUint32(12)) {
    case 0x56503820: // VP8
      if (
        length < 30 ||
        chunkSize < 10 ||
        head.getUint8(20) & 1 ||
        head.getUint8(23) !== 0x9d ||
        head.getUint16(24) !== 0x012a
      )
        return null;
      return {
        width: head.getUint16(26, true) & 0x3fff,
        height: head.getUint16(28, true) & 0x3fff,
      };
    case 0x5650384c: {
      // VP8L
      if (chunkSize < 5 || head.getUint8(20) !== 0x2f) return null;
      const bits = head.getUint32(21, true);
      if (bits >>> 29) return null;
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case 0x56503858: // VP8X
      if (length < 30 || chunkSize !== 10) return null;
      return {
        width: (head.getUint32(23, true) >>> 8) + 1,
        height: (head.getUint32(26, true) >>> 8) + 1,
      };
    default:
      return null;
  }
}
