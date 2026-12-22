import { imagesVisible } from "./switch";

export {
  avatarSize,
  avatarMaxBytes,
  avatarKey,
  avatarContentType,
  avatarIdPattern,
} from "#lib/profile/avatars.ts";
export const avatarUploadWindow = 24 * 60 * 60 * 1000;
export const avatarUploadLimit = 5;

export function activeAvatarJoin(profileAlias = "p", imageAlias = "image"): string {
  return `LEFT JOIN avatar_images ${imageAlias} ON ${imageAlias}.id = ${profileAlias}.avatar_image
    AND ${imageAlias}.state = 'active' AND ${imagesVisible}`;
}
