import { avatarPresets } from "#lib/profile/avatars.ts";
import type { BoardAuthor, BoardPost, BoardTopic } from "./types";

export const now = Date.parse("2026-12-23T21:00:00+09:00");
export const author: BoardAuthor = {
  name: "書いた人",
  avatar: { kind: "preset", id: avatarPresets[0].id },
  handle: null,
};

export function makePost(seq: number, mine = false): BoardPost {
  return { id: String(seq), seq, author, body: `書き込みの本文 ${seq}`, mine, createdAt: now };
}

export function makeTopic(changes: Partial<BoardTopic> = {}): BoardTopic {
  return {
    number: 1,
    kind: "free",
    gameId: "four-shogi",
    title: "話題の題",
    author,
    preview: null,
    match: null,
    tournament: null,
    replies: 0,
    sortAt: now,
    lastPostAt: null,
    createdAt: now,
    deleted: false,
    mine: false,
    ...changes,
  };
}
