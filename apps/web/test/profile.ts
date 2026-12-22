import { autoAvatar } from "../src/lib/profile/avatars";
import { defaultName } from "../src/lib/profile/rules";

import type { OwnProfile } from "../src/lib/profile/players";

export function testProfile(id: string, member = false): OwnProfile {
  return {
    name: defaultName(id, member),
    avatar: { kind: "preset", id: autoAvatar(id) },
    handle: null,
    nameSet: false,
  };
}
