import { autoAvatar } from "#lib/profile/avatars.ts";
import type { AdminUser } from "#lib/server/admin/user-detail.ts";
import type { AdminUserSummary } from "#lib/server/admin/users.ts";

const id = "abc12345-6789-4321-8765-00000000beef";
const profile = {
  name: "ゲストbeef",
  avatar: { kind: "preset" as const, id: autoAvatar(id) },
  handle: null,
  nameSet: false,
};

export const searchUser: AdminUserSummary = {
  id,
  profile,
  at: 0,
  deleted: false,
  recordOnly: false,
  member: false,
  oldHandle: null,
  matchCount: 0,
  receivedCount: 0,
  suspended: false,
};

export const detailUser: AdminUser = {
  kind: "user",
  id,
  profile,
  storedName: null,
  message: null,
  favoriteGames: [],
  at: 0,
  deleted: false,
  recordOnly: false,
  liveDetails: { providers: [], merges: [], handles: [], rooms: [] },
  counts: { matches: 0, received: 0, actions: 0, sent: 0 },
  lastMatchAt: null,
  content: { tab: "matches", rows: [], before: null },
  hasCursor: false,
};
