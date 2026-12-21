import { autoAvatar, type AvatarPresetId } from "./avatars";
import { defaultName } from "./rules";

export type PlayerProfile = { name: string; avatar: AvatarPresetId };
export type OwnProfile = PlayerProfile & { handle: string | null; nameSet: boolean };

export function playerProfile(
  id: string,
  players?: ReadonlyMap<string, PlayerProfile>,
): PlayerProfile {
  return players?.get(id) ?? { name: defaultName(id, false), avatar: autoAvatar(id) };
}
