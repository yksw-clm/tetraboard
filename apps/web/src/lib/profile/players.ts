import { autoAvatar, type AvatarRef } from "./avatars";
import { defaultName } from "./rules";

export type PlayerProfile = {
  name: string;
  avatar: AvatarRef;
  handle: string | null;
  deleted: boolean;
  recordOnly?: true;
  premium?: true;
  coverImage?: string;
  message?: string;
};
export type OwnProfile = Omit<
  PlayerProfile,
  "deleted" | "recordOnly" | "premium" | "coverImage" | "message"
> & {
  nameSet: boolean;
};

/**
 * 内部 ID の名前とアイコン。まだ引けていない人は、未設定のゲストの形で出す（ADR 0062 決定 2）。
 * 画面は内部 ID だけではゲストかログイン中かを知らないため。この形はほかの人が名乗れない（決定 3）。
 */
export function playerProfile(
  id: string,
  players?: ReadonlyMap<string, PlayerProfile>,
): PlayerProfile {
  return (
    players?.get(id) ?? {
      name: defaultName(id, false),
      avatar: { kind: "preset", id: autoAvatar(id) },
      handle: null,
      deleted: false,
    }
  );
}
