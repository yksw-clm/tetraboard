import type { Outcome, Seat } from "@tetraboard/game-core";

const roomNameSegmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

export function parseRoomName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  // トリムで消える改行や制御文字も受け付けない。
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(input)) return null;
  const name = input.trim();
  if (name === "" || /http|www\.|[a-z0-9]\.[a-z]{2,}/i.test(name)) return null;
  let length = 0;
  for (const _ of roomNameSegmenter.segment(name)) {
    if (++length > 20) return null;
  }
  return name;
}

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

/** 見る人ごとのルームの状態。 */
export interface RoomSnapshot {
  readonly name: string;
  readonly gameId: string;
  /** ルームの設定。規則の parseSettings を通した値で、作ったあと変わらない。中身はゲームごとに違う。 */
  readonly settings: unknown;
  readonly hostId: PlayerId;
  readonly seatCount: number;
  /** 席の番号ごとの参加者。空いている席は null。 */
  readonly seats: readonly (SeatOccupant | null)[];
  readonly status: RoomStatus;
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
  | "room_not_found"
  | "room_exists"
  | "unknown_game"
  | "invalid_settings"
  | "invalid_room_name"
  | "invalid_seat_count"
  | "invalid_seat"
  | "seat_taken"
  | "room_full"
  | "already_seated"
  | "invalid_cpu_level"
  | "invalid_cpu_move_delay"
  | "cpu_unavailable"
  | "not_cpu_seat"
  | "no_humans_seated"
  | "not_host"
  | "seats_not_filled"
  | "already_started"
  | "not_started"
  | "not_seated"
  | "game_finished"
  | "invalid_action"
  | "cannot_resign"
  | "stale"
  | "invalid_message";

/** 操作を断ったルームまたはゲームの理由。 */
export type RoomError =
  | { readonly code: RoomErrorCode }
  /** ゲームの decide が断った。reason はゲームの rejection の値。 */
  | { readonly code: "rejected"; readonly reason: unknown };

/** 操作の結果。成功なら値、拒否なら理由を返す。 */
export type RoomResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: RoomError };

/** ルームを作るときの指定。 */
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

/** 対局ルームが RPC で受け付けるメソッド。状態は呼び出した人から見た形で返す。 */
export interface GameRoomRpc {
  /** ルームを作る。ホストは席に着かない。 */
  create(input: CreateRoomInput): Promise<RoomResult<RoomSnapshot>>;
  /** 指定の席か、番号が最小の空き席に着く。 */
  join(input: {
    readonly playerId: PlayerId;
    readonly seat?: Seat;
  }): Promise<RoomResult<RoomSnapshot>>;
  /** 退室する。対局中なら脱落し、席がない場合や退室済みの場合も成功する。 */
  leave(input: { readonly playerId: PlayerId }): Promise<RoomResult<RoomSnapshot>>;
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
  /** ホストが対局を始める。 */
  start(input: { readonly playerId: PlayerId }): Promise<RoomResult<RoomSnapshot>>;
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
  /** 始まった対局の棋譜を読む。 */
  record(): Promise<RoomResult<RoomRecord>>;
  /** 参加者または観戦者の使い捨ての入室券を発行する。 */
  issueTicket(input: {
    readonly playerId: PlayerId | null;
  }): Promise<RoomResult<{ readonly ticket: string }>>;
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
  | { readonly type: "removeCpu"; readonly requestId: string; readonly seat: Seat }
  | { readonly type: "start"; readonly requestId: string }
  | {
      readonly type: "act";
      readonly requestId: string;
      readonly action: unknown;
      readonly version: string;
    }
  | { readonly type: "resign"; readonly requestId: string };

/** ルームからブラウザに送る状態または操作の結果。 */
export type ServerMessage =
  | { readonly type: "snapshot"; readonly serverNow: number; readonly snapshot: RoomSnapshot }
  | {
      readonly type: "result";
      readonly requestId: string | null;
      readonly result: RoomResult<null>;
    };
