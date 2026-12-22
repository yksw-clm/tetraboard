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

export const avatarIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const avatarUploadsOpen = "NOT EXISTS (SELECT 1 FROM image_switch WHERE state <> 'open')";
export const avatarsVisible = "NOT EXISTS (SELECT 1 FROM image_switch WHERE state = 'hidden')";

export function activeAvatarJoin(profileAlias = "p", imageAlias = "image"): string {
  return `LEFT JOIN avatar_images ${imageAlias} ON ${imageAlias}.id = ${profileAlias}.avatar_image
    AND ${imageAlias}.state = 'active' AND ${avatarsVisible}`;
}
