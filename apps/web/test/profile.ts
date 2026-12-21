import { autoAvatar } from "../src/lib/profile/avatars";
import { defaultName } from "../src/lib/profile/rules";

export function testProfile(id: string, member = false) {
  return { name: defaultName(id, member), avatar: autoAvatar(id), handle: null, nameSet: false };
}
