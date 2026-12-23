// 画像の種類ごとの決まり。
// prefix は R2 のキーの頭と、配信の URL（/api/images/<prefix>/<id>）の区切りを兼ねる。
// column は profiles と reports の列の名前を兼ねる。どちらかだけを変えるときは、ここを分ける。
export const avatarKind = {
  name: "avatar",
  table: "avatar_images",
  prefix: "avatars",
  size: { width: 256, height: 256 },
  maxBytes: 256 * 1024,
  formats: ["webp", "png", "jpeg"],
  uploadLimit: 5,
  column: "avatar_image",
  binding: "AVATAR_UPLOADS",
  reportReason: "inappropriate_avatar",
  resetAction: "reset_avatar_image",
  hasLegacy: true,
  requiresPremium: false,
} as const;

export const coverKind = {
  name: "cover",
  table: "cover_images",
  prefix: "covers",
  size: { width: 1500, height: 500 },
  maxBytes: 512 * 1024,
  formats: ["webp", "jpeg"],
  uploadLimit: 5,
  column: "cover_image",
  binding: "COVER_UPLOADS",
  reportReason: "inappropriate_cover",
  resetAction: "reset_cover_image",
  hasLegacy: false,
  requiresPremium: true,
} as const;

export const imageKinds = [avatarKind, coverKind] as const;
export type ImageKind = (typeof imageKinds)[number];

const formats = {
  webp: { extension: "webp", contentType: "image/webp" },
  png: { extension: "png", contentType: "image/png" },
  jpeg: { extension: "jpg", contentType: "image/jpeg" },
} as const;

export type ImageFormat = keyof typeof formats;
export const imageIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const imageUploadWindow = 24 * 60 * 60 * 1000;

export function imageKey(kind: ImageKind, id: string, format: ImageFormat): string {
  return `${kind.prefix}/${id}.${formats[format].extension}`;
}

export function imageContentType(format: ImageFormat): string {
  return formats[format].contentType;
}
