import {
  avatarKind,
  imageContentType,
  imageIdPattern,
  imageKey,
  type ImageFormat,
} from "../images/kinds.ts";

export const avatarSize = avatarKind.size;
export const avatarMaxBytes = avatarKind.maxBytes;

export const avatarPresets = [
  { id: "a7e7ab0a-0001-4000-8000-000000000001", name: "にこにこ将棋駒", file: "shogi-smile.webp" },
  { id: "a7e7ab0a-0001-4000-8000-000000000002", name: "おだやかな黒石", file: "black-stone.webp" },
  { id: "a7e7ab0a-0001-4000-8000-000000000003", name: "元気な白石", file: "white-stone.webp" },
  {
    id: "a7e7ab0a-0001-4000-8000-000000000004",
    name: "得意げな将棋駒",
    file: "shogi-confident.webp",
  },
  {
    id: "a7e7ab0a-0001-4000-8000-000000000005",
    name: "好奇心いっぱいの緑石",
    file: "green-disc.webp",
  },
  { id: "a7e7ab0a-0001-4000-8000-000000000006", name: "にこにこ赤石", file: "coral-stone.webp" },
] as const;

export type AvatarPresetId = (typeof avatarPresets)[number]["id"];

export type AvatarRef =
  | { kind: "preset"; id: AvatarPresetId }
  | { kind: "image"; id: string; fallback: AvatarPresetId };

export function avatarImage(ref: AvatarRef): { image: string; fallback?: string };
export function avatarImage(ref?: AvatarRef): { image?: string; fallback?: string };
export function avatarImage(ref?: AvatarRef): { image?: string; fallback?: string } {
  if (!ref) return {};
  const image = avatarUrl(ref);
  return ref.kind === "image"
    ? { image, fallback: avatarUrl({ kind: "preset", id: ref.fallback }) }
    : { image };
}

export function avatarUrl(ref: AvatarRef): string {
  if (ref.kind === "image") return `/api/images/avatars/${ref.id}`;
  const { id } = ref;
  // ファイルを差し替えるときはパスの版を上げる。
  return `/avatars/v1/${avatarPresets.find((preset) => preset.id === id)!.file}`;
}

export function isAvatarPresetId(id: unknown): id is AvatarPresetId {
  return avatarPresets.some((preset) => preset.id === id);
}

export function autoAvatar(accountId: string): AvatarPresetId {
  let hash = 2166136261;
  for (let i = 0; i < accountId.length; i++) {
    hash = Math.imul(hash ^ accountId.charCodeAt(i), 16777619);
  }
  return avatarPresets[(hash >>> 0) % avatarPresets.length]!.id;
}

export function avatarKey(id: string, format: ImageFormat): string {
  return imageKey(avatarKind, id, format);
}

export function avatarContentType(format: ImageFormat): string {
  return imageContentType(format);
}

export const avatarIdPattern = imageIdPattern;
