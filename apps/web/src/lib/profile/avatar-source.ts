import { readImageSize } from "./image-size";

export const avatarSourceLimits = {
  bytes: 40 * 1024 * 1024,
  /** 寸法を読めない形式（HEIC など）は、全部の画素を開くので小さく抑える。 */
  unknownBytes: 10 * 1024 * 1024,
  side: 16384,
  /** iPhone の写真は 4800 万画素まで。 */
  pixels: 50_000_000,
  unresizedPixels: 25_000_000,
  shortSide: 2048,
};
const limits = avatarSourceLimits;

/**
 * `imageOrientation: "from-image"` を知らない古い Safari は例外を投げるので、付けずに開き直す。
 * 画像そのものが読めないときは、開き直しも失敗して呼び出し元へ例外が届く。
 */
async function openBitmap(source: ImageBitmapSource, options: ImageBitmapOptions) {
  try {
    return await createImageBitmap(source, { ...options, imageOrientation: "from-image" });
  } catch {
    return createImageBitmap(source, options);
  }
}

let resizeSupport: Promise<boolean> | undefined;

export function supportsAvatarResize(): Promise<boolean> {
  return (resizeSupport ??= (async () => {
    try {
      const bitmap = await openBitmap(new ImageData(2, 2), { resizeWidth: 1 });
      const supported = bitmap.width === 1 && bitmap.height === 1;
      bitmap.close();
      return supported;
    } catch {
      return false;
    }
  })());
}

export async function openAvatarSource(
  file: File,
): Promise<ImageBitmap | "file_size" | "dimensions"> {
  if (file.size > limits.bytes) return "file_size";

  const size = await readImageSize(file);
  if (!size && file.size > limits.unknownBytes) return "file_size";
  const options: ImageBitmapOptions = {};
  if (size) {
    const { width, height } = size;
    const longest = Math.max(width, height);
    const shortest = Math.min(width, height);
    const pixels = width * height;
    if (longest > limits.side || pixels > limits.pixels) return "dimensions";
    if (shortest > limits.shortSide || pixels > limits.unresizedPixels) {
      if (!(await supportsAvatarResize())) {
        if (pixels > limits.unresizedPixels) return "dimensions";
      } else if (shortest > limits.shortSide) {
        // 向き（EXIF）で縦横が入れ替わることがあるので、どちらの向きでも収まる幅にする。
        const ratio = longest / shortest;
        options.resizeWidth = Math.floor(
          Math.min(
            (width * limits.shortSide) / shortest,
            limits.side / ratio,
            Math.sqrt(limits.unresizedPixels / ratio),
          ),
        );
        options.resizeQuality = "high";
      }
    }
  }
  return openBitmap(file, options);
}
