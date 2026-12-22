import { imagesVisible } from "./switch";
import type { ImageFormat } from "#lib/images/check.ts";

export { avatarSize, avatarMaxBytes } from "#lib/profile/avatars.ts";
export const avatarUploadWindow = 24 * 60 * 60 * 1000;
export const avatarUploadLimit = 5;

export function avatarKey(id: string, format: ImageFormat): string {
  return `avatars/${id}.${format}`;
}

export function avatarContentType(format: ImageFormat): string {
  return `image/${format}`;
}

export const avatarIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function activeAvatarJoin(profileAlias = "p", imageAlias = "image"): string {
  return `LEFT JOIN avatar_images ${imageAlias} ON ${imageAlias}.id = ${profileAlias}.avatar_image
    AND ${imageAlias}.state = 'active' AND ${imagesVisible}`;
}
