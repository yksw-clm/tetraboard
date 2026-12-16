import type { Outcome, Seat } from "@tetraboard/game-core";

/** 参加者の ID。画面の Worker が決める。資格ではなく、ほかの参加者に見せてよい値。 */
export type PlayerId = string;

/** ルームの進行状況。 */
export type RoomStatus = "waiting" | "playing" | "finished";

/** 見る人ごとのルームの状態。 */
export interface RoomSnapshot {
  readonly gameId: string;
  readonly hostId: PlayerId;
  readonly seatCount: number;
  /** 席の番号ごとの参加者。空いている席は null。 */
  readonly seats: readonly (PlayerId | null)[];
  readonly status: RoomStatus;
  /** 見ている人の席。席に着いていなければ null（観戦者として見る）。 */
  readonly yourSeat: Seat | null;
  /** 操作を待っている席。始まる前と終局後は空。 */
  readonly pendingSeats: readonly Seat[];
  /** ゲームの view。始まる前は null。中身はゲームごとに違う。 */
  readonly game: unknown;
  readonly outcome: Outcome<unknown> | null;
}

/** 棋譜と、対局した参加者。 */
export interface RoomRecord {
  readonly gameId: string;
  readonly rulesVersion: number;
  readonly settings: unknown;
  readonly seatCount: number;
  readonly events: readonly unknown[];
  /** 席の番号ごとの参加者。 */
  readonly players: readonly PlayerId[];
}

/** ルームが操作を断る理由。 */
export type RoomErrorCode =
  | "room_not_found"
  | "room_exists"
  | "unknown_game"
  | "invalid_settings"
  | "invalid_seat_count"
  | "invalid_seat"
  | "seat_taken"
  | "room_full"
  | "already_seated"
  | "not_host"
  | "seats_not_filled"
  | "already_started"
  | "not_started"
  | "not_seated"
  | "game_finished"
  | "not_your_turn"
  | "invalid_action"
  | "cannot_resign";

/** 操作を断ったルームまたはゲームの理由。 */
export type RoomError =
  | { readonly code: RoomErrorCode }
  /** ゲームの decide が断った。reason はゲームの rejection の値。 */
  | { readonly code: "rejected"; readonly reason: unknown };

/** RPC の結果。成功なら値、拒否なら理由を返す。 */
export type RoomResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: RoomError };

/** ルームを作るときの指定。 */
export interface CreateRoomInput {
  readonly gameId: string;
  /** 省けばゲームの既定値。 */
  readonly settings?: unknown;
  /** 省けばゲームの最小の席の数。 */
  readonly seatCount?: number;
  readonly hostId: PlayerId;
}

/** 対局ルームが RPC で受け付けるメソッド。状態は呼び出した人から見た形で返す。 */
export interface GameRoomRpc {
  /** 画面の Worker から呼べることを確かめる。 */
  ping(): Promise<string>;
  /** ルームを作る。ホストは席に着かない。 */
  create(input: CreateRoomInput): Promise<RoomResult<RoomSnapshot>>;
  /** 指定の席か、番号が最小の空き席に着く。 */
  join(input: {
    readonly playerId: PlayerId;
    readonly seat?: Seat;
  }): Promise<RoomResult<RoomSnapshot>>;
  /** ホストが対局を始める。 */
  start(input: { readonly playerId: PlayerId }): Promise<RoomResult<RoomSnapshot>>;
  /** 席の参加者が操作を送る。 */
  act(input: {
    readonly playerId: PlayerId;
    readonly action: unknown;
  }): Promise<RoomResult<RoomSnapshot>>;
  /** 席の参加者が投了する。 */
  resign(input: { readonly playerId: PlayerId }): Promise<RoomResult<RoomSnapshot>>;
  /** 席の参加者または観戦者から見た状態を読む。 */
  snapshot(input: { readonly playerId: PlayerId | null }): Promise<RoomResult<RoomSnapshot>>;
  /** 始まった対局の棋譜を読む。 */
  record(): Promise<RoomResult<RoomRecord>>;
}
