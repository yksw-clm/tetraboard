import { avatarKind, imageUploadWindow } from "#lib/images/kinds.ts";
import { imagesVisible } from "./switch";

export {
  avatarSize,
  avatarMaxBytes,
  avatarKey,
  avatarContentType,
  avatarIdPattern,
} from "#lib/profile/avatars.ts";
export const avatarUploadWindow = imageUploadWindow;
export const avatarUploadLimit = avatarKind.uploadLimit;

export function activeAvatarJoin(profileAlias = "p", imageAlias = "image"): string {
  return `LEFT JOIN avatar_images ${imageAlias} ON ${imageAlias}.id = ${profileAlias}.avatar_image
    AND ${imageAlias}.state = 'active' AND ${imagesVisible}`;
}
