import { readImageSize } from "./image-size";

const limits = {
  bytes: 40 * 1024 * 1024,
  side: 16384,
  pixels: 100_000_000,
  unresizedPixels: 25_000_000,
  shortSide: 2048,
};

let resizeSupport: Promise<boolean> | undefined;

export function supportsAvatarResize(): Promise<boolean> {
  return (resizeSupport ??= (async () => {
    try {
      const bitmap = await createImageBitmap(new ImageData(2, 2), { resizeWidth: 1 });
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
  const options: ImageBitmapOptions = { imageOrientation: "from-image" };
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
        // Orientation may swap the sides. Bound even a very wide image in either orientation.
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
  return createImageBitmap(file, options);
}
