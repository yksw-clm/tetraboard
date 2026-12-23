import type { PlayerProfile } from "#lib/profile/players.ts";

export type BoardTopicKind = "free" | "match" | "tournament";
export type BoardAuthor = Pick<PlayerProfile, "name" | "avatar" | "handle" | "premium">;

export interface BoardMatch {
  publicId: string;
  step: number;
}

export interface BoardTopic {
  number: number;
  kind: BoardTopicKind;
  gameId: string | null;
  title: string | null;
  author: BoardAuthor | null;
  preview: string | null;
  match: BoardMatch | null;
  // tournaments の行。結べないときは null（ADR 0175 の決定 14）。
  tournament: { number: number; startsAt: number; endsAt: number; cancelled: boolean } | null;
  replies: number;
  lastPostAt: number | null;
  sortAt: number;
  createdAt: number;
  deleted: boolean;
  mine: boolean;
}

export interface BoardPost {
  id: string;
  seq: number;
  author: BoardAuthor;
  body: string;
  mine: boolean;
  createdAt: number;
}

export interface BoardTopicsResponse {
  topics: BoardTopic[];
  nextBefore: string | null;
}

export interface BoardTopicResponse {
  topic: BoardTopic;
  posts: BoardPost[];
  nextAfter: number | null;
}

export interface BoardWriteResponse {
  number: number;
  post: BoardPost | null;
}

export type BoardPosting =
  | "unauthenticated"
  | "login_required"
  | "account_suspended"
  | "board_banned"
  | "board_closed"
  | "open";
