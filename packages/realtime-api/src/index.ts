import type { Outcome, Seat, TimeControl } from "@tetraboard/game-core";

import { parsePlainText } from "./text.ts";

export { gameVersion } from "./version.ts";

export {
  graphemeLength,
  GRAPHEME_MAX_MARKS,
  GRAPHEME_MAX_UNITS,
  parseMultilineText,
  parsePlainText,
  textLooksLikeUrl,
  textSkeleton,
} from "./text.ts";

export function parseRoomName(input: unknown): string | null {
  return parsePlainText(input, 20);
}

export const CPU_FAST_MOVE_GAP_MS = 500;

export const CHAT_TEXT_MAX = 100;
export const CHAT_INTERVAL_MS = 3000;

export function parseChatText(input: unknown): string | null {
  return parsePlainText(input, CHAT_TEXT_MAX);
}

export const chatStampIds = [
  "hello",
  "nice",
  "thanks",
  "wow",
  "gg",
  "cry",
  "greeting_start",
  "greeting_end",
] as const;
export type ChatStampId = (typeof chatStampIds)[number];

export function isChatStampId(value: unknown): value is ChatStampId {
  return chatStampIds.some((id) => id === value);
}

/** ルームの発言。編集できない。id は UUID。 */
export type ChatMessage = {
  readonly id: string;
  readonly playerId: PlayerId;
  /** 送ったときの席。 */
  readonly seat: Seat;
  readonly sentAt: number;
} & (
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "stamp"; readonly stamp: ChatStampId }
);

export type StoredChatMessage = ChatMessage & { readonly hiddenAt: number | null };

/** 参加者の ID。画面の Worker が決める。資格ではなく、ほかの参加者に見せてよい値。 */
export type PlayerId = string;

/** 席に座っている参加者。CPU のレベルはゲームが定める JSON の値。 */
export type SeatOccupant =
  | { readonly kind: "human"; readonly playerId: PlayerId }
  | { readonly kind: "cpu"; readonly level: unknown };

/**
 * 公開ルームの索引（D1 の `open_rooms.seats`）の 1 席（ADR 0033 決定 4、0039 決定 1、0042 決定 2）。
 * 書くのはルームの Durable Object、読むのは画面の Worker。退室した人の席は `left: true` が付く。
 * 形を変えるときは、`activeHumanSeatSql` も合わせて変える（realtime のテストが両方を確かめる）。
 */
export type IndexedSeat =
  | { readonly kind: "human"; readonly playerId: PlayerId; readonly left?: true }
  | { readonly kind: "cpu" }
  | null;

/**
 * 索引の席の JSON の列（`IndexedSeat` の配列）に、退室していない人間の席があるかを調べる D1 の SQL の条件。
 * 一覧に対局中のルームを出すかの判定に使う（ADR 0042 決定 2）。
 */
export function activeHumanSeatSql(seatsColumn: string): string {
  return `EXISTS (SELECT 1 FROM json_each(${seatsColumn}) WHERE json_extract(value, '$.kind') = 'human' AND json_extract(value, '$.left') IS NULL)`;
}

/** ルームの進行状況。 */
export type RoomStatus = "waiting" | "playing" | "finished";

/** 大会のルームを作るときの指定（ADR 0179 決定 1）。CPU の強さは、CPU の席と替える席のすべてに使う。 */
export interface CreateTournamentRoomInput {
  readonly roomId: string;
  readonly tournamentId: string;
  readonly gameId: string;
  readonly settings: { readonly timeControl: TimeControl };
  readonly endsAt: number;
  readonly cpuLevel: unknown;
  readonly seats: readonly (
    | { readonly kind: "human"; readonly playerId: PlayerId }
    | { readonly kind: "cpu" }
  )[];
}

export interface TournamentRoomInfo {
  readonly tournamentId: string;
  readonly endsAt: number;
  readonly startDeadline: number | null;
  readonly aborted: boolean;
  readonly saved: boolean;
  /** 見ている人が、始まるまでに席に着かず、CPU に替わった人か（ADR 0179 決定 7）。 */
  readonly youReplaced: boolean;
}

/** 大会のルームを取りやめた理由。誰もつながらない、全員退室、終わりの時刻、開始を止めている。 */
export type TournamentAbortReason = "nobody" | "left" | "ended" | "paused";

/** 大会の待ち合わせ（TournamentQueue）が受ける、ルームからの知らせ（ADR 0179 決定 5）。 */
export interface TournamentQueueRpc {
  issueTicket(
    input: TournamentTicketInput,
  ): Promise<
    { ok: true; value: { ticket: string } } | { ok: false; error: { code: "tournament_closed" } }
  >;
  endSession(input: EndSessionInput): Promise<void>;
  checkFinalization(info: TournamentQueueInfo): Promise<void>;
  tournamentRoomStarted(input: { roomId: string; replaced: readonly PlayerId[] }): Promise<void>;
  tournamentRoomAborted(input: {
    roomId: string;
    reason: TournamentAbortReason;
    returnees: readonly PlayerId[];
  }): Promise<void>;
  tournamentRoomSaved(input: { roomId: string; matchId: string }): Promise<void>;
}

export interface TournamentQueueInfo {
  id: string;
  gameId: string;
  startsAt: number;
  endsAt: number;
  settings: CreateTournamentRoomInput["settings"];
}

export interface TournamentTicketInput {
  tournament: TournamentQueueInfo;
  accountId: PlayerId;
  session: string;
  mu: number;
  /** 接続元（IPv6 は /64 にそろえた値）。待ち合わせが鍵つきのハッシュにしてから持つ（ADR 0199 決定 2）。 */
  address: string | null;
}

export interface LastMatch {
  /** 棋譜の URL（/matches/{publicId}）に使う ID。保存が済むまで null。 */
  readonly publicId: string | null;
  readonly outcome: Outcome<unknown>;
  /** 対局を始めたときの、席の番号ごとの参加者。 */
  readonly players: readonly SeatOccupant[];
  /** 見ている人がその対局で着いていた席。観戦していたなら null。 */
  readonly yourSeat: Seat | null;
}

/** 見る人ごとのルームの状態。 */
export interface RoomSnapshot {
  /** 直近に終局した対局。終局から次の対局が始まるまで入る（ADR 0198 決定 3）。 */
  readonly lastMatch: LastMatch | null;
  readonly name: string;
  readonly gameId: string;
  /** ルームの設定。規則の parseSettings を通した値。中身はゲームごとに違い、待機中だけ変更できる。 */
  readonly settings: unknown;
  readonly hostId: PlayerId | null;
  readonly rated: RatedRoomInfo | null;
  readonly tournament: TournamentRoomInfo | null;
  readonly seatCount: number;
  /** 席の番号ごとの参加者。空いている席は null。 */
  readonly seats: readonly (SeatOccupant | null)[];
  readonly status: RoomStatus;
  /** 待機中に準備完了の人間と CPU の席を番号順に並べる。 */
  readonly readySeats: readonly Seat[];
  /** 秒読みの終了時刻（ms）。秒読み中でなければ null。 */
  readonly startsAt: number | null;
  /** 対局中か終局後に退室した席。席は seats に残る。番号の小さい順。 */
  readonly leftSeats: readonly Seat[];
  /** 切断中の人間の席の番号（小さい順）。 */
  readonly disconnectedSeats: readonly Seat[];
  /** 見ている人の席。席に着いていないか退室していれば null（観戦者として見る）。 */
  readonly yourSeat: Seat | null;
  /** 操作を待っている席。始まる前と終局後は空。 */
  readonly pendingSeats: readonly Seat[];
  /** ゲームの view。始まる前は null。中身はゲームごとに違う。 */
  readonly game: unknown;
  /** 見る人ごとの版。その人に見せる game から作るため、隠れた出来事の有無は分からない。 */
  readonly version: string;
  readonly outcome: Outcome<unknown> | null;
}

/** 棋譜と、対局した参加者。 */
export interface RoomRecord {
  readonly gameId: string;
  readonly rulesVersion: number;
  readonly settings: unknown;
  readonly seatCount: number;
  readonly events: readonly unknown[];
  /** 対局を始めたときの、席の番号ごとの参加者。 */
  readonly players: readonly SeatOccupant[];
}

/** ルームが操作を断る理由。 */
export type RoomErrorCode =
  | "rated_room"
  | "invalid_rated_room"
  | "tournament_room"
  | "invalid_tournament_room"
  | "tournament_ended"
  | "room_not_found"
  | "room_exists"
  | "unknown_game"
  | "invalid_settings"
  | "invalid_room_name"
  | "invalid_seat_count"
  | "not_player_seat"
  | "invalid_seat"
  | "seat_taken"
  | "room_full"
  | "already_seated"
  /** 退会した内部 ID では席に着けない（ADR 0080）。 */
  | "account_deleted"
  | "account_suspended"
  | "unauthenticated"
  | "invalid_cpu_level"
  | "invalid_cpu_move_delay"
  | "cpu_unavailable"
  | "not_cpu_seat"
  | "not_host"
  | "already_started"
  | "match_start_paused"
  | "not_started"
  | "not_seated"
  | "game_finished"
  | "invalid_action"
  | "cannot_resign"
  | "stale"
  | "invalid_message"
  /** 1 つの接続から受け付けるメッセージの数を超えた。 */
  | "rate_limited"
  /** メッセージの大きさが接続の上限を超えた。 */
  | "message_too_large"
  | "invalid_chat"
  | "chat_rate_limited"
  | "chat_message_not_found";

/** 操作を断ったルームまたはゲームの理由。 */
export type RoomError =
  | { readonly code: RoomErrorCode }
  | { readonly code: "playing_elsewhere"; readonly roomId: string }
  /** ゲームの decide が断った。reason はゲームの rejection の値。 */
  | { readonly code: "rejected"; readonly reason: unknown };

/** 操作の結果。成功なら値、拒否なら理由を返す。 */
export type RoomResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: RoomError };

export interface RatedRecord {
  readonly matches: number;
  readonly wins: number;
  readonly knockouts?: number;
}

/** ルームを作るときの指定。 */
export interface RatedRoomInfo {
  readonly startDeadline: number | null;
  /** 始まる前に取りやめた。印の削除と片付けを待つ間につないだ画面も、これで知る。 */
  readonly aborted: boolean;
  /** D1 に対局を保存した。除外でも保存後は真、開始前の取りやめは偽。 */
  readonly saved: boolean;
  readonly seats: readonly ({
    readonly rating: number;
    readonly games: number | null;
    readonly record?: RatedRecord;
  } | null)[];
  readonly result:
    | null
    | { readonly excluded: true }
    | {
        readonly excluded: false;
        readonly changes: readonly ({ readonly rating: number; readonly games: number } | null)[];
      };
}

export type RatedSeatInput =
  | {
      readonly kind: "human";
      readonly playerId: PlayerId;
      readonly rating: number;
      readonly sigma: number | null;
      readonly games: number;
      readonly record?: RatedRecord;
    }
  | { readonly kind: "cpu"; readonly tierId: string };

export interface CreateRatedRoomInput {
  readonly roomId: string;
  readonly gameId: string;
  readonly settings: unknown;
  readonly seats: readonly RatedSeatInput[];
}

export type RoomEntryStatus = "playing" | "finished" | "none" | "room_not_found";

export interface CreateRoomInput {
  readonly name: string;
  /** 画面の Worker が getByName に渡したのと同じルームの ID。 */
  readonly roomId: string;
  readonly gameId: string;
  /** 省けばゲームの既定値。 */
  readonly settings?: unknown;
  /** 省けばゲームの最小の席の数。 */
  readonly seatCount?: number;
  readonly hostId: PlayerId;
  /** CPU の手番から着手までに待つ時間（0〜10,000 ms、既定 1,000 ms）。 */
  readonly cpuMoveDelayMs?: number;
}

export type TournamentRoomStatus =
  | "none"
  | "pending"
  | "aborted"
  | "playing"
  | "finishing"
  | "saved";

/** 対局ルームが RPC で受け付けるメソッド。状態は呼び出した人から見た形で返す。 */
export interface GameRoomRpc {
  /** ルームを作る。ホストは席に着かない。 */
  create(input: CreateRoomInput): Promise<RoomResult<RoomSnapshot>>;
  createRated(input: CreateRatedRoomInput): Promise<RoomResult<RoomSnapshot>>;
  createTournament(input: CreateTournamentRoomInput): Promise<RoomResult<RoomSnapshot>>;
  tournamentRoomStatus(input: { readonly tournamentId: string }): Promise<TournamentRoomStatus>;
  ratedEntryStatus(input: { readonly accountId: PlayerId }): Promise<RoomEntryStatus>;
  /** 指定の席か、番号が最小の空き席に着く。 */
  join(input: {
    readonly playerId: PlayerId;
    readonly seat?: Seat;
  }): Promise<RoomResult<RoomSnapshot>>;
  /** 退室する。対局中なら脱落し、席がない場合や退室済みの場合も成功する。 */
  leave(input: { readonly playerId: PlayerId }): Promise<RoomResult<RoomSnapshot>>;
  leaveWaiting(input: { readonly playerId: PlayerId }): Promise<void>;
  /** 退室させ、本人の接続を閉じる。 */
  suspendPlayer(input: { readonly playerId: PlayerId }): Promise<RoomResult<null>>;
  /** ホストが待機中にルームの設定を変える。 */
  updateSettings(input: {
    readonly playerId: PlayerId;
    readonly name: string;
    readonly settings: unknown;
  }): Promise<RoomResult<RoomSnapshot>>;
  /** ホストが対局前に CPU を座らせる。 */
  addCpu(input: {
    readonly playerId: PlayerId;
    readonly seat?: Seat;
    readonly level: unknown;
  }): Promise<RoomResult<RoomSnapshot>>;
  /** ホストが対局前に CPU を外す。 */
  removeCpu(input: {
    readonly playerId: PlayerId;
    readonly seat: Seat;
  }): Promise<RoomResult<RoomSnapshot>>;
  /** 席の人間が準備完了を付けるか外す。 */
  ready(input: {
    readonly playerId: PlayerId;
    readonly ready: boolean;
  }): Promise<RoomResult<RoomSnapshot>>;
  /** ホストが待機中に、ほかの人間を席から外す。外された人は観戦者になる。 */
  removePlayer(input: {
    readonly playerId: PlayerId;
    readonly seat: Seat;
  }): Promise<RoomResult<RoomSnapshot>>;
  /** 席の参加者が操作を送る。 */
  act(input: {
    readonly playerId: PlayerId;
    readonly action: unknown;
    /** 省けば版を照合しない。 */
    readonly version?: string;
  }): Promise<RoomResult<RoomSnapshot>>;
  /** 席の参加者が投了する。 */
  resign(input: { readonly playerId: PlayerId }): Promise<RoomResult<RoomSnapshot>>;
  /** 席の参加者または観戦者から見た状態を読む。 */
  rename(input: { readonly name: string }): Promise<RoomResult<RoomSnapshot>>;
  snapshot(input: { readonly playerId: PlayerId | null }): Promise<RoomResult<RoomSnapshot>>;
  /** 通報の写しに使う発言を読む。 */
  chatMessage(input: { readonly messageId: string }): Promise<RoomResult<StoredChatMessage>>;
  hideChatMessage(input: {
    readonly messageId: string;
    readonly hidden: boolean;
  }): Promise<RoomResult<{ readonly hiddenAt: number | null }>>;
  /** 始まった対局の棋譜を読む。 */
  record(): Promise<RoomResult<RoomRecord>>;
  /** 参加者または観戦者の使い捨ての入室券を発行する。 */
  issueTicket(input: {
    readonly playerId: PlayerId | null;
    readonly session?: string;
  }): Promise<RoomResult<{ readonly ticket: string }>>;
  endSession(input: EndSessionInput): Promise<void>;
  isPlaying(input: { readonly playerId: PlayerId }): Promise<boolean>;
}

/** ブラウザからルームに送る操作。 */
export type ClientMessage =
  | { readonly type: "join"; readonly requestId: string; readonly seat?: Seat }
  | {
      readonly type: "addCpu";
      readonly requestId: string;
      readonly seat?: Seat;
      readonly level: unknown;
    }
  | {
      readonly type: "updateSettings";
      readonly requestId: string;
      readonly name: string;
      readonly settings: unknown;
    }
  | { readonly type: "removeCpu"; readonly requestId: string; readonly seat: Seat }
  | { readonly type: "ready"; readonly requestId: string; readonly ready: boolean }
  | { readonly type: "removePlayer"; readonly requestId: string; readonly seat: Seat }
  | {
      readonly type: "act";
      readonly requestId: string;
      readonly action: unknown;
      readonly version: string;
    }
  | { readonly type: "resign"; readonly requestId: string }
  | { readonly type: "chat"; readonly requestId: string; readonly text: string }
  | { readonly type: "stamp"; readonly requestId: string; readonly stamp: string };

/** ルームからブラウザに送る状態または操作の結果。 */
export type ServerMessage =
  | { readonly type: "rated_aborted" }
  | { readonly type: "tournament_aborted" }
  | { readonly type: "snapshot"; readonly serverNow: number; readonly snapshot: RoomSnapshot }
  | { readonly type: "chat"; readonly replace: boolean; readonly messages: readonly ChatMessage[] }
  | {
      readonly type: "result";
      readonly requestId: string | null;
      readonly result: RoomResult<null>;
    };

export function activeSuspensionSql(endsAt: string, now: string): string {
  return `(${endsAt} IS NULL OR ${endsAt} > ${now})`;
}

export const PLAYING_DISCONNECT_MS = 60_000;

export const ACCOUNT_SUSPENDED_CLOSE = { code: 4008, reason: "account_suspended" } as const;

export const SESSION_ENDED_CLOSE = { code: 4009, reason: "session_ended" } as const;

export const SESSION_CHANGED_CLOSE = { code: 4010, reason: "session_changed" } as const;

export const sessionClose = {
  session_ended: SESSION_ENDED_CLOSE,
  session_changed: SESSION_CHANGED_CLOSE,
  account_suspended: ACCOUNT_SUSPENDED_CLOSE,
} as const;

export type EndSessionInput = {
  readonly playerId: PlayerId;
  readonly reason?: keyof typeof sessionClose;
} & (
  | { readonly session?: string; readonly exceptSession?: never }
  | { readonly session?: never; readonly exceptSession: string }
);

// ADR 0125 決定 4。心拍の途絶と置き換えはルームと同じ番号にする。
export const ratedQueueClose = {
  heartbeat_timeout: 4000,
  replaced: 4001,
  switched_game: 4003,
  matching: 4004,
  cancelled: 4005,
  rated_in_progress: 4006,
  account_deleted: 4007,
  account_suspended: ACCOUNT_SUSPENDED_CLOSE.code,
  // ルームが組を断った（ADR 0125 決定 6）。
  create_failed: 1011,
} as const;

export type RatedQueueMessage =
  | { type: "waiting"; others: number; paused: boolean; cpuFill?: boolean }
  | { type: "matched"; roomId: string }
  | { type: "rated_in_progress"; roomId: string; status: "playing" | "finished" };

export const tournamentQueueClose = {
  heartbeat_timeout: ratedQueueClose.heartbeat_timeout,
  replaced: ratedQueueClose.replaced,
  matching: ratedQueueClose.matching,
  cancelled: ratedQueueClose.cancelled,
  account_deleted: ratedQueueClose.account_deleted,
  account_suspended: ratedQueueClose.account_suspended,
  create_failed: ratedQueueClose.create_failed,
  playing_elsewhere: 4011,
  closed: 4012,
} as const;

export type TournamentQueueMessage =
  | {
      type: "waiting";
      people: number;
      nextDepartureAt: number | null;
      lastDepartureAt: number | null;
      paused: boolean;
      serverNow: number;
    }
  | { type: "matched"; roomId: string };

export interface RatedTicketInput {
  gameId: string;
  accountId: PlayerId;
  session?: string;
  rating: { rating: number; sigma: number | null; games: number };
}

export interface MatchQueueRpc {
  endSession(input: EndSessionInput): Promise<void>;
  issueTicket(
    input: RatedTicketInput,
  ): Promise<
    { ok: true; value: { ticket: string } } | { ok: false; error: { code: "rated_closed" } }
  >;
  ratedStarted(input: { roomId: string }): Promise<void>;
  ratedAborted(input: { roomId: string; returnees: readonly PlayerId[] }): Promise<void>;
}

export const TICKET_PROTOCOL = "tetraboard.v1";
export const TICKET_PROTOCOL_PREFIX = "tetraboard.ticket.";
