import type { ImageFormat } from "./check";

export const avatarSize = { width: 256, height: 256 };
export const avatarMaxBytes = 256 * 1024;
export const avatarUploadWindow = 24 * 60 * 60 * 1000;
export const avatarUploadLimit = 5;

export function avatarKey(id: string, format: ImageFormat): string {
  return `avatars/${id}.${format}`;
}

export function avatarContentType(format: ImageFormat): string {
  return `image/${format}`;
}
